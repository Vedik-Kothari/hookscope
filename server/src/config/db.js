const mongoose = require('mongoose');

async function connectDb(uri) {
  // Prefer IPv4 to avoid broken NAT64/IPv6 routes when resolving Atlas SRV hosts
  return mongoose.connect(uri, { family: 4 });
}

async function disconnectDb() {
  return mongoose.disconnect();
}

module.exports = { connectDb, disconnectDb };
