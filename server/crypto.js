'use strict';
// Field encryption at rest (AES-256-GCM) and pseudonymous IDs (HMAC-SHA256). node:crypto only.
// Keys come from DATA_ENC_KEY and ID_HASH_KEY, each 32 bytes, base64 encoded. The app refuses to
// start without them: a missing or short key throws when this module loads.
// Generate one with: openssl rand -base64 32
const { createCipheriv, createDecipheriv, randomBytes, createHmac } = require('node:crypto');

const key = (name) => {
  const k = Buffer.from(process.env[name] ?? '', 'base64');
  if (k.length !== 32) throw new Error(`${name} must be 32 bytes, base64 encoded`);
  return k;
};
const ENC = key('DATA_ENC_KEY');
const MAC = key('ID_HASH_KEY');
const b64 = (b) => b.toString('base64');

function encrypt(text) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', ENC, iv);
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return ['v1', b64(iv), b64(c.getAuthTag()), b64(ct)].join(':');
}

function decrypt(blob) {
  const [v, iv, tag, ct] = String(blob).split(':');
  if (v !== 'v1') throw new Error('Unknown ciphertext format');
  const d = createDecipheriv('aes-256-gcm', ENC, Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}

const isEncrypted = (s) => typeof s === 'string' && s.startsWith('v1:');
const pseudoId = (id) => createHmac('sha256', MAC).update(String(id)).digest('hex').slice(0, 16);

module.exports = { encrypt, decrypt, isEncrypted, pseudoId };
