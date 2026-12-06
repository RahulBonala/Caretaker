'use strict';
// ALLOW_RESET=0 (the shared research site): the reset button is hidden and /api/reset is refused.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-'));
process.env.ALLOW_RESET = '0';
const { createApp } = require('../server/app');
const store = require('../server/store');

let server; let base;
test.before(async () => {
  store.load();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); delete process.env.ALLOW_RESET; });

test('config says reset is off', async () => {
  const cfg = await (await fetch(base + '/api/config')).json();
  assert.equal(cfg.resetAllowed, false);
});

test('reset is refused and the data stays', async () => {
  const before = await (await fetch(base + '/api/patients')).json();
  const r = await fetch(base + '/api/reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
  const after = await (await fetch(base + '/api/patients')).json();
  assert.deepEqual(after.map((p) => p.id), before.map((p) => p.id));
});
