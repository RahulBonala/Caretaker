'use strict';
// HTTP contract for the research prototype: patient-controlled sharing, call times, call in,
// study settings and the tablet look on a prescription.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-research-'));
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
test.beforeEach(() => store.reset());

const req = async (method, p, body) => {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const byName = async (n) => (await req('GET', '/api/patients')).body.find((p) => p.name.startsWith(n));

test('the patient adds and revokes report recipients; revoking closes the family view', async () => {
  const meena = await byName('Meena');
  assert.equal((await req('GET', `/api/report/${meena.id}?view=family`)).status, 200);
  const added = await req('POST', `/api/patients/${meena.id}/sharing`, { name: 'Kavya', relation: 'Sister' });
  assert.equal(added.status, 200);
  const active = added.body.sharing.filter((r) => !r.revokedAt);
  assert.deepEqual(active.map((r) => r.name).sort(), ['Kavya', 'Selvi']);
  assert.equal((await req('POST', `/api/patients/${meena.id}/sharing`, { name: 'kavya' })).status, 400, 'no duplicates');
  for (const r of active) assert.equal((await req('POST', `/api/patients/${meena.id}/sharing/${r.id}/revoke`)).status, 200);
  const after = await byName('Meena');
  assert.equal(after.shareWithFamily, false);
  assert.equal((await req('GET', `/api/report/${meena.id}?view=family`)).status, 403);
  const rep = await req('GET', `/api/report/${meena.id}`);
  assert.equal(rep.body.source, 'Self-reported by patient');
  assert.deepEqual(rep.body.sharedWith, []);
});

test('patient-chosen call times move pending calls and tell the nurse; care-team times refuse changes', async () => {
  const meena = await byName('Meena');
  const r = await req('PUT', `/api/patients/${meena.id}/call-times`, { times: { dinner: '19:15' } });
  assert.equal(r.status, 200);
  const slots = (await req('GET', `/api/slots?patientId=${meena.id}`)).body.filter((s) => s.slot === 'dinner' && s.status === 'pending');
  assert.ok(slots.length && slots.every((s) => new Date(s.due).toISOString().endsWith('13:45:00.000Z')), 'dinner at 19:15 IST');
  const flags = (await req('GET', `/api/flags?patientId=${meena.id}`)).body;
  assert.ok(flags.some((f) => f.type === 'reschedule' && /dinner 19:15/.test(f.reason)));
  assert.equal((await req('PUT', `/api/patients/${meena.id}/call-times`, { times: { dinner: '7pm' } })).status, 400);

  const lakshmi = await byName('Lakshmi');
  const refused = await req('PUT', `/api/patients/${lakshmi.id}/call-times`, { times: { lunch: '12:00' } });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /set by the care team/);
});

test('call in opens an answered call with the intro and records who started it', async () => {
  const lakshmi = await byName('Lakshmi');
  const clock = (await req('GET', '/api/clock')).body.clock;
  const c = await req('POST', '/api/calls/call-in', { patientId: lakshmi.id });
  assert.equal(c.status, 200);
  assert.equal(c.body.status, 'active');
  assert.equal(c.body.initiatedBy, 'patient');
  assert.equal(c.body.turn.say[0].lineId, 'introInbound');
  assert.equal((await req('GET', '/api/clock')).body.clock, clock, 'clock unchanged');
  assert.equal((await req('POST', '/api/calls/call-in', { patientId: lakshmi.id })).status, 400, 'one call at a time');
});

test('study settings change tone and initiative, and the next call carries the condition', async () => {
  const meena = await byName('Meena');
  const s = await req('PUT', `/api/study/${meena.id}`, { tone: 'neutral', initiative: 'agent' });
  assert.equal(s.status, 200);
  assert.equal((await req('PUT', `/api/study/${meena.id}`, { tone: 'friendly' })).status, 400);
  const c = await req('POST', '/api/slots/next', { patientId: meena.id });
  assert.deepEqual(c.body.condition, { tone: 'neutral', initiative: 'agent' });
  const study = (await req('GET', '/api/study')).body;
  assert.equal(study.participants.find((p) => p.patientId === meena.id).tone, 'neutral');
  assert.deepEqual(study.calls[0].condition, { tone: 'neutral', initiative: 'agent' });
});

test('a prescription keeps a known colour and shape and drops unknown ones', async () => {
  const p = (await req('POST', '/api/patients', { name: 'Test Person', lang: 'en', consent: { calls: true, stopInfo: true, recordedBy: 'Nurse A' } })).body;
  assert.equal(p.shareWithFamily, false);
  const ok = await req('POST', '/api/prescriptions', { patientId: p.id, medicine: 'Paracetamol', dose: '650 mg', colour: 'white', shape: 'round', slots: ['breakfast'], days: 3 });
  assert.equal(ok.body.colour, 'white');
  assert.equal(ok.body.shape, 'round');
  const odd = await req('POST', '/api/prescriptions', { patientId: p.id, medicine: 'X', colour: '<b>', shape: 'star', slots: ['night'], days: 1 });
  assert.equal(odd.body.colour, null);
  assert.equal(odd.body.shape, null);
});
