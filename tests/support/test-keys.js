'use strict';
// Throwaway keys for tests and local checks. Random on every run, never written to disk.
// The server refuses to start without DATA_ENC_KEY and ID_HASH_KEY (see server/crypto.js).
const { randomBytes } = require('node:crypto');
for (const name of ['DATA_ENC_KEY', 'ID_HASH_KEY']) {
  if (!process.env[name]) process.env[name] = randomBytes(32).toString('base64');
}
