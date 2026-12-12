'use strict';
// Prescription upload, review and save, personal routines and the weather-aware sunscreen note.
// No network: every outside service is a mocked fetch.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-upload-'));
for (const k of ['SARVAM_API_KEY', 'Sarvamapi', 'LLM_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'LLM_PROVIDER']) delete process.env[k];
process.env.WEATHER_OFFLINE = '1';
const { createApp } = require('../server/app');
const store = require('../server/store');
const flow = require('../server/flow');
const intake = require('../server/intake');
const routines = require('../server/routines');
const weather = require('../server/adapters/weather');
const llm = require('../server/adapters/llm');
const sarvam = require('../server/adapters/sarvam');

const SAMPLE = `City Hospital, Hyderabad
Dr. K. Rao, MBBS MD
Patient Name: Ananya Sharma   Age: 26
Rx
1. Tab Doxycycline 100 mg  1-0-1 after food x 10 days
2. Tab. Isotretinoin 20mg  0-0-1 after dinner for 30 days
3. Sunscreen SPF 50, apply at 8:30 am daily
4. Moisturiser morning and night
5. Cap ????
6. Tab Pantoprazole 40 mg before breakfast`;

let server; let base;
test.before(async () => {
  store.load();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());
const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }); return { status: r.status, body: await r.json() }; };
const json = (status, body) => ({ ok: status < 300, status, json: async () => body });

test('a fixed sample prescription parses by rules, nothing invented', () => {
  const d = intake.parsePrescriptionText(SAMPLE);
  assert.equal(d.patientName, 'Ananya Sharma');
  assert.equal(d.hospital, 'City Hospital');
  assert.equal(d.doctor, 'Dr. K. Rao');
  const [doxy, iso, sun, moist, unreadable, panto] = d.items;
  assert.deepEqual([doxy.medicine, doxy.strength, doxy.doseCount, doxy.slots, doxy.days, doxy.type], ['Doxycycline', '100 mg', 1, ['breakfast', 'dinner'], 10, 'call']);
  assert.deepEqual([iso.medicine, iso.strength, iso.slots, iso.days], ['Isotretinoin', '20 mg', ['dinner'], 30]);
  assert.deepEqual([sun.type, sun.times, sun.days], ['notify', ['08:30'], null]);
  assert.deepEqual([moist.type, moist.slots], ['notify', ['breakfast', 'night']]);
  // Unreadable stays blank for a person, never a guess.
  assert.equal(unreadable.medicine, '');
  assert.deepEqual(unreadable.blank, ['medicine', 'timing', 'days', 'doseCount']);
  assert.deepEqual([panto.medicine, panto.relation, panto.days, panto.doseCount], ['Pantoprazole', 'before', null, null]);
  assert.deepEqual(panto.blank, ['days', 'doseCount']);
});

test('model output keeps only values found in the source text', () => {
  const raw = { patientName: 'Ananya Sharma', hospital: 'Apollo Hospital', doctor: null,
    items: [
      { medicine: 'Doxycycline', strength: '100 mg', doseCount: 1, timing: [{ slot: 'breakfast' }, { slot: 'dinner' }], days: 10 },
      { medicine: 'Paracetamol', strength: '650 mg', doseCount: 2, timing: [{ time: '08:30' }], days: 5 },
      { medicine: 'Sunscreen', strength: null, doseCount: null, timing: [{ time: '08:30' }], days: null },
    ] };
  const d = intake.groundDraft(raw, SAMPLE);
  assert.equal(d.patientName, 'Ananya Sharma');
  assert.equal(d.hospital, '', 'a hospital not in the text is dropped');
  assert.deepEqual([d.items[0].medicine, d.items[0].days, d.items[0].doseCount], ['Doxycycline', 10, 1]);
  assert.equal(d.items[1].medicine, '', 'a medicine not in the text is dropped');
  assert.equal(d.items[1].strength, '');
  assert.equal(d.items[1].days, null);
  assert.equal(d.items[2].type, 'notify');
  assert.deepEqual(d.items[2].times, ['08:30']);
});

test('OpenAI and Gemini requests are shaped as their docs say (mocked)', async () => {
  const seen = [];
  const answer = { patientName: 'Ananya Sharma', items: [] };
  const fake = async (url, opts) => {
    seen.push({ url, opts, body: JSON.parse(opts.body) });
    if (url.includes('openai')) return json(200, { choices: [{ message: { content: JSON.stringify(answer) } }] });
    return json(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] });
  };
  process.env.OPENAI_API_KEY = 'test-openai';
  try {
    const r = await llm.extractPrescription(SAMPLE, { fetchImpl: fake });
    assert.equal(r.provider, 'openai');
    assert.equal(seen[0].url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(seen[0].opts.headers.authorization, 'Bearer test-openai');
    assert.deepEqual(seen[0].body.response_format, { type: 'json_object' });
    assert.equal(r.draft.patientName, 'Ananya Sharma');
  } finally { delete process.env.OPENAI_API_KEY; }
  process.env.GEMINI_API_KEY = 'test-gemini';
  try {
    const r = await llm.extractPrescription(SAMPLE, { fetchImpl: fake });
    assert.equal(r.provider, 'gemini');
    assert.match(seen[1].url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/[^/]+:generateContent$/);
    assert.equal(seen[1].opts.headers['x-goog-api-key'], 'test-gemini');
    assert.equal(seen[1].body.generationConfig.responseMimeType, 'application/json');
  } finally { delete process.env.GEMINI_API_KEY; }
});

test('Sarvam document read: submit, poll status, read results (mocked)', async () => {
  const calls = [];
  const fake = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', key: opts.headers && opts.headers['api-subscription-key'] });
    if (url.endsWith('/doc-ai/v1/job/parse')) return json(201, { job_id: 'j1', status: 'pending' });
    if (url.endsWith('/j1/status')) return json(200, { status: calls.length > 2 ? 'completed' : 'running' });
    return json(200, { documents: [{ pages: [{ page_num: 1, blocks: [{ text: 'Tab Doxycycline 100 mg', reading_order: 2 }, { text: 'City Hospital', reading_order: 1 }] }] }] });
  };
  process.env.SARVAM_API_KEY = 'test-sarvam';
  try {
    const out = await sarvam.readDocument(Buffer.from('%PDF-1.4'), 'application/pdf', 'rx.pdf', { fetchImpl: fake, pollMs: 1 });
    assert.equal(out.text, 'City Hospital\nTab Doxycycline 100 mg');
    assert.deepEqual(calls.map((c) => `${c.method} ${c.url.replace('https://api.sarvam.ai', '')}`),
      ['POST /doc-ai/v1/job/parse', 'GET /doc-ai/v1/job/j1/status', 'GET /doc-ai/v1/job/j1/status', 'GET /doc-ai/v1/job/j1/results']);
    assert.ok(calls.every((c) => c.key === 'test-sarvam'));
    await assert.rejects(sarvam.readDocument(Buffer.from('x'), 'text/plain', 'a.txt', { fetchImpl: fake }), /PDF, PNG or JPG/);
  } finally { delete process.env.SARVAM_API_KEY; }
});

test('no keys: document read says key not set, extract gives a rules draft to fill by hand', async () => {
  const r = await fetch(`${base}/api/intake/read?name=rx.pdf`, { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: Buffer.from('%PDF-1.4') });
  assert.equal(r.status, 503);
  const body = await r.json();
  assert.match(body.error, /key not set: SARVAM_API_KEY/);
  const ex = await post('/api/intake/extract', { text: SAMPLE });
  assert.equal(ex.status, 200);
  assert.equal(ex.body.via, 'rules');
  assert.match(ex.body.keyNotSet, /key not set: OPENAI_API_KEY or GEMINI_API_KEY/);
  assert.equal(ex.body.draft.items[0].medicine, 'Doxycycline');
  const cfg = await (await fetch(`${base}/api/config`)).json();
  assert.equal(cfg.keys.openai, false);
  assert.equal(cfg.keys.gemini, false);
});

const reviewed = (extra = {}) => ({
  patient: { name: 'Ananya Sharma', age: 26, lang: 'en', phone: '+91 90000 00099', phoneType: 'smart', hospital: 'City Hospital', doctor: 'Dr. K. Rao' },
  consent: { calls: true, stopInfo: true, recordedBy: 'Nurse Priya' },
  items: [
    { medicine: 'Doxycycline', strength: '100 mg', doseCount: 1, slots: ['breakfast', 'dinner'], times: [], days: 10, type: 'call' },
    // A clock time the desk changed on the review screen.
    { medicine: 'Isotretinoin', strength: '20 mg', doseCount: 1, slots: [], times: ['21:45'], days: 30, type: 'call' },
    // Chosen as a call by mistake: sunscreen is notify only.
    { medicine: 'Sunscreen SPF 50', slots: [], times: ['08:30'], type: 'call' },
    { medicine: 'Morning skincare', slots: ['breakfast'], times: [], type: 'notify' },
    { medicine: 'Hair wash', slots: [], times: ['07:00'], type: 'notify' },
  ],
  ...extra,
});

test('review, edit and save creates a patient waiting for a nurse, with no calls before Verify', async () => {
  await post('/api/reset');
  const bad = await post('/api/intake/save', reviewed({ items: [{ medicine: 'Pantoprazole', slots: ['breakfast'], type: 'call' }] }));
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /number of days/);
  const noConsent = await post('/api/intake/save', reviewed({ consent: { calls: true } }));
  assert.equal(noConsent.status, 400);

  const saved = await post('/api/intake/save', reviewed());
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const p = saved.body.patient;
  assert.equal(p.verified, false);
  assert.equal(p.hospital, 'City Hospital');
  assert.equal(p.doctor, 'Dr. K. Rao');
  assert.deepEqual(saved.body.prescriptions.map((r) => r.medicine), ['Doxycycline', 'Isotretinoin']);
  assert.deepEqual(saved.body.prescriptions[1].times, { night: '21:45' });
  assert.ok(saved.body.prescriptions.every((r) => r.verified === false));
  assert.deepEqual(saved.body.routines.map((r) => [r.title, r.type]), [['Sunscreen SPF 50', 'notify'], ['Morning skincare', 'notify'], ['Hair wash', 'notify']]);

  const d = store.get();
  assert.equal(d.slots.filter((s) => s.patientId === p.id).length, 0, 'no slots before a nurse verifies');
  assert.throws(() => flow.startNext(d, p.id), /not verified/);
  const call = await post('/api/slots/next', { patientId: p.id });
  assert.equal(call.status, 400);
  const notes = await (await fetch(`${base}/api/routines/${p.id}/notes`)).json();
  assert.deepEqual(notes, [], 'no reminders before a nurse verifies');

  // The nurse board lists the patient with its reminders.
  const list = await (await fetch(`${base}/api/patients`)).json();
  const view = list.find((x) => x.id === p.id);
  assert.equal(view.verified, false);
  assert.equal(view.routines.length, 3);
});

test('notify-only tasks never create calls, and the clock time edit is the call time', async () => {
  await post('/api/reset');
  const saved = await post('/api/intake/save', reviewed());
  const pid = saved.body.patient.id;
  const v = await post(`/api/verify/${pid}`, { nurse: 'Nurse Priya' });
  assert.equal(v.status, 200);
  const d = store.get();
  const slots = d.slots.filter((s) => s.patientId === pid);
  assert.ok(slots.length > 0);
  assert.deepEqual([...new Set(slots.map((s) => s.medicine))].sort(), ['Doxycycline', 'Isotretinoin']);
  const iso = slots.find((s) => s.medicine === 'Isotretinoin');
  assert.equal(require('../server/time').timeOf(iso.due), '21:45');
  // Ring every slot of the course: no call is ever about a routine.
  const titles = new Set(d.routines.filter((r) => r.patientId === pid).map((r) => r.title));
  for (let i = 0; i < 6; i++) {
    const c = flow.startNext(d, pid);
    const s = d.slots.find((x) => x.id === c.slotId);
    assert.ok(!titles.has(s.medicine));
    flow.decline(d, c, 'test');
    c.status = 'ended';
  }
  assert.ok(d.calls.filter((c) => c.patientId === pid).every((c) => !titles.has(d.slots.find((s) => s.id === c.slotId).medicine)));
  // After verify the routines show as phone notifications.
  const notes = await (await fetch(`${base}/api/routines/${pid}/notes`)).json();
  assert.ok(notes.length >= 1);
  assert.ok(notes.every((n) => n.type === 'notify'));
});

test('routine edits stay notify only', async () => {
  await post('/api/reset');
  const pid = store.get().patients[1].id;
  const r = await fetch(`${base}/api/routines/${pid}`, { method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ routines: [{ title: 'Night skincare', slots: ['night'], type: 'call' }, { title: 'Sunscreen', times: ['10:00'] }] }) });
  assert.equal(r.status, 200);
  const list = await r.json();
  assert.deepEqual(list.map((x) => [x.title, x.type, x.weatherAware]), [['Night skincare', 'notify', false], ['Sunscreen', 'notify', true]]);
  assert.equal(store.get().slots.filter((s) => s.medicine === 'Sunscreen' || s.medicine === 'Night skincare').length, 0);
  assert.equal(routines.isNotifyOnly('Moisturiser'), true);
  assert.equal(routines.isNotifyOnly('Doxycycline'), false);
});

test('sunscreen note: hot or high UV day says carry sunscreen and reapply every 2 hours', async () => {
  delete process.env.WEATHER_OFFLINE;
  weather.clearCache();
  try {
    let asked = '';
    const hot = async (url) => { asked = url; return json(200, { daily: { time: ['2026-12-12'], temperature_2m_max: [36.4], uv_index_max: [9.1] } }); };
    const f = await weather.forecast('2026-12-12', { fetchImpl: hot });
    assert.match(asked, /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=17\.385&longitude=78\.4867&daily=temperature_2m_max,uv_index_max&timezone=Asia%2FKolkata/);
    const msg = weather.sunscreenMessage(f);
    assert.equal(msg.hot, true);
    assert.equal(msg.text, 'Hot or high UV today (UV 9, 36 C). Carry sunscreen and reapply every 2 hours.');
    weather.clearCache();
    const mild = async () => json(200, { daily: { time: ['2026-12-12'], temperature_2m_max: [27], uv_index_max: [4] } });
    assert.equal(weather.sunscreenMessage(await weather.forecast('2026-12-12', { fetchImpl: mild })).hot, false);
    weather.clearCache();
    const down = async () => { throw new Error('offline'); };
    const off = await weather.forecast('2026-12-12', { fetchImpl: down });
    assert.equal(off.source, 'offline');
    assert.match(weather.sunscreenMessage(off).text, /Weather not available/);
  } finally { process.env.WEATHER_OFFLINE = '1'; weather.clearCache(); }
});

test('sample routines: Arjun gets a sunscreen notification on the lock screen, never a call', async () => {
  await post('/api/reset');
  const arjun = store.get().patients.find((p) => p.name === 'Arjun');
  const notes = await (await fetch(`${base}/api/routines/${arjun.id}/notes`)).json();
  const sun = notes.find((n) => n.title === 'Sunscreen');
  assert.ok(sun, JSON.stringify(notes));
  assert.match(sun.body, /Apply before you go out/);
  assert.equal(store.get().slots.some((s) => /sunscreen|moisturiser/i.test(s.medicine)), false);
});
