const dns = require('dns').promises;
const http = require('http');
const https = require('https');
const net = require('net');
const CapturedRequest = require('../models/CapturedRequest');
const Endpoint = require('../models/Endpoint');
const AppError = require('../utils/AppError');

const REPLAY_TIMEOUT_MS = 5000;
const MAX_RESPONSE_BYTES = 256 * 1024;

const STRIPPED_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'accept-encoding',
]);

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return null;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function isBlockedIpv4(ip) {
  const num = ipv4ToInt(ip);
  if (num === null) return true;

  const first = (num >>> 24) & 0xff;
  const second = (num >>> 16) & 0xff;

  if (first === 0) return true; // 0.0.0.0/8
  if (first === 10) return true; // 10.0.0.0/8
  if (first === 127) return true; // 127.0.0.0/8
  if (first === 169 && second === 254) return true; // 169.254.0.0/16
  if (first === 172 && second >= 16 && second <= 31) return true; // 172.16.0.0/12
  if (first === 192 && second === 168) return true; // 192.168.0.0/16

  return false;
}

function expandIpv6(ip) {
  const zoneIdx = ip.indexOf('%');
  const clean = zoneIdx >= 0 ? ip.slice(0, zoneIdx) : ip;
  const lower = clean.toLowerCase();

  // Handle embedded IPv4 suffix like ::ffff:127.0.0.1
  const lastColon = lower.lastIndexOf(':');
  const tail = lower.slice(lastColon + 1);
  let normalized = lower;
  if (tail.includes('.')) {
    const num = ipv4ToInt(tail);
    if (num === null) return null;
    const hi = ((num >>> 16) & 0xffff).toString(16);
    const lo = (num & 0xffff).toString(16);
    normalized = `${lower.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && left.length !== 8) return null;
  if (halves.length === 2 && missing < 0) return null;

  const full = halves.length === 2
    ? [...left, ...Array(missing).fill('0'), ...right]
    : left;

  const words = full.map((h) => parseInt(h, 16));
  if (words.length !== 8 || words.some((w) => Number.isNaN(w) || w < 0 || w > 0xffff)) {
    return null;
  }
  return words;
}

function isBlockedIpv6(ip) {
  const words = expandIpv6(ip);
  if (!words) return true;

  const isAllZero = words.every((w) => w === 0);
  if (isAllZero) return true; // ::

  const isLoopback = words.slice(0, 7).every((w) => w === 0) && words[7] === 1;
  if (isLoopback) return true; // ::1

  // fc00::/7 (unique local IPv6)
  if ((words[0] & 0xfe00) === 0xfc00) return true;

  // fe80::/10 (link-local IPv6)
  if ((words[0] & 0xffc0) === 0xfe80) return true;

  // ::ffff:0:0/96 (IPv4-mapped IPv6)
  const isV4Mapped = words.slice(0, 5).every((w) => w === 0) && words[5] === 0xffff;
  if (isV4Mapped) {
    const v4 = `${(words[6] >>> 8) & 0xff}.${words[6] & 0xff}.${(words[7] >>> 8) & 0xff}.${words[7] & 0xff}`;
    return isBlockedIpv4(v4);
  }

  return false;
}

function isBlockedIp(ip) {
  const kind = net.isIP(ip);
  if (kind === 4) return isBlockedIpv4(ip);
  if (kind === 6) return isBlockedIpv6(ip);
  return true;
}

async function resolveAndValidateTarget(targetUrl) {
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    throw new AppError(400, 'INVALID_URL', 'targetUrl must be a valid URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError(400, 'SSRF_BLOCKED', 'Only http and https target URLs are allowed');
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new AppError(400, 'INVALID_URL', 'targetUrl must include a hostname');
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new AppError(400, 'SSRF_BLOCKED', 'Target IP address is in a blocked private or local range');
    }
    return {
      url: parsed,
      resolved: { address: hostname, family: net.isIP(hostname) },
    };
  }

  let records;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new AppError(400, 'DNS_RESOLUTION_FAILED', 'Could not resolve target hostname');
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new AppError(400, 'DNS_RESOLUTION_FAILED', 'Could not resolve target hostname');
  }

  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new AppError(400, 'SSRF_BLOCKED', 'Target hostname resolves to a blocked private or local range');
    }
  }

  const preferred = records.find((r) => r.family === 4) || records[0];
  return { url: parsed, resolved: preferred };
}

function sanitizeForwardHeaders(headers = {}) {
  const out = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (!STRIPPED_HEADERS.has(lower) && value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

function sendPinnedRequest({ url, resolved, method, headers, bodyBuffer }) {
  const transport = url.protocol === 'https:' ? https : http;
  const startedAt = Date.now();

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    };

    const reqHeaders = { ...headers };
    if (bodyBuffer && bodyBuffer.length > 0) {
      reqHeaders['content-length'] = String(bodyBuffer.length);
    }

    const req = transport.request(
      url,
      {
        method,
        headers: reqHeaders,
        timeout: REPLAY_TIMEOUT_MS,
        // Pin the validated DNS address to prevent TOCTOU DNS rebinding
        lookup: (_host, opts, cb) => {
          if (opts && opts.all) {
            return cb(null, [{ address: resolved.address, family: resolved.family }]);
          }
          return cb(null, resolved.address, resolved.family);
        },
      },
      (res) => {
        const chunks = [];
        let total = 0;

        res.on('data', (chunk) => {
          if (total < MAX_RESPONSE_BYTES) {
            const remaining = MAX_RESPONSE_BYTES - total;
            chunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk);
          }
          total += chunk.length;
        });

        res.on('end', () => {
          finish(null, {
            targetUrl: url.toString(),
            status: res.statusCode,
            statusText: res.statusMessage || '',
            durationMs: Date.now() - startedAt,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });

        res.on('error', (err) => {
          finish(new AppError(502, 'REPLAY_FAILED', err.message || 'Replay upstream error'));
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      finish(new AppError(504, 'REPLAY_TIMEOUT', 'Target request timed out after 5s'));
    });

    req.on('error', (err) => {
      finish(new AppError(502, 'REPLAY_FAILED', err.message || 'Failed to reach target URL'));
    });

    if (bodyBuffer && bodyBuffer.length > 0) {
      req.write(bodyBuffer);
    }
    req.end();
  });
}

async function replayCapturedRequest(requestId, ownerId, targetUrl) {
  const captured = await CapturedRequest.findById(requestId).lean();
  if (!captured) {
    throw new AppError(404, 'NOT_FOUND', 'Captured request not found');
  }

  const endpoint = await Endpoint.findById(captured.endpointId).lean();
  if (!endpoint) {
    throw new AppError(404, 'NOT_FOUND', 'Endpoint not found');
  }
  if (endpoint.ownerId !== ownerId) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this captured request');
  }

  const { url, resolved } = await resolveAndValidateTarget(targetUrl);
  const headers = sanitizeForwardHeaders(captured.headers);

  const method = (captured.method || 'GET').toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD' && Boolean(captured.body);
  const bodyBuffer = hasBody ? Buffer.from(captured.body, 'utf8') : null;

  return sendPinnedRequest({
    url,
    resolved,
    method,
    headers,
    bodyBuffer,
  });
}

module.exports = {
  REPLAY_TIMEOUT_MS,
  isBlockedIp,
  resolveAndValidateTarget,
  replayCapturedRequest,
};
