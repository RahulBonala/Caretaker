'use strict';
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

const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });

test('healthz, main website, tour, and mobile app modules', async () => {
  assert.deepEqual(await (await fetch(base + '/healthz')).json(), { ok: true });
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /Caretaker/);
  assert.ok(html.includes('Research prototype. Sample data. Not tested with patients. Not medical advice.'));
  assert.doesNotMatch(html, /hospital-verified/i);
  for (const mod of ['/js/screens/home.js', '/js/screens/tour.js', '/js/screens/mobile.js']) {
    const r = await fetch(base + mod);
    assert.equal(r.status, 200, mod);
  }
});

test('seeded on first start', async () => {
  const patients = await (await fetch(base + '/api/patients')).json();
  assert.deepEqual(patients.map((p) => p.name), ['Lakshmi Devi', 'Arjun', 'Meena']);
});

test('new patient needs consent, prescription and verify before calls', async () => {
  let r = await post('/api/patients', { name: 'Test Person', lang: 'hi', consent: { calls: true } });
  assert.equal(r.status, 400);
  r = await post('/api/patients', { name: 'Test Person', lang: 'hi', consent: { calls: true, stopInfo: true, recordedBy: 'Nurse A' } });
  const p = await r.json();
  assert.equal((await post('/api/slots/next', { patientId: p.id })).status, 400);
  assert.equal((await post(`/api/verify/${p.id}`)).status, 400, 'no prescription yet');
  await post('/api/prescriptions', { patientId: p.id, medicine: 'Paracetamol', dose: '650 mg', colour: 'white', shape: 'round', slots: ['breakfast', 'dinner'], days: 5 });
  assert.equal((await post(`/api/verify/${p.id}`)).status, 200);
  const slots = await (await fetch(`${base}/api/slots?patientId=${p.id}`)).json();
  assert.equal(slots.length, 10);
});

test('keyed features say key not set', async () => {
  const r = await post('/api/tts', { text: 'hi', lang: 'te' });
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /key not set/);
  assert.equal((await post('/api/twilio/call/nobody')).status, 503);
  const cfg = await (await fetch(base + '/api/config')).json();
  assert.equal(cfg.keys.sarvam, false);
});

test('family report respects share with family', async () => {
  const patients = await (await fetch(base + '/api/patients')).json();
  const id = (n) => patients.find((p) => p.name.startsWith(n)).id;
  const rid = (n) => patients.find((p) => p.name.startsWith(n)).sharing.find((x) => !x.revokedAt).id;
  assert.equal((await fetch(`${base}/api/report/${id('Arjun')}?view=family`)).status, 403);
  assert.equal((await fetch(`${base}/api/report/${id('Lakshmi')}?view=family`)).status, 403, 'a family view names who is viewing');
  const r = await (await fetch(`${base}/api/report/${id('Lakshmi')}?view=family&recipient=${rid('Lakshmi')}`)).json();
  assert.ok(r.summary.length);
});

test('reset reseeds', async () => {
  await post('/api/reset');
  const patients = await (await fetch(base + '/api/patients')).json();
  assert.equal(patients.length, 3);
});

test('health devices: add a sample watch, add a spoken reading, out of range reaches the nurse board', async () => {
  await post('/api/reset');
  const patients = await (await fetch(base + '/api/patients')).json();
  const meena = patients.find((p) => p.name === 'Meena');
  const dev = await (await post('/api/devices', { patientId: meena.id, kind: 'appleWatch', via: 'sample' })).json();
  assert.equal(dev.via, 'sample');
  const h = await (await fetch(`${base}/api/health/${meena.id}`)).json();
  assert.ok(h.devices.some((d) => d.id === dev.id));
  assert.ok(h.feedback.length > 0);
  const r = await (await post('/api/readings', { patientId: meena.id, text: 'BP 172 by 104', source: 'voice' })).json();
  assert.equal(r.reading.type, 'bp');
  assert.equal(r.flag.type, 'reading');
  const flags = await (await fetch(`${base}/api/flags?status=open`)).json();
  assert.equal(flags[0].type === 'urgent' || flags.some((f) => f.type === 'reading' && f.patientId === meena.id), true);
  assert.equal((await post('/api/readings', { patientId: meena.id, text: 'hello there' })).status, 400);
  const arjun = patients.find((p) => p.name === 'Arjun');
  assert.equal((await fetch(`${base}/api/health/${arjun.id}?view=family`)).status, 403, 'family view respects sharing');
  const del = await fetch(`${base}/api/devices/${dev.id}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
});

test('switching patient language to English updates existing call transcripts and quotes', async () => {
  await post('/api/reset');
  const patients = await (await fetch(base + '/api/patients')).json();
  const lakshmi = patients.find((p) => p.name.startsWith('Lakshmi'));
  let call = await (await post('/api/slots/next', { patientId: lakshmi.id })).json();
  call = await (await post(`/api/calls/${call.id}/answer`)).json();
  assert.equal(call.lang, 'te');

  const patchRes = await fetch(`${base}/api/patients/${lakshmi.id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lang: 'en' }),
  });
  assert.equal(patchRes.status, 200);

  const callsAfter = await (await fetch(`${base}/api/calls?patientId=${lakshmi.id}&limit=1`)).json();
  assert.equal(callsAfter[0].lang, 'en');
  const botLines = callsAfter[0].transcript.filter((t) => t.who === 'bot');
  assert.ok(botLines.length >= 2);
  for (const b of botLines) {
    assert.equal(b.lang, 'en');
    assert.equal(b.text, b.en);
  }

  const rep = await (await fetch(`${base}/api/report/${lakshmi.id}`)).json();
  for (const q of rep.quotes) {
    assert.equal(/[ఀ-౿]/.test(q.words), false, 'no Telugu script remains in English quotes');
  }
});

test('recorded clips are registered in /api/config with the clip policy, and served', async () => {
  const cfg = await (await fetch(base + '/api/config')).json();
  const { expectedClips } = await import('../public/js/clip-policy.mjs');
  assert.ok(Array.isArray(cfg.clipPolicy.plain) && cfg.clipPolicy.plain.includes('confirmed'));
  assert.equal(cfg.clipPolicy.introHospital, 'Sample City Hospital');
  for (const code of ['en', 'te', 'hi']) {
    for (const f of expectedClips(cfg.clipPolicy.plain)) {
      assert.ok(cfg.audio[code].includes(f), `${code} audio missing ${f}`);
    }
  }
  for (const f of ['intro.mp3', 'askTaken.breakfast.mp3']) {
    const r = await fetch(`${base}/audio/te/${f}`);
    assert.equal(r.status, 200, f);
    assert.match(r.headers.get('content-type') || '', /audio\/mpeg/);
  }
  const mod = await fetch(`${base}/js/clip-policy.mjs`);
  assert.match(mod.headers.get('content-type') || '', /javascript/);
});

test('reset is on by default', async () => {
  const cfg = await (await fetch(base + '/api/config')).json();
  assert.equal(cfg.resetAllowed, true);
});
