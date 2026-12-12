const asyncHandler = require('../utils/asyncHandler');
const endpointService = require('../services/endpointService');
const captureService = require('../services/captureService');

const createEndpoint = asyncHandler(async (req, res) => {
  const endpoint = await endpointService.createEndpoint(req.ownerId, req.body.name);
  res.status(201).json({ endpoint });
});

const listEndpoints = asyncHandler(async (req, res) => {
  const endpoints = await endpointService.listEndpoints(req.ownerId);
  res.status(200).json({ endpoints });
});

const deleteEndpoint = asyncHandler(async (req, res) => {
  const result = await endpointService.deleteEndpoint(req.params.id, req.ownerId);
  res.status(200).json(result);
});

const listCaptures = asyncHandler(async (req, res) => {
  const result = await captureService.listCaptures(req.params.id, req.ownerId, req.query);
  res.status(200).json(result);
});

const clearCaptures = asyncHandler(async (req, res) => {
  const result = await captureService.clearCaptures(req.params.id, req.ownerId);
  res.status(200).json(result);
});

module.exports = {
  createEndpoint,
  listEndpoints,
  deleteEndpoint,
  listCaptures,
  clearCaptures,
};
