'use strict';
// A medicine held up to the phone lens: what the patient is told, what the nurse is told, and
// what is written down. A photo never logs a dose and never tells a patient what to do.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-packs-'));
for (const k of ['SARVAM_API_KEY', 'Sarvamapi', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'LLM_API_KEY', 'GEMINI_API_KEY', 'Gemini_api_key', 'OPENAI_API_KEY', 'Chatgpt_api_key']) delete process.env[k];

const { createApp } = require('../server/app');
const store = require('../server/store');
const vision = require('../server/adapters/vision');

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/';
let server; let base;
const realPack = vision.readPack;
test.before(async () => {
  store.load();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());
test.afterEach(() => { vision.readPack = realPack; });
const call = async (method, p, body) => {
  const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
};
const post = (p, body) => call('POST', p, body || {});
const get = (p) => call('GET', p);
// One patient on the heart clinic sheet: aspirin 75, atorvastatin 40, metoprolol 25, pantoprazole 40.
async function heartPatient() {
  await post('/api/reset');
  const { patient } = (await post('/api/lens/sim/start')).body;
  const sheet = (await post('/api/prescriptions/scan', { patientId: patient.id, all: true, source: 'nurse_scan', image: PHOTO, fixture: 'cardiology', live: false })).body;
  for (const rx of sheet.drafts) assert.equal((await post(`/api/verify/${rx.id}`, { nurse: 'Nurse Asha', ack: true })).status, 200);
  return patient;
}
const show = async (p, more) => (await post('/api/lens/strip', { patientId: p.id, image: PHOTO, live: false, ...more })).body;
const flagOf = (r) => store.get().flags.find((f) => r.flag && f.id === r.flag.id);
// A reading as the readers would return it, for cases the sample packs do not have.
const reads = (packs, more = {}) => async () => ({ mode: 'live', provider: 'gemini', kind: 'medicine_pack', problems: [], steps: [], packs: packs.map((p) => ({ ...vision.normalizePack({ readable: true, confidence: 0.93, ...p }), facts: p.facts || {} })), ...more });

test('a pack past its expiry date reaches the nurse as urgent, even when it is the right medicine', async () => {
  const p = await heartPatient();
  const r = await show(p, { fixture: 'expired' });
  assert.equal(r.match, 'matched', 'it is the atorvastatin on the list');
  assert.equal(r.expiryStatus, 'expired');
  assert.equal(r.expiry, 'June 2026');
  assert.equal(r.made, '07/2024');
  assert.equal(r.batch, 'SAMPLE02');
  assert.equal(r.flag.severityLabel, 'Urgent');
  assert.match(flagOf(r).reason, /A pack reads Atorvastatin Tablets IP \(Atorvastatin 40 mg\), expiry June 2026\. That date has passed/);
  assert.equal(flagOf(r).type, 'urgent');
  assert.ok(flagOf(r).scanId, 'the photo goes with the flag');
  // The same medicine in date raises nothing.
  const fine = await show(p, { fixture: 'atorvastatin' });
  assert.equal(fine.match, 'matched');
  assert.equal(fine.expiryStatus, 'ok');
  assert.equal(fine.flag, null);
  // A date nobody could read is unknown, never passed off as fine.
  vision.readPack = reads([{ brand: 'Atorvastatin Tablets IP', composition: [{ name: 'Atorvastatin', strength: '40', unit: 'mg' }] }]);
  const noDate = await show(p);
  assert.equal(noDate.expiryStatus, 'unknown');
  assert.equal(noDate.expiry, null);
  assert.equal(noDate.flag, null);
  // A pack that expires within the month is a routine note for the nurse.
  vision.readPack = reads([{ brand: 'Atorvastatin Tablets IP', composition: [{ name: 'Atorvastatin', strength: '40', unit: 'mg' }], expiry: `${String(new Date(store.get().clock).getUTCMonth() + 1).padStart(2, '0')}/${new Date(store.get().clock).getUTCFullYear()}` }]);
  const soon = await show(p);
  assert.equal(soon.expiryStatus, 'soon');
  assert.equal(soon.flag.severityLabel, 'Routine');
  // Two readers reading two expiry dates: the date is in doubt, and the nurse is asked to look.
  vision.readPack = reads([{ brand: 'Atorvastatin Tablets IP', composition: [{ name: 'Atorvastatin', strength: '40', unit: 'mg' }], expiry: '06/2026', expiryDoubt: true }].map((x) => ({ ...x })));
  const realNormalize = vision.normalizePack;
  vision.readPack = async () => ({ mode: 'live', provider: 'sarvam-ocr+gemini', kind: 'medicine_pack', problems: [], steps: [],
    packs: [{ ...realNormalize({ readable: true, confidence: 0.9, brand: 'Atorvastatin Tablets IP', composition: [{ name: 'Atorvastatin', strength: '40', unit: 'mg' }], expiry: '06/2026' }), expiryDoubt: true, facts: {} }] });
  const doubt = await show(p);
  assert.equal(doubt.expiryStatus, 'unsure');
  assert.equal(doubt.flag.severityLabel, 'Soon');
  assert.match(flagOf(doubt).reason, /expiry date on Atorvastatin[^.]* could not be read for sure/);
});

test('another brand, a torn pack and a strength nobody could read each get their own plain answer', async () => {
  const p = await heartPatient();
  vision.readPack = reads([{ brand: 'Ecosprin 75', composition: [{ name: 'Aspirin', strength: '75', unit: 'mg' }] }]);
  const same = await show(p);
  assert.equal(same.match, 'matched', 'the sheet names the medicine, the pack is a brand of it');
  vision.readPack = reads([{ brand: 'Aspirin', composition: [], partial: true, confidence: 0.7 }]);
  const noStrength = await show(p);
  assert.equal(noStrength.match, 'name_only');
  assert.equal(noStrength.flag.severityLabel, 'Routine');
  assert.match(flagOf(noStrength).reason, /The strength on the pack could not be read/);
  vision.readPack = reads([{ brand: '', composition: [{ name: 'Metop' }], likely: 'Metoprolol', partial: true, confidence: 0.72 }]);
  const torn = await show(p);
  assert.equal(torn.match, 'partial');
  assert.equal(torn.partial, true);
  assert.equal(torn.medicine.medicine, 'Metoprolol');
  assert.equal(torn.flag.severityLabel, 'Soon');
  assert.match(flagOf(torn).reason, /part of its name missing[\s\S]*It looks like Metoprolol 25 mg/);
  vision.readPack = reads([{ brand: 'Atorvastatin Tablets IP', composition: [{ name: 'Atorvastatin', strength: '80', unit: 'mg' }] }]);
  const strength = await show(p);
  assert.equal(strength.match, 'strength_differs');
  assert.equal(strength.flag.severityLabel, 'Urgent');
  assert.match(flagOf(strength).reason, /The verified prescription says Atorvastatin 40 mg/);
});

test('a close relative of a medicine on the list reaches the nurse as urgent, and the patient is not told it is theirs', async () => {
  const p = await heartPatient();
  // The sheet says Metoprolol 25. The pack is a combination that carries the same name and number.
  vision.readPack = reads([{ pack_type: 'strip', side: 'back', brand: 'Metoprolol AM 25/5', composition: [{ name: 'Metoprolol', strength: '25', unit: 'mg' }, { name: 'Amlodipine', strength: '5', unit: 'mg' }] }]);
  const r = await show(p);
  assert.equal(r.match, 'name_differs');
  assert.equal(r.medicine.medicine, 'Metoprolol', 'the patient is shown which line of the sheet it was compared with');
  const flag = flagOf(r);
  assert.equal(flag.type, 'urgent');
  assert.match(flag.reason, /A pack reads Metoprolol AM 25\/5[\s\S]*The verified prescription says Metoprolol 25 mg: the names are close, but they are not the same medicine name/);
  const report = store.get().selfReports.find((x) => x.id === r.reportId);
  assert.equal(report.match, 'name_differs');
  assert.equal(store.get().slots.filter((x) => x.patientId === p.id && x.status === 'taken').length, 0);
  // One more word on the pack, and the medicine lists say the contents are the same (the sheet
  // says Pantoprazole 40; the strip is a brand of it with a release word): a look, not an alarm.
  vision.readPack = reads([{ pack_type: 'strip', side: 'back', brand: 'Pantoprazole SR', composition: [{ name: 'Pantoprazole', strength: '40', unit: 'mg' }] }]);
  const soft = await show(p);
  assert.deepEqual([soft.match, soft.sameContents], ['name_differs', true]);
  assert.equal(flagOf(soft).type, 'checkTablet');
  assert.equal(flagOf(soft).severity, 'medium');
  assert.match(flagOf(soft).reason, /the same contents, but not the same name/);
});

test('a name two readers could not agree on is never passed as a match', async () => {
  const p = await heartPatient();
  vision.readPack = reads([{ brand: 'Aspirin Gastro-resistant Tablets IP', composition: [{ name: 'Aspirin', strength: '75', unit: 'mg' }], facts: { agree: false } }]);
  const r = await show(p);
  assert.equal(r.match, 'unsure');
  assert.equal(r.band, 'hard');
  assert.equal(r.flag.severityLabel, 'Soon');
  assert.match(flagOf(r).reason, /seems to read Aspirin[\s\S]*could not be read for sure: the two readers read the name differently/);
  // A different medicine stays urgent however it was read.
  vision.readPack = reads([{ brand: 'Cetirizine Tablets IP', composition: [{ name: 'Cetirizine', strength: '10', unit: 'mg' }], facts: { agree: false } }]);
  assert.equal((await show(p)).match, 'different');
});

test('several packs in one photo are each checked, and the nurse gets one flag about all of them', async () => {
  const p = await heartPatient();
  const before = store.get().flags.length;
  const r = await show(p, { fixture: 'three' });
  assert.equal(r.packs.length, 3);
  assert.deepEqual(r.packs.map((x) => x.match), ['unsure', 'different', 'different'], 'the torn strip is not passed as a match');
  assert.equal(r.match, 'different', 'the answer is about the pack a nurse most needs to see');
  assert.equal(store.get().flags.length, before + 1, 'one flag, not three');
  assert.equal(r.flag.severityLabel, 'Urgent');
  assert.match(flagOf(r).reason, /Telvas H[\s\S]*not on the verified prescription[\s\S]*Omlek RD/);
  const report = store.get().selfReports.at(-1);
  assert.equal(report.packs, 3);
  assert.equal(report.kind, 'strip');
});

test('a photo that is not a pack is sent to the right place, and a photo nobody can read is first the patient\'s to retake', async () => {
  const p = await heartPatient();
  vision.readPack = async () => ({ mode: 'live', provider: 'gemini', kind: 'prescription', problems: [], steps: [], packs: [] });
  const sheet = await show(p);
  assert.equal(sheet.match, 'wrong_kind');
  assert.equal(sheet.kind, 'prescription');
  assert.equal(sheet.flag, null);
  vision.readPack = realPack;

  const first = await show(p, { fixture: 'plain_foil' });
  assert.equal(first.match, 'unread');
  assert.equal(first.retry, true);
  assert.equal(first.flag, null);
  assert.match(first.note, /Turn it over so the printed name faces the camera/);
  assert.equal(first.unitsLeft, 7, 'the tablets left can still be counted from the plain side');
  const asked = await show(p, { fixture: 'plain_foil', sendAnyway: true });
  assert.equal(asked.flag.severityLabel, 'Soon', 'it goes to the nurse when the patient asks');
  // With no reader set up on the server, taking it again would not help: it goes at once.
  const noReader = await show(p, {});
  assert.equal(noReader.match, 'unread');
  assert.equal(noReader.retry, false);
  assert.match(flagOf(noReader).reason, /The photo could not be read: please look at it/);
  // Worry said with the photo outranks everything read from it.
  const worried = await show(p, { fixture: 'aspirin', text: 'I have chest pain and I cannot breathe' });
  assert.equal(worried.match, 'worried');
  assert.equal(worried.flag.severityLabel, 'Emergency');
});

test('the same pack shown again, or the same photo sent again, joins the flag that is already open', async () => {
  const p = await heartPatient();
  const open = () => store.get().flags.filter((f) => f.patientId === p.id && f.status === 'open');
  // A pack that is not on the list, held up five times: the nurse is told once.
  const first = await show(p, { fixture: 'cetirizine' });
  assert.equal(first.match, 'different');
  for (let i = 0; i < 4; i += 1) assert.equal((await show(p, { fixture: 'cetirizine' })).flag.id, first.flag.id);
  assert.equal(open().length, 1);
  assert.equal(store.get().selfReports.filter((r) => r.patientId === p.id && r.kind === 'strip').length, 5, 'each showing is still written down');
  // A photo nobody can read, sent to the nurse again and again: one flag.
  const sent = await show(p, { fixture: 'blurred', sendAnyway: true });
  for (let i = 0; i < 4; i += 1) assert.equal((await show(p, { fixture: 'blurred', sendAnyway: true })).flag.id, sent.flag.id);
  assert.equal(open().length, 2);
  // Different words said with the same pack are a different thing to tell the nurse.
  const worried = await show(p, { fixture: 'cetirizine', text: 'I took two of these by mistake' });
  assert.notEqual(worried.flag.id, first.flag.id);
  // Once the nurse has closed a flag, showing the pack again raises a new one.
  await post(`/api/flags/${first.flag.id}/close`, { outcome: 'called_patient', nurse: 'Nurse Asha' });
  assert.notEqual((await show(p, { fixture: 'cetirizine' })).flag.id, first.flag.id);
});

test('for a young child the Lens is told that a parent or carer answers, and typed patient details are kept short', async () => {
  await post('/api/reset');
  const make = async (name, age) => (await post('/api/patients', { name, age, lang: 'hi', phone: '+91 90000 00007', family: { name: 'Sunita', relation: 'Mother' },
    consent: { calls: true, stopInfo: true, recordedBy: 'Nurse Asha' } })).body;
  const child = await make('Meera Joshi', 7);
  const teen = await make('Rohan Joshi', 15);
  const pack = async (p) => (await get(`/api/lens/pack/${p.id}`)).body.patient;
  assert.deepEqual([(await pack(child)).age, (await pack(child)).carer], [7, true]);
  assert.equal((await pack(teen)).carer, false);
  // What the phone hears for a child is written down as coming from the carer.
  await post('/api/lens/strip', { patientId: child.id, fixture: 'cetirizine' });
  await post('/api/lens/strip', { patientId: teen.id, fixture: 'cetirizine' });
  const reports = store.get().selfReports;
  assert.equal(reports.find((r) => r.patientId === child.id).byCarer, true);
  assert.equal(reports.find((r) => r.patientId === teen.id).byCarer, undefined);
  const odd = await make(`${'Anantha'.repeat(40)}`, 4000);
  assert.equal(odd.name.length, 80);
  assert.equal(odd.age, null, 'an age nobody has is not kept');
  assert.equal((await pack(odd)).carer, false);
  const junk = (await post('/api/patients', { name: 'Kiran', age: 30, lang: 'hi', phone: { a: 1 }, notes: ['x'], family: 'none', consent: { calls: true, stopInfo: true, recordedBy: 'Nurse Asha' } })).body;
  assert.deepEqual([junk.phone, junk.notes, junk.family.name], ['', '', '']);
});

test('showing a pack never logs a dose, whatever it reads', async () => {
  const p = await heartPatient();
  const taken = () => store.get().slots.filter((s) => s.patientId === p.id && s.status === 'taken').length;
  const before = taken();
  for (const fixture of ['aspirin', 'atorvastatin', 'expired', 'three', 'plain_foil', 'telvas_h']) await show(p, { fixture });
  await show(p, { fixture: 'match' });
  assert.equal(taken(), before);
  assert.equal(store.get().doseLogs.filter((l) => l.patientId === p.id).length, 0);
  for (const r of store.get().selfReports.filter((x) => x.patientId === p.id)) assert.equal(r.via, 'lens');
});
