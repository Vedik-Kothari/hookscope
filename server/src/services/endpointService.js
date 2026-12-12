const crypto = require('crypto');
const Endpoint = require('../models/Endpoint');
const CapturedRequest = require('../models/CapturedRequest');
const AppError = require('../utils/AppError');

const MAX_ENDPOINTS_PER_OWNER = 20;

function generateToken() {
  return crypto.randomBytes(9).toString('base64url').slice(0, 12);
}

async function createEndpoint(ownerId, name) {
  const count = await Endpoint.countDocuments({ ownerId });
  if (count >= MAX_ENDPOINTS_PER_OWNER) {
    throw new AppError(400, 'ENDPOINT_LIMIT_REACHED', `Maximum of ${MAX_ENDPOINTS_PER_OWNER} endpoints per owner reached`);
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const endpoint = await Endpoint.create({
        token: generateToken(),
        ownerId,
        name,
      });
      return endpoint.toObject();
    } catch (err) {
      if (err.code === 11000 && attempt < 2) {
        continue;
      }
      throw err;
    }
  }

  throw new AppError(500, 'TOKEN_GENERATION_FAILED', 'Could not generate a unique endpoint token');
}

async function listEndpoints(ownerId) {
  return Endpoint.find({ ownerId }).sort({ createdAt: -1, _id: -1 }).lean();
}

async function assertOwnership(endpointId, ownerId) {
  const endpoint = await Endpoint.findById(endpointId).lean();
  if (!endpoint) {
    throw new AppError(404, 'NOT_FOUND', 'Endpoint not found');
  }
  if (endpoint.ownerId !== ownerId) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this endpoint');
  }
  return endpoint;
}

async function deleteEndpoint(endpointId, ownerId) {
  await assertOwnership(endpointId, ownerId);
  await Promise.all([
    CapturedRequest.deleteMany({ endpointId }),
    Endpoint.deleteOne({ _id: endpointId }),
  ]);
  return { ok: true };
}

module.exports = {
  MAX_ENDPOINTS_PER_OWNER,
  createEndpoint,
  listEndpoints,
  assertOwnership,
  deleteEndpoint,
};
