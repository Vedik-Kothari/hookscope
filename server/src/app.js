const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const mongoose = require('mongoose');
const env = require('./config/env');
const endpointsRoutes = require('./routes/endpoints.routes');
const requestsRoutes = require('./routes/requests.routes');
const streamRoutes = require('./routes/stream.routes');
const captureRoutes = require('./routes/capture.routes');
const { apiLimiter } = require('./middleware/rateLimiter');
const errorHandler = require('./middleware/errorHandler');
const AppError = require('./utils/AppError');

const app = express();

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || origin === env.clientOrigin) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    exposedHeaders: ['Retry-After', 'X-Demo-Event', 'RateLimit', 'Content-Length'],
  })
);

app.get('/health', (_req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady ? 200 : 503).json({
    ok: dbReady,
    db: dbReady ? 'connected' : 'disconnected',
  });
});

app.use('/api', apiLimiter, express.json({ limit: '100kb' }));
app.use('/api/endpoints/:id/stream', streamRoutes);
app.use('/api/endpoints', endpointsRoutes);
app.use('/api/requests', requestsRoutes);
app.use('/hook', captureRoutes);

app.use((req, res, next) => {
  next(new AppError(404, 'NOT_FOUND', 'Route not found'));
});

app.use(errorHandler);

module.exports = app;
