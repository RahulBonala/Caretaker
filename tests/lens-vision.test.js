'use strict';
// The Vision Hack build: a photographed sheet becomes drafts a nurse must check, the phone lens
// records what the patient shows and says as self reported, and anything worrying reaches the
// nurse as a flag. Through all of it, nothing is logged as taken without a spoken yes.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-lens-'));
for (const k of ['SARVAM_API_KEY', 'Sarvamapi', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'LLM_API_KEY', 'GEMINI_API_KEY', 'Gemini_api_key', 'OPENAI_API_KEY', 'Chatgpt_api_key']) delete process.env[k];

const { createApp } = require('../server/app');
const store = require('../server/store');
const vision = require('../server/adapters/vision');
const intents = require('../server/intents');
const M = require('../server/model');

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
const lakshmi = async () => (await get('/api/patients')).body.find((p) => p.name.startsWith('Lakshmi'));

test('the three sample sheets read the same every time, with the hard lines marked for the nurse', async () => {
  const printed = await vision.scanPrescription({ fixture: 'cardiology' });
  assert.equal(printed.mode, 'fixture');
  assert.equal(printed.items.length, 5);
  assert.deepEqual(printed.review[2].unclear, ['strength'], 'the dose corrected by hand is marked');
  assert.match(printed.review[2].note, /struck through/);
  assert.equal(printed.items[4].is_sos_prn, true);
  assert.deepEqual(vision.scheduleOf(printed.items[4]).slots, [], 'an as-needed medicine has no call times');

  const hand = await vision.scanPrescription({ fixture: 'handwritten' });
  assert.deepEqual(hand.review[2].unclear, ['strength', 'duration_days']);
  assert.match(hand.review[2].meaning, /Sucralfate 10 ml: before breakfast, before lunch and before dinner, for 7 days\./);

  const discharge = await vision.scanPrescription({ fixture: 'discharge' });
  assert.equal(discharge.items.length, 8);
  const risky = discharge.items.filter((i) => i.high_risk_flag).map((i) => i.drug_name);
  assert.deepEqual(risky, ['Warfarin', 'Insulin Glargine', 'Ibuprofen'], 'a blood thinner, insulin, and a pain reliever next to a blood thinner');
  for (const item of discharge.items) assert.deepEqual(Object.keys(item), vision.SCHEMA_KEYS, 'the 13 schema fields are unchanged');
});

test('a pain reliever is high risk only when a blood thinner is on the same sheet', () => {
  const alone = vision.applyComboRules([vision.parseMedicationLine('Tab. Ibuprofen 400 mg 1-0-1 after food x 3 days')]);
  assert.equal(alone[0].high_risk_flag, false);
  const both = vision.applyComboRules(['Tab. Aspirin 75 mg 0-1-0 after lunch x 30 days', 'Tab. Ibuprofen 400 mg 1-0-1 after food x 3 days'].map((l) => vision.parseMedicationLine(l)));
  assert.equal(both[1].high_risk_flag, true);
  assert.match(both[1].high_risk_reason, /Blood thinner and pain reliever/);
});

test('Sarvam OCR text is put in reading order, whatever shape the blocks arrive in', () => {
  const out = { documents: [{ pages: [{ blocks: [{ text: 'Tab. B 5 mg', reading_order: 2 }, { text: 'Tab. A 10 mg', reading_order: 1 }, { text: '  ' }] }] }] };
  assert.equal(vision.ocrText(out), 'Tab. A 10 mg\nTab. B 5 mg');
  assert.equal(vision.ocrText(null), '');
});

test('with no reader key a real photo falls back to the sample reading, and says so', async () => {
  const r = await vision.scanPrescription({ image: PHOTO });
  assert.equal(r.mode, 'fixture');
  assert.equal(r.provider, 'deterministic-fixture');
});

test('a scanned sheet makes one draft per timed medicine, none for an as-needed one, and no calls', async () => {
  await post('/api/reset');
  const p = await lakshmi();
  const before = (await get(`/api/slots?patientId=${p.id}`)).body.length;
  const preview = await post('/api/prescriptions/scan/preview', { image: PHOTO, fixture: 'handwritten' });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.items.length, 4);
  assert.equal((await get('/api/prescriptions')).body.filter((r) => r.status === 'draft_unverified').length, 0, 'a preview saves nothing');

  const scan = await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', by: 'Asha', image: PHOTO, items: preview.body.items, mode: preview.body.mode });
  assert.equal(scan.status, 200);
  assert.equal(scan.body.drafts.length, 3);
  assert.equal(scan.body.asNeeded.length, 1);
  assert.ok(scan.body.drafts.every((d) => d.status === 'draft_unverified' && d.verified === false && d.scanId === scan.body.scanId));
  assert.equal((await get(`/api/slots?patientId=${p.id}`)).body.length, before, 'no dose slot exists before a nurse confirms');
  const kept = (await get(`/api/scans/${scan.body.scanId}`)).body;
  assert.equal(kept.image, PHOTO, 'the photo is kept once, on the scan');
});

test('an unclear line starts calls only after the nurse says it was checked, and her corrections are kept', async () => {
  await post('/api/reset');
  const p = await lakshmi();
  const scan = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', image: PHOTO, fixture: 'handwritten', live: false })).body;
  const syrup = scan.drafts.find((d) => d.medicine === 'Sucralfate');
  assert.deepEqual(syrup.unclearWords, ['dose', 'number of days']);

  const refused = await post(`/api/verify/${syrup.id}`, { nurse: 'Asha' });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /checked against the photo/);
  assert.equal((await get(`/api/slots?patientId=${p.id}`)).body.filter((s) => s.prescriptionId === syrup.id).length, 0);

  const ok = await post(`/api/verify/${syrup.id}`, { nurse: 'Asha', ack: true, edits: { days: 5, slots: ['breakfast', 'dinner'] } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.prescription.status, 'active');
  assert.equal(ok.body.prescription.days, 5);
  assert.deepEqual(ok.body.prescription.audit.map((a) => a.field).sort(), ['days', 'slots']);
  assert.equal(ok.body.prescription.checked.by, 'Asha');
  assert.ok((await get(`/api/slots?patientId=${p.id}`)).body.some((s) => s.prescriptionId === syrup.id));

  // The photo goes once the last draft from the sheet is confirmed or removed.
  assert.equal((await get(`/api/scans/${scan.scanId}`)).body.hasImage, true);
  for (const d of scan.drafts.filter((x) => x.id !== syrup.id)) {
    const r = d.medicine === 'Pantoprazole' ? await post(`/api/prescriptions/${d.id}/cancel`, { by: 'Asha' }) : await post(`/api/verify/${d.id}`, { nurse: 'Asha', ack: true });
    assert.equal(r.status, 200);
  }
  const after = (await get(`/api/scans/${scan.scanId}`)).body;
  assert.equal(after.hasImage, false);
  assert.equal(after.image, null);
});

test('a bad edit is refused and changes nothing', async () => {
  await post('/api/reset');
  const p = await lakshmi();
  const scan = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, image: PHOTO, fixture: 'cardiology', live: false })).body;
  const d = scan.drafts[0];
  assert.equal((await post(`/api/verify/${d.id}`, { ack: true, edits: { slots: [] } })).status, 400);
  assert.equal((await post(`/api/verify/${d.id}`, { ack: true, edits: { days: 0 } })).status, 400);
  assert.equal((await post(`/api/verify/${d.id}`, { ack: true, edits: { medicine: '  ' } })).status, 400);
  assert.equal((await get('/api/prescriptions')).body.find((r) => r.id === d.id).status, 'draft_unverified');
});

test('an oversized photo is refused with words a nurse can act on', async () => {
  const p = await lakshmi();
  const huge = `data:image/jpeg;base64,${'A'.repeat(1400001)}`;
  const r = await post('/api/prescriptions/scan', { patientId: p.id, all: true, image: huge });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /too large/);
});

test('flags are sorted most severe first, then by the longest wait, and close only with what was done', async () => {
  await post('/api/reset');
  const p = await lakshmi();
  await post('/api/lens/sync', { patientId: p.id, events: [{ id: 'q-1', kind: 'question', text: 'can I take this after tea' }] });
  await post('/api/lens/sync', { patientId: p.id, events: [{ id: 'q-2', kind: 'question', text: 'I feel dizzy since morning' }] });
  await post('/api/lens/sync', { patientId: p.id, events: [{ id: 'q-3', kind: 'question', text: 'I have chest pain' }] });
  const open = (await get('/api/flags?status=open')).body;
  const tiers = open.map((f) => M.SEVERITY_ORDER[f.severity]);
  assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b), 'never a less severe flag above a more severe one');
  assert.equal(open[0].severity, 'critical');
  assert.equal(open[0].severityLabel, 'Emergency');
  assert.equal(open[0].words, 'I have chest pain');
  assert.ok(open[0].medicines.length >= 1, 'the flag carries the medicines the patient is on');

  const noWhy = await post(`/api/flags/${open[0].id}/close`, { outcome: 'no_action_needed' });
  assert.equal(noWhy.status, 400);
  assert.equal((await post(`/api/flags/${open[0].id}/close`, { outcome: 'made_up' })).status, 400);
  const closed = await post(`/api/flags/${open[0].id}/close`, { outcome: 'referred_to_doctor', nurse: 'Asha' });
  assert.equal(closed.status, 200);
  assert.equal(closed.body.outcome, 'referred_to_doctor');
  assert.equal(closed.body.audit[0].by, 'Asha');
  // The old one-tap close still works and is recorded as a call back.
  const quick = await post(`/api/flags/${open[1].id}/close`, { note: 'Called back' });
  assert.equal(quick.body.outcome, 'called_patient');
});

test('emergency words win over a yes, in English, Hindi and Telugu', () => {
  const cases = [['en', 'yes but I cannot breathe'], ['en', 'I took it and I have chest pain'], ['hi', 'haan le li, seene mein dard hai'], ['hi', 'सीने में दर्द है'],
    ['te', 'వేసుకున్నాను, కానీ ఛాతీ నొప్పిగా ఉంది'], ['te', 'ఊపిరి ఆడటం లేదు'], ['ta', 'நெஞ்சு வலி இருக்கு'], ['kn', 'ಎದೆ ನೋವು ಇದೆ']];
  for (const [lang, text] of cases) {
    const r = intents.parse(text, { lang });
    assert.equal(r.intent, 'unwell', `"${text}" goes to the nurse`);
    assert.equal(intents.classifySeverity({ words: text, intent: r.intent, type: 'urgent' }).severity, 'critical', `"${text}" is an emergency`);
  }
  assert.equal(intents.parse('yes', { lang: 'en' }).intent, 'yes');
  assert.equal(intents.parse('haan le li', { lang: 'hi' }).intent, 'taken');
});

test('a lens check-in is the dose call itself: a yes and a read-back yes log the dose, as self reported', async () => {
  await post('/api/reset');
  const p = await lakshmi();
  let c = (await post('/api/lens/checkin', { patientId: p.id })).body;
  assert.equal(c.status, 'active');
  assert.equal(c.lens, true);
  assert.equal(c.stage, 'identity');
  for (const text of ['yes', 'yes', 'yes']) c = (await post(`/api/calls/${c.id}/reply`, { text, via: 'typed' })).body;
  assert.equal(c.stage, 'confirm', 'the dose is read back before it is logged');
  assert.equal((await get(`/api/slots?patientId=${p.id}`)).body.find((s) => s.id === c.slotId).status, 'calling', 'not taken yet');
  c = (await post(`/api/calls/${c.id}/reply`, { text: 'yes', via: 'typed' })).body;
  assert.equal(c.outcome, 'taken');
  const reports = (await get(`/api/selfreports?patientId=${p.id}`)).body;
  assert.equal(reports[0].kind, 'checkin');
  assert.equal(reports[0].logged, true);
  assert.equal(reports.filter((r) => r.callId === c.id).length, 1, 'written down once');
  assert.equal((await get('/api/measures')).body.logsWithoutYes, 0);
});

test('answers kept with no network go through the same rules when they arrive, once', async () => {
  await post('/api/reset');
  const p = await lakshmi();
  const events = [{ id: 'away-1', kind: 'checkin', offline: true, replies: ['yes', 'yes', 'I took it but I have chest pain', 'yes'] }];
  const first = await post('/api/lens/sync', { patientId: p.id, events });
  assert.equal(first.body.results[0].result, 'urgent');
  assert.equal(first.body.results[0].logged, false, 'a symptom is never logged as taken, whatever was said after it');
  const again = await post('/api/lens/sync', { patientId: p.id, events });
  assert.equal(again.body.results[0].result, 'duplicate');
  const flags = (await get(`/api/flags?status=open&patientId=${p.id}`)).body.filter((f) => f.words === 'I took it but I have chest pain');
  assert.equal(flags.length, 1);
  assert.equal(flags[0].severity, 'critical');
  assert.equal((await get(`/api/selfreports?patientId=${p.id}`)).body[0].offline, true);
  assert.equal((await get('/api/measures')).body.logsWithoutYes, 0);

  const unclear = await post('/api/lens/sync', { patientId: p.id, events: [{ id: 'away-2', kind: 'checkin', offline: true, replies: ['yes', 'yes'] }] });
  assert.equal(unclear.body.results[0].logged, false, 'answers that stop before the dose question log nothing');
});

test('a pack shown to the lens is compared with the prescription by its printed words only', async () => {
  await post('/api/reset');
  const p = await lakshmi();
  const rx = [{ medicine: 'Amoxiclav', dose: '625 mg' }];
  assert.equal(vision.matchStrip({ readable: true, brand: 'Augmentin Duo', composition: '', strength: '625', unit: 'mg' }, rx).match, 'matched');
  assert.equal(vision.matchStrip({ readable: true, brand: 'Amoxiclav', composition: '', strength: '375', unit: 'mg' }, rx).match, 'strength_differs');
  assert.equal(vision.matchStrip({ readable: true, brand: 'Amoxiclav', composition: '', strength: '', unit: '' }, rx).match, 'name_only');
  assert.equal(vision.matchStrip({ readable: true, brand: 'Cetirizine', composition: '', strength: '10', unit: 'mg' }, rx).match, 'different');
  assert.equal(vision.matchStrip({ readable: false }, rx).match, 'unread');

  const ok = (await post('/api/lens/strip', { patientId: p.id, image: PHOTO, fixture: 'amoxiclav', live: false })).body;
  assert.equal(ok.match, 'matched');
  assert.equal(ok.flag, null, 'a match raises no flag');
  assert.equal(ok.medicine.medicine, 'Amoxiclav');

  const other = (await post('/api/lens/strip', { patientId: p.id, image: PHOTO, fixture: 'cetirizine', live: false })).body;
  assert.equal(other.match, 'different');
  assert.equal(other.flag.severity, 'high');
  const blurred = (await post('/api/lens/strip', { patientId: p.id, image: PHOTO, fixture: 'blurred', live: false })).body;
  assert.equal(blurred.match, 'unread');
  assert.equal(blurred.flag, null, 'the first photo that cannot be read is the patient\'s to take again');
  assert.equal(blurred.retry, true);
  const blurredAgain = (await post('/api/lens/strip', { patientId: p.id, image: PHOTO, fixture: 'blurred', live: false })).body;
  assert.equal(blurredAgain.flag.severity, 'medium', 'the second one in a row goes to the nurse with the photo');
  assert.equal(blurredAgain.retry, false);
  const worried = (await post('/api/lens/strip', { patientId: p.id, image: PHOTO, fixture: 'amoxiclav', live: false, text: 'I took two and I feel dizzy' })).body;
  assert.equal(worried.match, 'worried');
  assert.ok(['critical', 'high'].includes(worried.flag.severity));

  // Every look is written down as self reported; a photo is kept only where a nurse must see it.
  const reports = (await get(`/api/selfreports?patientId=${p.id}`)).body.filter((r) => r.kind === 'strip');
  assert.deepEqual(reports.map((r) => r.match), ['worried', 'unread', 'unread', 'different', 'matched']);
  const flags = (await get(`/api/flags?status=open&patientId=${p.id}`)).body;
  const withPhoto = flags.find((f) => f.id === other.flag.id);
  assert.equal((await get(`/api/scans/${withPhoto.scanId}`)).body.image, PHOTO);
  await post(`/api/flags/${withPhoto.id}/close`, { outcome: 'called_patient' });
  assert.equal((await get(`/api/scans/${withPhoto.scanId}`)).body.image, null, 'the photo is deleted when its flag is closed');
  // Showing a pack never logs a dose.
  assert.equal((await get(`/api/slots?patientId=${p.id}`)).body.filter((s) => s.status === 'taken' && s.takenAt >= reports[4].at).length, 0);
});

test('only a photo is taken as a photo, and the family view sees neither the words nor the photo', async () => {
  await post('/api/reset');
  const p = await lakshmi();
  for (const image of ['javascript:alert(1)', 'data:text/html;base64,PGI+', 'data:image/svg+xml;base64,PHN2Zz4=']) {
    assert.equal((await post('/api/prescriptions/scan/preview', { image })).status, 400, `${image.slice(0, 20)} is refused as a sheet`);
    assert.equal((await post('/api/lens/strip', { patientId: p.id, image })).status, 400, `${image.slice(0, 20)} is refused as a pack`);
  }
  const bad = await post('/api/lens/sync', { patientId: p.id, events: [{ id: 'bad-photo', kind: 'question', text: 'see this', image: 'data:text/html;base64,PGI+' }] });
  assert.equal(bad.body.results[0].result, 'refused');

  await post('/api/lens/strip', { patientId: p.id, image: PHOTO, fixture: 'blurred', live: false, text: 'is this the right one' });
  const family = (await get(`/api/report/${p.id}?view=family`)).body;
  assert.ok(family.flags.length >= 1);
  assert.ok(family.flags.every((f) => f.words === null && f.scanId === null), 'no words and no photo reach the family view');
  assert.ok(family.flags.filter((f) => f.status === 'open').every((f) => !/phone lens/.test(f.reason)), 'nor what the patient showed');
});

test('the pack kept on the phone has the regimen, the questions and the words that mean a nurse is needed', async () => {
  await post('/api/reset');
  const p = await lakshmi();
  const pack = (await get(`/api/lens/pack/${p.id}`)).body;
  assert.equal(pack.patient.id, p.id);
  assert.ok(pack.regimen.length >= 1);
  assert.equal(pack.questions.length, 4);
  for (const q of pack.questions) assert.ok(q.text && q.en);
  assert.ok(pack.alertWords.includes('dizzy'));
  assert.ok(pack.lines.unwell.en.includes('108'));
  assert.equal((await get('/api/lens/pack/nobody')).status, 404);
});

test('the simulation makes one marked patient and clears only what it made', async () => {
  await post('/api/reset');
  const before = (await get('/api/patients')).body.length;
  const a = (await post('/api/lens/sim/start')).body;
  assert.equal(a.patient.simulation, true);
  assert.equal(a.cleared, 0);
  const scan = (await post('/api/prescriptions/scan', { patientId: a.patient.id, all: true, image: PHOTO, fixture: 'cardiology', live: false })).body;
  assert.equal(scan.drafts.length, 4);
  for (const d of scan.drafts) assert.equal((await post(`/api/verify/${d.id}`, { nurse: 'Nurse Asha (simulation)', ack: true })).status, 200);
  const pack = (await get(`/api/lens/pack/${a.patient.id}`)).body;
  assert.equal(pack.regimen.length, 4);
  assert.ok(pack.regimen.every((r) => r.verifiedBy === 'Nurse Asha (simulation)'));
  const match = (await post('/api/lens/strip', { patientId: a.patient.id, fixture: 'match', medicineId: pack.next.rxId, live: false })).body;
  assert.equal(match.match, 'matched');

  const b = (await post('/api/lens/sim/start')).body;
  assert.equal(b.cleared, 1);
  assert.equal((await get('/api/patients')).body.length, before + 1, 'the first run is gone, the sample patients are untouched');
  assert.equal((await get('/api/prescriptions')).body.filter((r) => r.patientId === a.patient.id).length, 0);
  assert.equal((await post('/api/lens/sim/clear')).body.cleared, 1);
  assert.equal((await get('/api/patients')).body.length, before);
});

test('the Lens screen has a real address and is in the sitemap', async () => {
  const page = await fetch(`${base}/lens`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<title>Lens: phone camera and hands-free check-in \| Care Taker<\/title>/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'public', 'sitemap.xml'), 'utf8'), /caretaker-seven\.vercel\.app\/lens</);
  assert.equal((await fetch(`${base}/sw.js`)).status, 200);
  for (const f of ['sample-printed', 'sample-handwritten', 'sample-discharge', 'strip-aspirin', 'strip-cetirizine', 'strip-blurred']) {
    assert.equal((await fetch(`${base}/img/rx/${f}.jpg`)).status, 200, `${f}.jpg is served`);
  }
});
