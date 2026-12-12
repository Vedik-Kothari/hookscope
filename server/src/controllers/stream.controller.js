const asyncHandler = require('../utils/asyncHandler');
const { assertOwnership } = require('../services/endpointService');
const sseHub = require('../services/sseHub');

const streamCaptures = asyncHandler(async (req, res) => {
  const endpoint = await assertOwnership(req.params.id, req.ownerId);

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  res.write(': connected\n\n');
  sseHub.subscribe(endpoint._id.toString(), req, res);
});

module.exports = { streamCaptures };
