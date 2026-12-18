const mongoose = require('mongoose');
const Endpoint = require('../../src/models/Endpoint');
const CapturedRequest = require('../../src/models/CapturedRequest');

async function connectTestDb() {
  const dbName = process.env.TEST_MONGODB_DBNAME;
  if (!/^hookscope_test_[a-f0-9]{32}$/.test(dbName)) throw new Error('Unsafe test database');
  await mongoose.connect(process.env.TEST_MONGODB_URI, { family: 4, dbName });
}

async function clearTestDb() {
  await Promise.all([
    CapturedRequest.deleteMany({}),
    Endpoint.deleteMany({}),
  ]);
}

async function disconnectTestDb() {
  await mongoose.disconnect();
}

module.exports = {
  connectTestDb,
  clearTestDb,
  disconnectTestDb,
};
