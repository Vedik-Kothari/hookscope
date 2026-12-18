const { MongoMemoryServer, MongoBinary } = require('mongodb-memory-server');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');

module.exports = async function globalSetup() {
  process.env.NODE_ENV = 'test';
  process.env.CLIENT_ORIGIN = 'http://localhost:5173';
  process.env.TEST_MONGODB_DBNAME = 'hookscope_test_' + randomUUID().replaceAll('-', '');
  // Never inherit the application URI or run collection cleanup in a shared database.
  if (process.env.TEST_MONGODB_URI) {
    if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(process.env.TEST_MONGODB_URI)) {
      throw new Error('Use a local test server without a database name or credentials.');
    }
    return;
  }
  if (process.platform === 'win32') {
    // The default 8.x binary can fail to launch on older Windows machines.
    process.env.MONGOMS_VERSION ||= '7.0.14';
    process.env.MONGOMS_DOWNLOAD_DIR ||= require('node:path').resolve(__dirname, '../node_modules/.cache/isolated');
  }
  execFileSync(await MongoBinary.getPath(), ['--version'], { stdio: 'ignore', timeout: 5000 });
  globalThis.__MONGOD__ = await MongoMemoryServer.create();
  process.env.TEST_MONGODB_URI = globalThis.__MONGOD__.getUri();
};
