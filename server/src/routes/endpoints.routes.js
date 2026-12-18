const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const requireOwnerId = require('../middleware/ownerId');
const endpointsController = require('../controllers/endpoints.controller');

const router = express.Router();

const idParamSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid endpoint id'),
});

const createEndpointBodySchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(60, 'Name must be at most 60 characters'),
});

const listCapturesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().trim().min(1).optional(),
  method: z.string().trim().min(1).max(16).optional(),
  q: z.string().max(200).optional(),
});

const responseSchema = z.object({
  status: z.number().int().min(200).max(599).refine(n => ![204, 205, 304].includes(n), 'Choose a status that allows a response body'),
  delayMs: z.number().int().min(0).max(3000),
  type: z.enum(['json', 'text']),
  body: z.string().max(4096),
  headers: z.object({
    'Retry-After': z.string().regex(/^\d{1,5}$/).optional(),
    'X-Demo-Event': z.string().regex(/^[a-zA-Z0-9._ -]{1,80}$/).optional(),
  }).strict().default({}),
}).strict().refine(value => {
  if (value.type === 'text') return true;
  try { JSON.parse(value.body); return true; } catch { return false; }
}, 'Invalid JSON response');

const settingsSchema = z.object({
  response: responseSchema.optional(),
  signing: z.object({
    header: z.enum(['x-webhook-signature', 'x-signature-256']),
    secret: z.string().min(8).max(256),
  }).strict().nullable().optional(),
}).strict().refine(value => Object.keys(value).length > 0, 'No changes supplied');

router.use(requireOwnerId);
router.patch('/:id', validate({ params: idParamSchema, body: settingsSchema }), endpointsController.configure);
router.get('/:id/analytics', validate({ params: idParamSchema }), endpointsController.analytics);

router.post('/', validate({ body: createEndpointBodySchema }), endpointsController.createEndpoint);
router.get('/', endpointsController.listEndpoints);
router.delete('/:id', validate({ params: idParamSchema }), endpointsController.deleteEndpoint);
router.get(
  '/:id/requests',
  validate({ params: idParamSchema, query: listCapturesQuerySchema }),
  endpointsController.listCaptures
);
router.delete('/:id/requests', validate({ params: idParamSchema }), endpointsController.clearCaptures);

module.exports = router;
