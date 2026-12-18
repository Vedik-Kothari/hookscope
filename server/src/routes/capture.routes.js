const express = require('express');
const captureController = require('../controllers/capture.controller');
const { hookLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

router.all(
  '/:token',
  hookLimiter,
  express.raw({ type: () => true, inflate: false, limit: '1mb' }),
  captureController.capture
);

module.exports = router;
