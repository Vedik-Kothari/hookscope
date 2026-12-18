const dns = require('dns').promises;
const http = require('http');
const https = require('https');
const net = require('net');
const CapturedRequest = require('../models/CapturedRequest');
const Endpoint = require('../models/Endpoint');
const AppError = require('../utils/AppError');

const REPLAY_TIMEOUT_MS = 5000;
const MAX_RESPONSE_BYTES = 256 * 1024;

const SENSITIVE = /authorization|cookie|password|passwd|secret|token|api[-_ ]?key|signature|bearer\s|private[-_ ]?key|credential|session/i;

function safePayload(body) {
  if (!body) return true;
  if (SENSITIVE.test(body) || /basic\s|\uFFFD/i.test(body)) return false;
  try {
    return !SENSITIVE.test(JSON.stringify(JSON.parse(body)));
  } catch {
    return !SENSITIVE.test(JSON.stringify([...new URLSearchParams(body)]));
  }
}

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

  const third = (num >>> 8) & 0xff;
  if (first >= 224 || (first === 100 && second >= 64 && second <= 127)) return true;
  if (first === 192 && (second === 0 || second === 88)) return true;
  if (first === 198 && (second === 18 || second === 19 || second === 51 && third === 100)) return true;
  if (first === 203 && second === 0 && third === 113) return true;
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

  // Accept ordinary global unicast only. Exclude transition and documentation space.
  if (words[0] < 0x2000 || words[0] > 0x3fff) return true;
  if (words[0] === 0x2002 || words[0] === 0x3fff) return true;
  return words[0] === 0x2001 && (words[1] < 0x200 || words[1] === 0xdb8);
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

  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.port) {
    throw new AppError(400, 'SSRF_BLOCKED', 'Use a public HTTP(S) URL on its default port without credentials, query or fragment');
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!hostname || hostname.includes('%')) {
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
  const type = headers['content-type']?.split(';')[0].trim().toLowerCase();
  return ['application/json', 'text/plain', 'application/x-www-form-urlencoded'].includes(type)
    ? { 'content-type': type } : {};
}

function sendPinnedRequest({ url, resolved, method, headers, bodyBuffer, remainingMs }) {
  const transport = url.protocol === 'https:' ? https : http;

  return new Promise((resolve, reject) => {
    let settled = false;
    let timer;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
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
        agent: false,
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
          total += chunk.length;
          if (total > MAX_RESPONSE_BYTES) {
            finish(new AppError(502, 'REPLAY_TOO_LARGE', 'Replay response exceeded 256 KB'));
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          finish(null, {
            targetUrl: url.toString(),
            status: res.statusCode,
            statusText: res.statusMessage || '',
            headers: sanitizeForwardHeaders(res.headers),
            body: preview(Buffer.concat(chunks).toString('utf8')),
          });
        });

        res.on('error', () => {
          finish(new AppError(502, 'REPLAY_FAILED', 'Replay upstream error'));
        });
      }
    );

    function timeout() {
      finish(new AppError(504, 'REPLAY_TIMEOUT', 'Target request timed out after 5s'));
      req.destroy();
    }
    timer = setTimeout(timeout, remainingMs);
    req.on('timeout', timeout);

    req.on('error', () => {
      finish(new AppError(502, 'REPLAY_FAILED', 'Failed to reach target URL'));
    });

    if (bodyBuffer && bodyBuffer.length > 0) {
      req.write(bodyBuffer);
    }
    req.end();
  });
}

function preview(body) {
  return safePayload(body) ? body.slice(0, 2048) : '[masked]';
}

async function resolveWithinDeadline(targetUrl) {
  let timer;
  try {
    return await Promise.race([
      resolveAndValidateTarget(targetUrl),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new AppError(504, 'REPLAY_TIMEOUT', 'DNS timed out')), REPLAY_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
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

  const started = Date.now();
  const method = captured.method.toUpperCase();
  const attempt = { at: new Date(), method, target: 'Blocked destination', outcome: 'failed' };
  try {
    if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method) || !safePayload(captured.body)) {
      throw new AppError(400, 'UNSAFE_REPLAY', 'Unsupported method or potentially sensitive payload');
    }
    const { url, resolved } = await resolveWithinDeadline(targetUrl);
    attempt.target = url.origin;
    const remainingMs = REPLAY_TIMEOUT_MS - (Date.now() - started);
    if (remainingMs <= 0) throw new AppError(504, 'REPLAY_TIMEOUT', 'DNS timed out');
    const result = await sendPinnedRequest({
      url, resolved, method, remainingMs,
      headers: sanitizeForwardHeaders(captured.headers),
      bodyBuffer: ['GET', 'HEAD'].includes(method) ? null : Buffer.from(captured.body || ''),
    });
    attempt.status = result.status;
    attempt.preview = result.body;
    attempt.outcome = result.status >= 200 && result.status < 300 ? 'success' : 'failed';
    result.durationMs = Date.now() - started;
    return result;
  } catch (err) {
    attempt.error = err instanceof AppError ? err.code : 'REPLAY_FAILED';
    throw err;
  } finally {
    attempt.durationMs = Date.now() - started;
    await CapturedRequest.updateOne({ _id: requestId }, {
      $push: { replays: { $each: [attempt], $slice: -10 } },
    });
  }
}

module.exports = {
  REPLAY_TIMEOUT_MS,
  isBlockedIp,
  resolveAndValidateTarget,
  replayCapturedRequest,
};
