const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const AppError = require('../utils/AppError');

const hookLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip || '')}:${req.params.token || ''}`,
  handler: (req, res, next) => {
    next(new AppError(429, 'RATE_LIMIT_EXCEEDED', 'Too many webhook requests, please try again later'));
  },
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res, next) => {
    next(new AppError(429, 'RATE_LIMIT_EXCEEDED', 'Too many API requests, please try again later'));
  },
});

module.exports = {
  hookLimiter,
  apiLimiter,
};
