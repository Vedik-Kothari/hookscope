const mongoose = require('mongoose');

const capturedRequestSchema = new mongoose.Schema(
  {
    endpointId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Endpoint',
      required: true,
    },
    method: {
      type: String,
      required: true,
    },
    path: {
      type: String,
      required: true,
    },
    query: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    headers: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    body: {
      type: String,
      default: '',
    },
    bodyParsed: {
      type: mongoose.Schema.Types.Mixed,
    },
    contentType: {
      type: String,
      default: '',
    },
    ip: {
      type: String,
      default: '',
    },
    size: {
      type: Number,
      required: true,
      default: 0,
    },
    responseStatus: Number,
    delayMs: Number,
    fingerprint: String,
    duplicateOf: mongoose.Schema.Types.ObjectId,
    signature: String,
    replays: { type: [mongoose.Schema.Types.Mixed], default: [], select: false },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    versionKey: false,
    minimize: false,
  }
);

capturedRequestSchema.index({ createdAt: 1 }, { expireAfterSeconds: 86400 });
capturedRequestSchema.index({ endpointId: 1, createdAt: -1, _id: -1 });
capturedRequestSchema.index({ endpointId: 1, fingerprint: 1, createdAt: -1, _id: -1 });

module.exports = mongoose.model('CapturedRequest', capturedRequestSchema);
