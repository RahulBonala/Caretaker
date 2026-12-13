'use strict';
// The nurse's tablet count controls: tablets given for the course, and "ask the count on the next
// call". Both live on the prescription and show in the patient list the nurse board reads.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-'));
for (const k of ['SARVAM_API_KEY', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'LLM_API_KEY']) delete process.env[k];
const { createApp } = require('../server/app');
const store = require('../server/store');

let server; let base;
test.before(async () => {
  store.load();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

const patch = (p, body) => fetch(base + p, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
const arjun = async () => (await (await fetch(base + '/api/patients')).json()).find((p) => p.name === 'Arjun');

test('the patient list shows tablets given (full course by default), the ask flag and the last count', async () => {
  const rx = (await arjun()).prescriptions[0];
  assert.equal(rx.tabletsGiven, 60);
  assert.equal(rx.tabletsGivenSet, false);
  assert.equal(rx.countNext, false);
  assert.equal(rx.lastCount, null);
});

test('the nurse sets tablets given, and can put it back to the full course', async () => {
  const { prescriptionId: id } = (await arjun()).prescriptions[0];
  let r = await patch(`/api/prescriptions/${id}`, { tabletsGiven: 70 });
  assert.equal(r.status, 200);
  let rx = (await arjun()).prescriptions[0];
  assert.equal(rx.tabletsGiven, 70);
  assert.equal(rx.tabletsGivenSet, true);
  r = await patch(`/api/prescriptions/${id}`, { tabletsGiven: null });
  assert.equal(r.status, 200);
  rx = (await arjun()).prescriptions[0];
  assert.equal(rx.tabletsGiven, 60);
  assert.equal(rx.tabletsGivenSet, false);
});

test('tablets given must be a whole number from 1 to 1000', async () => {
  const { prescriptionId: id } = (await arjun()).prescriptions[0];
  for (const bad of [0, -3, 2.5, 1001, 'ten']) {
    const r = await patch(`/api/prescriptions/${id}`, { tabletsGiven: bad });
    assert.equal(r.status, 400, String(bad));
  }
  assert.equal((await patch('/api/prescriptions/rx_nope', { tabletsGiven: 10 })).status, 404);
});

test('the nurse asks for a count on the next call, and can cancel it', async () => {
  const { prescriptionId: id } = (await arjun()).prescriptions[0];
  assert.equal((await patch(`/api/prescriptions/${id}`, { countNext: true })).status, 200);
  assert.equal((await arjun()).prescriptions[0].countNext, true);
  assert.equal((await patch(`/api/prescriptions/${id}`, { countNext: false })).status, 200);
  assert.equal((await arjun()).prescriptions[0].countNext, false);
});

test('a tablet count flag carries its label', async () => {
  const flags = await (await fetch(base + '/api/flags')).json();
  assert.ok(Array.isArray(flags));
  const M = require('../server/model');
  assert.equal(M.FLAG_LABELS.tabletCount, 'Tablet count');
  assert.ok(M.FLAG_ORDER.tabletCount > M.FLAG_ORDER.nurse && M.FLAG_ORDER.tabletCount < M.FLAG_ORDER.missed);
});
