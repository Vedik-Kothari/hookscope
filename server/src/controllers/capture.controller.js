const asyncHandler = require('../utils/asyncHandler');
const captureService = require('../services/captureService');

let waiting = 0;
const capture = asyncHandler(async (req, res) => {
  const response = await captureService.captureRequest(req.params.token, req);
  if (response.delayMs) {
    if (waiting >= 50) return res.status(503).json({ error: { code: 'BUSY', message: 'Too many delayed responses' } });
    waiting++;
    try {
      await new Promise(resolve => setTimeout(resolve, response.delayMs));
    } finally {
      waiting--;
    }
  }
  res.set(response.headers || {});
  res.set('Cache-Control', 'no-store');
  res.status(response.status).type(response.type === 'json' ? 'application/json' : 'text/plain').send(response.body);
});

module.exports = { capture };
