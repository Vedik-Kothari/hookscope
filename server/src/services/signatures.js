const crypto = require('node:crypto');
const AppError = require('../utils/AppError');

function encryptionKey() {
  const key = process.env.SIGNING_KEY || '';
  if (!/^[a-f0-9]{64}$/i.test(key)) {
    throw new AppError(503, 'SIGNING_DISABLED', 'Configure a 32-byte SIGNING_KEY in server settings');
  }
  return Buffer.from(key, 'hex');
}

function encryptSecret(secret, endpointId) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(String(endpointId)));
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
}

function verifySignature(endpoint, req, bytes) {
  if (!endpoint.signatureHeader) return 'Not configured';
  const signature = req.get(endpoint.signatureHeader);
  if (!signature) return 'Missing signature';
  if (!/^sha256=[a-f0-9]{64}$/i.test(signature)) return 'Invalid signature';
  try {
    const data = Buffer.from(endpoint.encryptedSecret, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), data.subarray(0, 12));
    decipher.setAAD(Buffer.from(String(endpoint._id)));
    decipher.setAuthTag(data.subarray(12, 28));
    const secret = Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
    const expected = crypto.createHmac('sha256', secret).update(bytes).digest();
    return crypto.timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))
      ? 'Verified' : 'Invalid signature';
  } catch {
    return 'Verification unavailable';
  }
}

module.exports = { encryptSecret, verifySignature };
