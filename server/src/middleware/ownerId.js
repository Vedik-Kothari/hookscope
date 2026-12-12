const AppError = require('../utils/AppError');

function createOwnerIdMiddleware({ allowQuery = false } = {}) {
  return function requireOwnerId(req, res, next) {
    const headerVal = req.get('x-owner-id');
    const queryVal = allowQuery ? req.query?.ownerId : undefined;
    const raw = headerVal !== undefined ? headerVal : queryVal;
    const ownerId = typeof raw === 'string' ? raw.trim() : '';

    if (!ownerId || ownerId.length > 128) {
      return next(new AppError(400, 'MISSING_OWNER_ID', 'Valid x-owner-id header is required'));
    }

    req.ownerId = ownerId;
    return next();
  };
}

const requireOwnerId = createOwnerIdMiddleware();
requireOwnerId.createOwnerIdMiddleware = createOwnerIdMiddleware;

module.exports = requireOwnerId;
