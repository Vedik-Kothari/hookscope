const sseHub = require('./sseHub');
const { encryptSecret } = require('./signatures');
const crypto = require('crypto');
const Endpoint = require('../models/Endpoint');
const CapturedRequest = require('../models/CapturedRequest');
const AppError = require('../utils/AppError');

const MAX_ENDPOINTS_PER_OWNER = 20;

function generateToken() {
  return crypto.randomBytes(9).toString('base64url').slice(0, 12);
}

// Serialize count + insert only for concurrent creations by this owner.
const pendingCreates = new Map();
async function createEndpoint(ownerId, name) {
  const previous = pendingCreates.get(ownerId) || Promise.resolve();
  const current = previous.catch(() => {}).then(() => insertEndpoint(ownerId, name));
  pendingCreates.set(ownerId, current);
  try {
    return await current;
  } finally {
    if (pendingCreates.get(ownerId) === current) pendingCreates.delete(ownerId);
  }
}

async function insertEndpoint(ownerId, name) {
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
  const endpoints = await Endpoint.find({ ownerId }).sort({ createdAt: -1, _id: -1 }).lean();
  const activity = await CapturedRequest.aggregate([
    { $match: { endpointId: { $in: endpoints.map(ep => ep._id) } } },
    { $group: { _id: '$endpointId', count: { $sum: 1 }, last: { $max: '$createdAt' } } },
  ]);
  return endpoints.map(ep => ({
    ...ep, activity: activity.find(row => row._id.equals(ep._id)) || { count: 0 },
  }));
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
  await Endpoint.deleteOne({ _id: endpointId, ownerId });
  sseHub.closeEndpoint(endpointId);
  await CapturedRequest.deleteMany({ endpointId });
  return { ok: true };
}

async function configure(id, ownerId, settings) {
  const endpoint = await assertOwnership(id, ownerId);
  const update = {};
  if (settings.response) update.response = settings.response;
  if (settings.signing) {
    update.signatureHeader = settings.signing.header;
    update.encryptedSecret = encryptSecret(settings.signing.secret, endpoint._id);
  } else if (settings.signing === null) {
    update.signatureHeader = null;
    update.encryptedSecret = null;
  }
  return Endpoint.findOneAndUpdate({ _id: id, ownerId }, { $set: update }, { new: true })
    .select('-encryptedSecret').lean();
}

module.exports = {
  configure,
  MAX_ENDPOINTS_PER_OWNER,
  createEndpoint,
  listEndpoints,
  assertOwnership,
  deleteEndpoint,
};
