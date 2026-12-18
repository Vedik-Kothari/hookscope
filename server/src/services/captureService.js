const { createHash } = require('node:crypto');
const { verifySignature } = require('./signatures');
const mongoose = require('mongoose');
const Endpoint = require('../models/Endpoint');
const CapturedRequest = require('../models/CapturedRequest');
const AppError = require('../utils/AppError');
const { assertOwnership } = require('./endpointService');
const sseHub = require('./sseHub');

const MAX_CAPTURES_PER_ENDPOINT = 200;

function tryParseJson(rawText, contentType) {
  if (!rawText) {
    return undefined;
  }

  const isJsonType = contentType.toLowerCase().includes('json');
  const looksLikeJsonContainer = /^\s*[\[{]/.test(rawText);
  if (!isJsonType && !looksLikeJsonContainer) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(rawText);
    // Deeply nested structures can exceed BSON limits. Keep the original text in that case.
    const pending = [[parsed, 0]];
    while (pending.length) {
      const [value, depth] = pending.pop();
      if (depth > 80) return undefined;
      if (value && typeof value === 'object') {
        for (const key of Object.keys(value)) {
          if (key.includes('\0')) return undefined;
          pending.push([value[key], depth + 1]);
        }
      }
    }
    return parsed;
  } catch {
    return undefined;
  }
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildCursorCondition(before) {
  if (before.includes('|')) {
    const [isoStr, idStr, extra] = before.split('|');
    if (extra !== undefined) throw new AppError(400, 'INVALID_CURSOR', 'Invalid before cursor');
    const date = new Date(isoStr);
    if (!Number.isNaN(date.getTime()) && mongoose.Types.ObjectId.isValid(idStr)) {
      const oid = new mongoose.Types.ObjectId(idStr);
      return {
        $or: [
          { createdAt: { $lt: date } },
          { createdAt: date, _id: { $lt: oid } },
        ],
      };
    }
    throw new AppError(400, 'INVALID_CURSOR', 'Invalid before cursor');
  }

  if (mongoose.Types.ObjectId.isValid(before)) {
    return { _id: { $lt: new mongoose.Types.ObjectId(before) } };
  }

  const date = new Date(before);
  if (!Number.isNaN(date.getTime())) {
    return { createdAt: { $lt: date } };
  }

  throw new AppError(400, 'INVALID_CURSOR', 'Invalid before cursor');
}

async function captureRequest(token, req) {
  const endpoint = await Endpoint.findOne({ token }).select('+encryptedSecret').lean();
  if (!endpoint) {
    throw new AppError(404, 'NOT_FOUND', 'Endpoint not found');
  }

  const rawBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const rawBody = rawBuffer.toString('utf8');
  const contentType = req.get('content-type') || '';
  const bodyParsed = tryParseJson(rawBody, contentType);

  const response = endpoint.response || { status: 200, delayMs: 0, type: 'json', body: '{"ok":true}' };
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([req.method, req.originalUrl.split('?').slice(1).join('?')]))
    .update(rawBuffer).digest('hex');
  const previous = await CapturedRequest.findOne({ endpointId: endpoint._id, fingerprint })
    .sort({ createdAt: -1, _id: -1 }).select('_id').lean();
  const docData = {
    fingerprint,
    duplicateOf: previous?._id,
    signature: verifySignature(endpoint, req, rawBuffer),
    responseStatus: response.status,
    delayMs: response.delayMs,
    endpointId: endpoint._id,
    method: req.method,
    path: req.originalUrl.split('?')[0],
    query: req.query ? { ...req.query } : {},
    headers: { ...req.headers },
    body: rawBody,
    contentType,
    ip: req.ip || req.socket?.remoteAddress || '',
    size: rawBuffer.length,
  };

  if (bodyParsed !== undefined) {
    docData.bodyParsed = bodyParsed;
  }

  const captured = await CapturedRequest.create(docData);

  // Retain only the newest 200 captures per endpoint
  const stale = await CapturedRequest.find({ endpointId: endpoint._id })
    .sort({ createdAt: -1, _id: -1 })
    .skip(MAX_CAPTURES_PER_ENDPOINT)
    .select('_id')
    .lean();

  if (stale.length > 0) {
    await CapturedRequest.deleteMany({ _id: { $in: stale.map((doc) => doc._id) } });
  }

  if (!await Endpoint.exists({ _id: endpoint._id })) {
    await CapturedRequest.deleteOne({ _id: captured._id });
    throw new AppError(404, 'NOT_FOUND', 'Endpoint deleted');
  }
  const capturedObj = captured.toObject();
  sseHub.publish(endpoint._id.toString(), capturedObj);

  return response;
}

async function listCaptures(endpointId, ownerId, { limit = 50, before, method, q } = {}) {
  const endpoint = await assertOwnership(endpointId, ownerId);

  const andClauses = [{ endpointId: endpoint._id }];

  if (method) {
    andClauses.push({ method: method.toUpperCase() });
  }

  if (before) {
    andClauses.push(buildCursorCondition(before));
  }

  if (q && q.trim()) {
    const regex = new RegExp(escapeRegex(q.trim()), 'i');
    andClauses.push({
      $or: [
        { path: regex },
        { body: regex },
        { contentType: regex },
        { method: regex },
      ],
    });
  }

  const filter = andClauses.length === 1 ? andClauses[0] : { $and: andClauses };

  const rows = await CapturedRequest.find(filter).select('+replays')
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = rows.length > limit;
  const requests = hasMore ? rows.slice(0, limit) : rows;
  const last = requests[requests.length - 1];
  const nextCursor = hasMore && last
    ? `${new Date(last.createdAt).toISOString()}|${last._id}`
    : null;

  return { endpoint, requests, nextCursor };
}

async function clearCaptures(endpointId, ownerId) {
  const endpoint = await assertOwnership(endpointId, ownerId);
  const result = await CapturedRequest.deleteMany({ endpointId: endpoint._id });
  return { ok: true, deletedCount: result.deletedCount };
}

async function analytics(id, ownerId) {
  const ep = await assertOwnership(id, ownerId);
  const rows = await CapturedRequest.find({ endpointId: ep._id })
    .select('createdAt method size duplicateOf signature responseStatus replays.outcome').lean();
  const result = { total: rows.length, duplicates: 0, methods: {}, signatures: {}, statuses: {}, hours: {}, replays: {} };
  const increment = (group, key) => { group[key] = (group[key] || 0) + 1; };
  let bytes = 0;
  for (const row of rows) {
    bytes += row.size;
    if (row.duplicateOf) result.duplicates++;
    increment(result.methods, row.method);
    increment(result.signatures, row.signature || 'Not configured');
    increment(result.statuses, row.responseStatus || 200);
    increment(result.hours, row.createdAt.toISOString().slice(0, 13));
    for (const attempt of row.replays || []) increment(result.replays, attempt.outcome);
  }
  result.average = rows.length ? Math.round(bytes / rows.length) : 0;
  return result;
}

module.exports = {
  analytics,
  MAX_CAPTURES_PER_ENDPOINT,
  captureRequest,
  listCaptures,
  clearCaptures,
};
