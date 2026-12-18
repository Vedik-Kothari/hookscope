const app = require('./app');
const env = require('./config/env');
const { connectDb, disconnectDb } = require('./config/db');
const sseHub = require('./services/sseHub');

async function start() {
  await connectDb(env.mongoUri);
  const server = app.listen(env.port, () => {
    console.log(`HookScope server listening on http://localhost:${env.port}`);
  });

  const shutdown = async () => {
    sseHub.closeAll();
    server.close(async () => {
      await disconnectDb();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server. Check MongoDB settings.', err.name);
  process.exit(1);
});
