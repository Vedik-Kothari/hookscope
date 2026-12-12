const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const requireOwnerId = require('../middleware/ownerId');
const requestsController = require('../controllers/requests.controller');

const router = express.Router();

const idParamSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid request id'),
});

const replayBodySchema = z.object({
  targetUrl: z.string().trim().min(1, 'targetUrl is required').max(2048),
});

router.use(requireOwnerId);

router.post(
  '/:id/replay',
  validate({ params: idParamSchema, body: replayBodySchema }),
  requestsController.replayRequest
);

module.exports = router;
