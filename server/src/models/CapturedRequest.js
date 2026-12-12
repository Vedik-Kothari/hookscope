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
capturedRequestSchema.index({ endpointId: 1, createdAt: -1 });

module.exports = mongoose.model('CapturedRequest', capturedRequestSchema);
