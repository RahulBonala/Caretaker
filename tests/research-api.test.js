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

const req = async (method, p, body, headers = {}) => {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const byName = async (n) => (await req('GET', '/api/patients')).body.find((p) => p.name.startsWith(n));

test('the patient adds and revokes report recipients; revoking closes that person\'s view at once', async () => {
  const meena = await byName('Meena');
  const selvi = meena.sharing.find((r) => !r.revokedAt);
  const fam = (rid) => req('GET', `/api/report/${meena.id}?view=family&recipient=${rid}`);
  assert.equal((await fam(selvi.id)).status, 200);
  assert.equal((await req('GET', `/api/report/${meena.id}?view=family`)).status, 403, 'nobody in particular sees nothing');
  assert.equal((await fam('share_999')).status, 403, 'someone the patient never chose sees nothing');
  const added = await req('POST', `/api/patients/${meena.id}/sharing`, { name: 'Kavya', relation: 'Sister' });
  assert.equal(added.status, 200);
  const active = added.body.sharing.filter((r) => !r.revokedAt);
  assert.deepEqual(active.map((r) => r.name).sort(), ['Kavya', 'Selvi']);
  const kavya = active.find((r) => r.name === 'Kavya');
  assert.equal((await req('POST', `/api/patients/${meena.id}/sharing`, { name: 'kavya' })).status, 400, 'no duplicates');

  // Each person sees only that the report is shared with them.
  const seen = (await fam(kavya.id)).body;
  assert.deepEqual(seen.sharedWith.map((x) => x.name), ['Kavya']);
  assert.equal(seen.viewer.name, 'Kavya');

  // Revoking Selvi closes Selvi's view on the very next request, and leaves Kavya's open.
  assert.equal((await req('POST', `/api/patients/${meena.id}/sharing/${selvi.id}/revoke`)).status, 200);
  assert.equal((await fam(selvi.id)).status, 403);
  assert.equal((await req('GET', `/api/health/${meena.id}?view=family&recipient=${selvi.id}`)).status, 403);
  assert.equal((await fam(kavya.id)).status, 200);
  assert.equal((await req('GET', `/api/health/${meena.id}?view=family&recipient=${kavya.id}`)).status, 200);

  assert.equal((await req('POST', `/api/patients/${meena.id}/sharing/${kavya.id}/revoke`)).status, 200);
  const after = await byName('Meena');
  assert.equal(after.shareWithFamily, false);
  assert.equal((await fam(kavya.id)).status, 403);
  const rep = await req('GET', `/api/report/${meena.id}`);
  assert.equal(rep.body.source, 'Self-reported by patient');
  assert.deepEqual(rep.body.sharedWith, []);
  // Sharing again later makes a new grant; the revoked one stays closed.
  const again = (await req('POST', `/api/patients/${meena.id}/sharing`, { name: 'Selvi' })).body.sharing.find((r) => r.name === 'Selvi' && !r.revokedAt);
  assert.notEqual(again.id, selvi.id);
  assert.equal((await fam(selvi.id)).status, 403);
  assert.equal((await fam(again.id)).status, 200);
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

const STUDY = { 'x-study-password': 'test-study-pass' };
const { pseudoId } = require('../server/crypto');

test('study settings are locked without STUDY_PASSWORD, and refuse a wrong password', async () => {
  const saved = process.env.STUDY_PASSWORD;
  try {
    delete process.env.STUDY_PASSWORD;
    const unset = await req('GET', '/api/study', undefined, STUDY);
    assert.equal(unset.status, 503);
    assert.match(unset.body.error, /STUDY_PASSWORD not set/);
    process.env.STUDY_PASSWORD = 'test-study-pass';
    assert.equal((await req('GET', '/api/study')).status, 401, 'no password');
    assert.equal((await req('GET', '/api/study', undefined, { 'x-study-password': 'guess' })).status, 401, 'wrong password');
    const meena = await byName('Meena');
    assert.equal((await req('PUT', `/api/study/${pseudoId(meena.id)}`, { tone: 'neutral' }, { 'x-study-password': 'guess' })).status, 401);
    assert.equal((await req('GET', '/api/study', undefined, STUDY)).status, 200);
  } finally { if (saved === undefined) delete process.env.STUDY_PASSWORD; else process.env.STUDY_PASSWORD = saved; }
});

test('study settings change tone and initiative, and the next call carries the condition', async () => {
  process.env.STUDY_PASSWORD = 'test-study-pass';
  const meena = await byName('Meena');
  const pid = pseudoId(meena.id);
  const s = await req('PUT', `/api/study/${pid}`, { tone: 'neutral', initiative: 'agent' }, STUDY);
  assert.equal(s.status, 200);
  assert.equal((await req('PUT', `/api/study/${pid}`, { tone: 'friendly' }, STUDY)).status, 400);
  assert.equal((await req('PUT', `/api/study/${meena.id}`, { tone: 'warm' }, STUDY)).status, 400, 'the internal id is not accepted');
  const c = await req('POST', '/api/slots/next', { patientId: meena.id });
  assert.deepEqual(c.body.condition, { tone: 'neutral', initiative: 'agent' });
  const study = (await req('GET', '/api/study', undefined, STUDY)).body;
  assert.equal(study.participants.find((p) => p.pseudoId === pid).tone, 'neutral');
  assert.deepEqual(study.calls[0].condition, { tone: 'neutral', initiative: 'agent' });
});

test('study and analytics logs carry pseudonymous IDs, never names, phone numbers or patient IDs', async () => {
  process.env.STUDY_PASSWORD = 'test-study-pass';
  const meena = await byName('Meena');
  await req('POST', '/api/slots/next', { patientId: meena.id });
  const pats = (await req('GET', '/api/patients')).body;
  const study = JSON.stringify((await req('GET', '/api/study', undefined, STUDY)).body);
  const measures = JSON.stringify((await req('GET', '/api/measures')).body);
  for (const p of pats) {
    for (const value of [p.name, p.phone, p.family && p.family.name, p.id]) {
      if (!value) continue;
      assert.ok(!study.includes(`"${value}"`), `study log holds ${value}`);
      assert.ok(!measures.includes(`"${value}"`), `measures hold ${value}`);
    }
    assert.ok(study.includes(pseudoId(p.id)));
  }
});

test('a prescription needs a known colour and shape, and 1 or 2 tablets per dose', async () => {
  const p = (await req('POST', '/api/patients', { name: 'Test Person', lang: 'en', consent: { calls: true, stopInfo: true, recordedBy: 'Nurse A' } })).body;
  assert.equal(p.shareWithFamily, false);
  const base = { patientId: p.id, medicine: 'Paracetamol', dose: '650 mg', colour: 'white', shape: 'round', slots: ['breakfast'], days: 3 };
  const ok = await req('POST', '/api/prescriptions', base);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.colour, 'white');
  assert.equal(ok.body.shape, 'round');
  assert.equal(ok.body.tablets, 1, 'one tablet when not given');
  assert.equal((await req('POST', '/api/prescriptions', { ...base, tablets: 2 })).body.tablets, 2);
  for (const bad of [{ colour: '<b>' }, { shape: 'star' }, { colour: undefined }, { shape: undefined }, { tablets: 3 }, { tablets: 0 }]) {
    const r = await req('POST', '/api/prescriptions', { ...base, ...bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
});
