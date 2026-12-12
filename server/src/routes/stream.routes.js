const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const requireOwnerId = require('../middleware/ownerId');
const streamController = require('../controllers/stream.controller');

const router = express.Router({ mergeParams: true });

const idParamSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid endpoint id'),
});

// EventSource in browsers cannot set custom headers, so ownerId may also arrive via query param here.
const requireStreamOwnerId = requireOwnerId.createOwnerIdMiddleware({ allowQuery: true });

router.get('/', requireStreamOwnerId, validate({ params: idParamSchema }), streamController.streamCaptures);

module.exports = router;
