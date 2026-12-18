const mongoose = require('mongoose');

const endpointSchema = new mongoose.Schema(
  {
    token: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    ownerId: {
      type: String,
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 60,
    },
    response: {
      status: { type: Number, default: 200 },
      delayMs: { type: Number, default: 0 },
      type: { type: String, default: 'json' },
      body: { type: String, default: '{"ok":true}' },
      headers: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    },
    signatureHeader: String,
    encryptedSecret: { type: String, select: false },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    versionKey: false,
  }
);

module.exports = mongoose.model('Endpoint', endpointSchema);
