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

router.use(requireOwnerId);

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
