const mongoose = require('mongoose');
const Endpoint = require('../../src/models/Endpoint');
const CapturedRequest = require('../../src/models/CapturedRequest');

async function connectTestDb() {
  const options = { family: 4 };
  if (process.env.TEST_MONGODB_DBNAME) {
    options.dbName = process.env.TEST_MONGODB_DBNAME;
  }
  await mongoose.connect(process.env.TEST_MONGODB_URI, options);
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
