const asyncHandler = require('../utils/asyncHandler');
const captureService = require('../services/captureService');

const capture = asyncHandler(async (req, res) => {
  await captureService.captureRequest(req.params.token, req);
  res.status(200).json({ ok: true });
});

module.exports = { capture };
