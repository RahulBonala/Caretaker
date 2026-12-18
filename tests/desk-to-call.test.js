'use strict';
// From the desk to the call, as one piece of work (third round): a patient's details corrected at
// the desk, a sheet read with its steps told as they happen, the clinic named the way a person
// would say it, and the photo a call asked for joined to what the nurse was told.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-desk-'));
for (const k of ['SARVAM_API_KEY', 'Sarvamapi', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'LLM_API_KEY', 'GEMINI_API_KEY', 'Gemini_api_key', 'OPENAI_API_KEY', 'Chatgpt_api_key']) delete process.env[k];

const { createApp } = require('../server/app');
const store = require('../server/store');
const S = require('../server/vision/sheet');

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/';
let server; let base;
test.before(async () => {
  store.load();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());
const call = async (method, p, body) => {
  const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
};
const post = (p, body) => call('POST', p, body || {});
const get = (p) => call('GET', p);
const patch = (p, body) => call('PATCH', p, body);
const named = async (name) => (await get('/api/patients')).body.find((p) => p.name.startsWith(name));

test('the desk corrects a patient\'s details, and a name is never emptied', async () => {
  await post('/api/reset');
  const p = await named('Arjun');
  const r = await patch(`/api/patients/${p.id}`, { name: '  Arjun   Reddy ', age: '31', phone: '+91 90000 00011', notes: 'Prefers evening calls', family: { name: 'Meera', relation: 'Wife', phone: '+91 90000 00012' } });
  assert.equal(r.status, 200);
  const after = await named('Arjun');
  assert.deepEqual([after.name, String(after.age), after.phone, after.family.name, after.family.relation], ['Arjun Reddy', '31', '+91 90000 00011', 'Meera', 'Wife']);
  await patch(`/api/patients/${p.id}`, { name: '   ' });
  assert.equal((await named('Arjun')).name, 'Arjun Reddy', 'an empty name is not taken');
  assert.equal((await patch('/api/patients/nope', { name: 'X' })).status, 400);
  assert.equal(after.prescriptions.length, p.prescriptions.length, 'the medicines are untouched');
});

test('a read tells its steps as they happen: one line of JSON each, the reading last', async () => {
  const res = await fetch(`${base}/api/prescriptions/scan/preview?stream=1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: PHOTO, fixture: 'skin', live: false, lang: 'en' }) });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/x-ndjson/);
  assert.match(res.headers.get('cache-control'), /no-store/);
  const lines = (await res.text()).split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  const last = lines[lines.length - 1];
  assert.ok(last.result, 'the last line is the reading');
  assert.equal(last.result.items.filter((i) => i.drug_name).length, 8);
  assert.ok(lines.slice(0, -1).every((l) => l.step), 'every line before it is a step');
  // Without ?stream=1 the same request answers as plain JSON, as before.
  const plain = await post('/api/prescriptions/scan/preview', { image: PHOTO, fixture: 'skin', live: false, lang: 'en' });
  assert.equal(plain.body.items.length, last.result.items.length);
  // A request that cannot be read fails the ordinary way, with a status a page can act on.
  const bad = await fetch(`${base}/api/prescriptions/scan/preview?stream=1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: 'not a photo' }) });
  assert.equal(bad.status, 400);
  assert.ok((await bad.json()).error);
});

test('the clinic is named the way a person would say it: no line of specialties after the name', () => {
  const said = (hospital) => S.headerOf({ hospital }).hospital;
  assert.equal(said('Viswasa DERMATOLOGY, TRICHOLOGY & COSMETIC DERMATOLOGY'), 'Viswasa');
  assert.equal(said('Meadow SKIN AND HAIR CLINIC'), 'Meadow SKIN AND HAIR CLINIC', 'words that are part of the name stay');
  assert.equal(said('Sunrise Clinic'), 'Sunrise Clinic');
  assert.equal(said('City Hospital'), 'City Hospital');
});

// A call that reaches the dose question in English, then the doubt about the medicine.
async function askedForPhoto() {
  await post('/api/reset');
  const p = await named('Arjun');
  await patch(`/api/patients/${p.id}`, { lang: 'en' });
  let c = (await post('/api/slots/next', { patientId: p.id })).body;
  c = (await post(`/api/calls/${c.id}/answer`)).body;
  for (const text of ['yes', 'yes', "I took it but I'm not sure. Can you check whether this is the right one?"]) c = (await post(`/api/calls/${c.id}/reply`, { text })).body;
  assert.deepEqual([c.status, c.outcome, c.wantPhoto], ['ended', 'checkMedicine', true]);
  const flag = (await get(`/api/flags?status=open&patientId=${p.id}`)).body.find((f) => f.intent === 'checkMedicine');
  return { p, c, flag, rx: p.prescriptions[0] };
}
const latestCall = async (p) => (await get(`/api/calls?patientId=${p.id}&limit=1`)).body[0];

test('the photo a call asked for joins the same flag: a pack that matches is still the nurse\'s to see', async () => {
  const { p, flag, rx } = await askedForPhoto();
  assert.deepEqual([flag.type, flag.severity, flag.scanId || null], ['checkTablet', 'medium', null]);
  const r = (await post('/api/lens/strip', { patientId: p.id, image: PHOTO, fixture: 'match', medicineId: rx.prescriptionId, live: false })).body;
  assert.deepEqual([r.match, r.asked, r.flag.id], ['matched', true, flag.id], 'no second flag: the answer goes on the one the call raised');
  const open = (await get(`/api/flags?status=open&patientId=${p.id}`)).body;
  assert.equal(open.filter((f) => f.type === 'checkTablet' || f.type === 'urgent').length, 1);
  const now = open.find((f) => f.id === flag.id);
  assert.match(now.reason, /Asked to send a photo of the pack\. Photo sent: the pack reads .*Isotretinoin.*, which is on the checked prescription$/);
  assert.equal(now.severity, 'medium', 'a photo never decides anything: the flag stays open for the nurse');
  assert.ok(now.scanId, 'with the photo');
  assert.match(now.words, /not sure/, 'and the patient\'s own words from the call');
  assert.ok((await latestCall(p)).photoSent, 'the phone stops asking for the photo');
  // A photo sent later, with no call asking for it, is an ordinary pack check again.
  const again = (await post('/api/lens/strip', { patientId: p.id, image: PHOTO, fixture: 'match', medicineId: rx.prescriptionId, live: false })).body;
  assert.deepEqual([again.asked, again.flag], [false, null]);
});

test('a pack that is not on the prescription makes that flag urgent, with both sets of facts', async () => {
  const { p, flag } = await askedForPhoto();
  const r = (await post('/api/lens/strip', { patientId: p.id, image: PHOTO, fixture: 'redotil', live: false })).body;
  assert.equal(r.match, 'different');
  assert.equal(r.flag.id, flag.id);
  const open = (await get(`/api/flags?status=open&patientId=${p.id}`)).body;
  assert.equal(open.filter((f) => f.type === 'urgent' || f.type === 'checkTablet').length, 1, 'one item on the board, not two');
  const now = open.find((f) => f.id === flag.id);
  assert.deepEqual([now.type, now.severity, now.severityLabel], ['urgent', 'high', 'Urgent'], 'the more serious of the two levels');
  assert.match(now.reason, /Asked to send a photo of the pack\. Photo sent: shown to the phone lens\. A pack reads Redotil.*That is not on the verified prescription/);
  assert.equal(store.get().doseLogs.filter((l) => l.patientId === p.id && l.callId === (store.get().calls.at(-1) || {}).id).length, 0, 'nothing was logged as taken');
});

test('a photo that could not be read here goes to the nurse on that same flag, to look at herself', async () => {
  const { p, flag } = await askedForPhoto();
  // No reader is set up in this test, so taking the photo again would not help: it is sent as it is.
  const r = (await post('/api/lens/strip', { patientId: p.id, image: PHOTO, live: false })).body;
  assert.deepEqual([r.match, r.retry, r.flag.id], ['unread', false, flag.id]);
  const now = (await get(`/api/flags?status=open&patientId=${p.id}`)).body.find((f) => f.id === flag.id);
  assert.match(now.reason, /Photo sent: showed a medicine to the phone lens\. The photo could not be read: please look at it$/);
  assert.equal(now.severity, 'medium');
  assert.ok(now.scanId);
  assert.ok((await latestCall(p)).photoSent);
});
