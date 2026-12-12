require('dotenv').config();
const { execFileSync } = require('child_process');
const { MongoMemoryServer, MongoBinary } = require('mongodb-memory-server');

module.exports = async function globalSetup() {
  process.env.NODE_ENV = 'test';

  if (process.env.TEST_MONGODB_URI) {
    return;
  }

  try {
    const binPath = await MongoBinary.getPath();
    // Verify the OS allows executing mongod before MongoInstance.start arms its launch timer
    execFileSync(binPath, ['--version'], { stdio: 'ignore', timeout: 5000 });

    const mongod = await MongoMemoryServer.create();
    process.env.TEST_MONGODB_URI = mongod.getUri();
    globalThis.__MONGOD__ = mongod;
  } catch (err) {
    if (!process.env.MONGODB_URI) {
      throw err;
    }
    console.warn(
      `[test-setup] MongoMemoryServer unavailable (${err.message}); using isolated database "hookscope_test".`
    );
    process.env.TEST_MONGODB_URI = process.env.MONGODB_URI;
    process.env.TEST_MONGODB_DBNAME = 'hookscope_test';
  }
};
