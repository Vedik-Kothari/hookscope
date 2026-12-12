const asyncHandler = require('../utils/asyncHandler');
const replayService = require('../services/replayService');

const replayRequest = asyncHandler(async (req, res) => {
  const replay = await replayService.replayCapturedRequest(
    req.params.id,
    req.ownerId,
    req.body.targetUrl
  );
  res.status(200).json({ replay });
});

module.exports = { replayRequest };
