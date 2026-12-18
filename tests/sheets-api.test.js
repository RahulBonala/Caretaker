'use strict';
// A prescription sheet through the API: pages, the letterhead, the hospital a call names, the
// checks on the whole sheet, lines with no time of day, and medicines that get no calls.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-sheets-'));
for (const k of ['SARVAM_API_KEY', 'Sarvamapi', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'LLM_API_KEY', 'GEMINI_API_KEY', 'Gemini_api_key', 'OPENAI_API_KEY', 'Chatgpt_api_key']) delete process.env[k];

const { createApp } = require('../server/app');
const store = require('../server/store');
const M = require('../server/model');
const lang = require('../server/lang');

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/';
const PAGE2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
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
const named = async (name) => (await get('/api/patients')).body.find((p) => p.name.startsWith(name));
const verifyAll = async (drafts, more = {}) => { for (const rx of drafts) assert.equal((await post(`/api/verify/${rx.id}`, { nurse: 'Nurse Asha', ack: true, ...more })).status, 200); };

test('a sheet of several pages is read as one sheet, and every page is kept until a nurse has checked it', async () => {
  await post('/api/reset');
  const p = await named('Lakshmi');
  const five = await post('/api/prescriptions/scan/preview', { patientId: p.id, images: [PHOTO, PHOTO, PHOTO, PHOTO, PHOTO], fixture: 'neuro' });
  assert.equal(five.status, 400);
  assert.match(five.body.error, /up to 4 pages/);
  const badPage = await post('/api/prescriptions/scan/preview', { patientId: p.id, images: [PHOTO, 'data:text/html;base64,PGI+'], fixture: 'neuro' });
  assert.equal(badPage.status, 400, 'one page that is not a photo refuses the whole sheet');

  const pv = (await post('/api/prescriptions/scan/preview', { patientId: p.id, images: [PHOTO, PAGE2], fixture: 'neuro' })).body;
  assert.equal(pv.pages, 2);
  assert.equal(pv.header.hospital, 'Riverbend Hospitals');
  assert.equal(pv.header.doctor, 'Dr. S. Prakash Reddy');
  assert.match(pv.greeting.en, /from Riverbend Hospitals after-care/, 'the preview shows how the call will greet the patient');
  assert.equal(pv.greeting.lang, 'te');
  assert.equal(pv.sheet.lines, 3);
  assert.ok(pv.items.every((i) => i.score >= 0 && i.band && Array.isArray(i.reasons)));

  const saved = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', by: 'Nurse Asha', images: [PHOTO, PAGE2], items: pv.items, header: pv.header, mode: pv.mode, provider: pv.provider })).body;
  assert.equal(saved.drafts.length, 3);
  assert.deepEqual(saved.drafts.map((r) => r.score), pv.items.map((i) => i.score), 'a line saved from the preview keeps its score');
  assert.deepEqual(saved.drafts.map((r) => r.hospital), Array(3).fill('Riverbend Hospitals'));
  const scan = (await get(`/api/scans/${saved.scanId}`)).body;
  assert.deepEqual(scan.images, [PHOTO, PAGE2]);
  assert.equal(scan.image, PHOTO, 'older screens still get the first page');
  await verifyAll(saved.drafts.slice(0, 2));
  assert.equal((await get(`/api/scans/${saved.scanId}`)).body.images.length, 2, 'the pages stay while one line is unchecked');
  await verifyAll(saved.drafts.slice(2));
  const done = (await get(`/api/scans/${saved.scanId}`)).body;
  assert.deepEqual(done.images, []);
  assert.equal(done.settled, true);
  assert.ok(done.imageDeletedAt);
});

test('the hospital on the prescription is the hospital the call says it is from', async () => {
  await post('/api/reset');
  const p = await named('Lakshmi');
  assert.equal(p.hospital, 'City Hospital');
  const saved = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', image: PHOTO, fixture: 'neuro', live: false })).body;
  assert.equal((await named('Lakshmi')).hospital, 'City Hospital', 'a name read from a photo changes nothing until a nurse has checked the sheet');
  await verifyAll(saved.drafts);
  const after = await named('Lakshmi');
  assert.equal(after.hospital, 'Riverbend Hospitals');
  assert.equal(after.hospitalFrom, saved.scanId);

  // A call about a medicine from that sheet greets with its hospital.
  const d = store.get();
  const rx = d.prescriptions.find((r) => r.medicine === 'Ginkoren-D');
  const old = d.prescriptions.find((r) => r.medicine === 'Amoxiclav');
  assert.equal(lang.line('te', 'hello', { hospital: M.hospitalFor(after, rx) }).en, 'Hello. This is Care Taker, an automated assistant from Riverbend Hospitals after-care.');
  assert.match(lang.line('te', 'hello', { hospital: M.hospitalFor(after, rx) }).text, /Riverbend Hospitals/);
  assert.equal(M.hospitalFor(after, old), 'Riverbend Hospitals', 'a medicine with no sheet of its own uses the patient\'s hospital, now the newest checked sheet');
  assert.equal(M.hospitalFor({}, null), 'City Hospital', 'with nothing known the usual name is used');

  // The nurse corrects the name read off the letterhead: the medicines, the patient and the phone pack follow, and the change is kept.
  const fixed = await call('PATCH', `/api/scans/${saved.scanId}`, { hospital: 'Riverbend Hospital, Kurnool', doctor: 'Dr. S. P. Reddy', nurse: 'Nurse Asha' });
  assert.equal(fixed.status, 200);
  assert.equal((await named('Lakshmi')).hospital, 'Riverbend Hospital, Kurnool');
  const pack = (await get(`/api/lens/pack/${p.id}`)).body;
  assert.equal(pack.regimen.find((r) => r.medicine === 'Inderal').hospital, 'Riverbend Hospital, Kurnool');
  assert.equal(pack.regimen.find((r) => r.medicine === 'Inderal').doctor, 'Dr. S. P. Reddy');
  assert.match(pack.greeting.en, /Riverbend Hospital, Kurnool/);
  const audit = store.get().scans.find((x) => x.id === saved.scanId).audit;
  assert.deepEqual(audit.map((a) => [a.field, a.from, a.to, a.by]), [['hospital', 'Riverbend Hospitals', 'Riverbend Hospital, Kurnool', 'Nurse Asha'], ['doctor', 'Dr. S. Prakash Reddy', 'Dr. S. P. Reddy', 'Nurse Asha']]);
  assert.equal((await call('PATCH', '/api/scans/nope', { hospital: 'X' })).status, 404);
});

test('a hospital name printed in an Indian script is said as printed where that script is read, and in English letters elsewhere', () => {
  const rx = { hospital: 'శ్రీ బాలాజీ హాస్పిటల్', hospitalLatin: 'Sri Balaji Hospital' };
  assert.match(lang.line('te', 'hello', { hospital: M.hospitalFor({}, rx) }).text, /శ్రీ బాలాజీ హాస్పిటల్/);
  assert.match(lang.line('te', 'hello', { hospital: M.hospitalFor({}, rx) }).en, /Sri Balaji Hospital/);
  assert.match(lang.line('hi', 'hello', { hospital: M.hospitalFor({}, rx) }).text, /Sri Balaji Hospital/);
  assert.doesNotMatch(lang.line('hi', 'hello', { hospital: M.hospitalFor({}, rx) }).text, /[\u0C00-\u0C7F]/, 'Telugu letters are not put into a Hindi sentence');
  assert.match(lang.line('ta', 'hello', { hospital: M.hospitalFor({}, { hospital: 'శ్రీ బాలాజీ హాస్పిటల్' }) }).text, /City Hospital/, 'with no English form to say, the usual name is used');
  for (const code of lang.codes()) assert.doesNotMatch(lang.line(code, 'hello', { hospital: M.hospitalFor({}, rx) }).text, /\{hospital\}/);
});

test('a sheet written for someone else is stopped until a person says it is right', async () => {
  await post('/api/reset');
  const p = await named('Arjun');
  const pv = (await post('/api/prescriptions/scan/preview', { patientId: p.id, image: PHOTO, fixture: 'cardiology' })).body;
  assert.deepEqual(pv.warnings.map((w) => `${w.level}:${w.code}`), ['stop:name_differs']);
  assert.match(pv.warnings[0].text, /written for Ramesh Kumar\. This patient is Arjun/);
  // At the desk the nurse settles it before saving.
  const refused = await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', image: PHOTO, fixture: 'cardiology', live: false });
  assert.equal(refused.status, 400);
  assert.equal(store.get().scans, undefined, 'nothing is kept from a refused sheet');
  const ok = await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', by: 'Nurse Asha', image: PHOTO, fixture: 'cardiology', live: false, confirmed: true });
  assert.equal(ok.status, 200);
  assert.deepEqual(store.get().scans[0].confirmed.by, 'Nurse Asha');
  await verifyAll(ok.body.drafts.slice(0, 1));

  // From the patient's phone the doubt travels with the sheet, and the nurse settles it.
  const sent = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'patient_scan', image: PHOTO, fixture: 'cardiology', live: false })).body;
  const first = sent.drafts[0];
  const stopped = await post(`/api/verify/${first.id}`, { nurse: 'Nurse Asha', ack: true });
  assert.equal(stopped.status, 400);
  assert.match(stopped.body.error, /written for Ramesh Kumar[\s\S]*Tick the box to say you checked this/);
  assert.equal((await post(`/api/verify/${first.id}`, { nurse: 'Nurse Asha', ack: true, ackSheet: true })).status, 200);
  assert.equal((await post(`/api/verify/${sent.drafts[1].id}`, { nurse: 'Nurse Asha', ack: true })).status, 200, 'the sheet is settled once, not once for every line');
});

test('a line with no time of day never gets one made up: the nurse chooses before it can start calls', async () => {
  await post('/api/reset');
  const p = await named('Arjun');
  const saved = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', image: PHOTO, fixture: 'skin', live: false })).body;
  assert.deepEqual(saved.drafts.map((r) => r.medicine), ['Follijuv', 'Azithromycin'], 'only the two swallowed medicines are drafts');
  const azi = saved.drafts[1];
  assert.deepEqual(azi.slots, []);
  assert.ok(azi.unclear.includes('frequency_code'));
  assert.match(azi.reasons.join(' '), /No time of day is written/);
  const stopped = await post(`/api/verify/${azi.id}`, { nurse: 'Nurse Asha', ack: true });
  assert.equal(stopped.status, 400);
  assert.match(stopped.body.error, /Choose the times of day for Azithromycin first/);
  assert.equal(store.get().slots.filter((s) => s.prescriptionId === azi.id).length, 0, 'no call is planned for it');
  const fixed = await post(`/api/verify/${azi.id}`, { nurse: 'Nurse Asha', ack: true, edits: { slots: ['breakfast'] } });
  assert.equal(fixed.status, 200);
  const rx = store.get().prescriptions.find((r) => r.id === azi.id);
  assert.deepEqual(rx.slots, ['breakfast']);
  assert.deepEqual(rx.audit.map((a) => [a.field, a.by]), [['slots', 'Nurse Asha']], 'the choice is kept with the nurse\'s name');
  assert.ok(store.get().slots.some((s) => s.prescriptionId === azi.id));
});

test('a line with no number of days never gets one made up: the nurse enters it before it can start calls', async () => {
  await post('/api/reset');
  const p = await named('Arjun');
  const line = { no: 1, raw_text: 'Tab. Pantoprazole 40 mg 1-0-0 BF', drug_name: 'Pantoprazole', form: 'tablet', strength: '40', unit: 'mg', frequency_code: '1-0-0', meal_timing: 'before', confidence: 0.95 };
  const saved = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', images: [PHOTO], items: [line], mode: 'live', provider: 'gemini' })).body;
  const [rx] = saved.drafts;
  assert.equal(rx.daysNeeded, true);
  assert.ok(rx.unclear.includes('duration_days'));
  assert.match(rx.reasons.join(' '), /No number of days is written/);
  assert.match(rx.meaning, /days not read/);
  const view = (await get('/api/patients')).body.find((x) => x.id === p.id).prescriptions.find((x) => x.prescriptionId === rx.id);
  assert.equal(view.daysNeeded, true, 'the board is told, so it shows an empty field and not a number');
  const stopped = await post(`/api/verify/${rx.id}`, { nurse: 'Nurse Asha', ack: true });
  assert.equal(stopped.status, 400);
  assert.match(stopped.body.error, /Enter the number of days for Pantoprazole first/);
  assert.equal((await post(`/api/verify/${p.id}`, { nurse: 'Nurse Asha', ack: true })).status, 400, 'confirming every line at once is stopped the same way');
  assert.equal(store.get().slots.filter((x) => x.prescriptionId === rx.id).length, 0, 'no call is planned for it');
  assert.equal((await post(`/api/verify/${rx.id}`, { nurse: 'Nurse Asha', ack: true, edits: { days: 0 } })).status, 400);
  const fixed = await post(`/api/verify/${rx.id}`, { nurse: 'Nurse Asha', ack: true, edits: { days: 14 } });
  assert.equal(fixed.status, 200);
  const kept = store.get().prescriptions.find((x) => x.id === rx.id);
  assert.equal(kept.days, 14);
  assert.equal(kept.daysNeeded, false);
  assert.deepEqual(kept.audit.map((a) => [a.field, a.from, a.to, a.by]), [['days', null, 14, 'Nurse Asha']], 'entering the days is kept as a change from nothing');
  assert.equal(new Set(store.get().slots.filter((x) => x.prescriptionId === rx.id).map((x) => x.date)).size >= 13, true);
});

test('every line of a sheet a patient photographed at home needs the nurse\'s tick, however clearly it was read', async () => {
  await post('/api/reset');
  const p = await named('Arjun');
  const line = { no: 1, raw_text: 'Tab. Pantoprazole 40 mg 1-0-0 x 14 days', drug_name: 'Pantoprazole', form: 'tablet', strength: '40', unit: 'mg', frequency_code: '1-0-0', meal_timing: 'before', duration_days: 14, confidence: 0.99, score: 99 };
  const send = (source) => post('/api/prescriptions/scan', { patientId: p.id, all: true, source, by: source === 'nurse_scan' ? 'Nurse Asha' : p.name, images: [PHOTO], items: [line], mode: 'live', provider: 'gemini+chatgpt', readers: 2 });
  const fromHome = (await send('patient_scan')).body.drafts[0];
  assert.deepEqual(fromHome.unclear, []);
  assert.ok(fromHome.confidence >= 0.85, 'the line itself reads clearly');
  const noTick = await post(`/api/verify/${fromHome.id}`, { nurse: 'Nurse Asha' });
  assert.equal(noTick.status, 400);
  assert.match(noTick.body.error, /Tick each unclear or high-risk line as checked against the photo first/);
  assert.equal((await post(`/api/verify/${fromHome.id}`, { nurse: 'Nurse Asha', ack: true })).status, 200);
  assert.equal(store.get().prescriptions.find((x) => x.id === fromHome.id).checked.by, 'Nurse Asha');
  // The same clear line scanned by a nurse at the desk needs no tick: she has the paper in her hand.
  const atDesk = (await send('nurse_scan')).body.drafts[0];
  assert.equal((await post(`/api/verify/${atDesk.id}`, { nurse: 'Nurse Asha' })).status, 200);
});

test('skin and hair products and when-needed medicines get no calls, and reach the patient only after a nurse has checked the sheet', async () => {
  await post('/api/reset');
  const p = await named('Arjun');
  const saved = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', image: PHOTO, fixture: 'skin', live: false })).body;
  assert.equal(saved.asDirected.length, 6);
  assert.match(saved.asDirected.find((i) => i.drug_name === 'Tacrolimus Ointment').meaning, /put on the skin or hair at night, for 10 days/);
  assert.deepEqual((await get(`/api/lens/pack/${p.id}`)).body.noCalls, [], 'nothing from an unchecked sheet is shown to the patient');
  await post(`/api/verify/${saved.drafts[0].id}`, { nurse: 'Nurse Asha', ack: true });
  assert.deepEqual((await get(`/api/lens/pack/${p.id}`)).body.noCalls, []);
  await post(`/api/verify/${saved.drafts[1].id}`, { nurse: 'Nurse Asha', ack: true, edits: { slots: ['breakfast'] } });
  const pack = (await get(`/api/lens/pack/${p.id}`)).body;
  assert.deepEqual(pack.noCalls.map((x) => x.name), ['Minoxidil Solution', 'Ketoconazole Shampoo', 'Salicylic Acid Face Wash', 'Moisturiser', 'Sunscreen SPF 50', 'Tacrolimus Ointment']);
  assert.equal(pack.noCalls[1].instructions, 'Leave on for 2 minutes, then rinse');
  assert.equal(pack.noCalls[0].hospital, 'Meadow Skin and Hair Clinic');
  assert.equal(store.get().slots.filter((s) => /Minoxidil|Shampoo|Sunscreen/.test(s.medicine)).length, 0);
});

test('a sheet a patient sends with nothing to confirm line by line still reaches the nurse', async () => {
  await post('/api/reset');
  const p = await named('Meena');
  const items = [{ drug_name: 'Calamine Lotion', form: 'lotion', frequency_code: '1-0-1', duration_days: 7, confidence: 0.9, raw_text: 'Calamine lotion M/N x 7 days' },
    { drug_name: 'Paracetamol', strength: '650', unit: 'mg', form: 'tablet', frequency_code: 'SOS', is_sos_prn: true, confidence: 0.9, raw_text: 'Tab. Paracetamol 650 mg SOS for fever' }];
  const sent = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'patient_scan', image: PHOTO, items, header: { hospital: 'Hostel Clinic' } })).body;
  assert.equal(sent.drafts.length, 0);
  assert.equal(sent.flag.severityLabel, 'Soon');
  const flag = (await get(`/api/flags?status=open&patientId=${p.id}`)).body.find((f) => f.id === sent.flag.id);
  assert.equal(flag.type, 'sheet');
  assert.equal(flag.scanId, sent.scanId);
  assert.match(flag.reason, /no medicine with set times \(2 with no calls\)/);
  assert.deepEqual((await get(`/api/lens/pack/${p.id}`)).body.noCalls, []);

  const checked = await post(`/api/scans/${sent.scanId}/check`, { nurse: 'Nurse Asha' });
  assert.equal(checked.status, 200);
  assert.equal(checked.body.settled, true);
  assert.equal(checked.body.hasImage, false, 'the photo is deleted once the sheet is checked');
  assert.equal(store.get().flags.find((f) => f.id === sent.flag.id).status, 'closed');
  assert.deepEqual((await get(`/api/lens/pack/${p.id}`)).body.noCalls.map((x) => [x.name, x.when]), [['Calamine Lotion', 'As the doctor told you'], ['Paracetamol', 'Only when needed']]);
  assert.equal((await post('/api/scans/nope/check')).status, 404);

  // The same sheet saved at the desk was read by the nurse who saved it: no flag, shown at once.
  const desk = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', by: 'Nurse Asha', image: PHOTO, items, header: { hospital: 'Hostel Clinic' } })).body;
  assert.equal(desk.flag, null);
  assert.equal(store.get().scans.find((x) => x.id === desk.scanId).checked.by, 'Nurse Asha');
  // A sheet with drafts cannot be waved through as a whole.
  const mixed = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'patient_scan', image: PHOTO, fixture: 'neuro', live: false })).body;
  assert.equal((await post(`/api/scans/${mixed.scanId}/check`, { nurse: 'Nurse Asha' })).status, 400);
});

test('the same photo sent again while the nurse still has it is kept once, and a new sheet after that is a new sheet', async () => {
  await post('/api/reset');
  const p = await named('Arjun');
  const body = { patientId: p.id, all: true, source: 'patient_scan', by: p.name, images: [PHOTO, PAGE2], fixture: 'neuro', live: false };
  const first = (await post('/api/prescriptions/scan', body)).body;
  assert.equal(first.duplicate, undefined);
  assert.equal(first.drafts.length, 3);
  const again = (await post('/api/prescriptions/scan', body)).body;
  assert.equal(again.duplicate, true);
  assert.equal(again.scanId, first.scanId);
  assert.deepEqual(again.drafts.map((r) => r.id), first.drafts.map((r) => r.id), 'the person is shown the same drafts, not new ones');
  assert.equal(store.get().scans.filter((x) => x.patientId === p.id).length, 1);
  assert.equal(store.get().prescriptions.filter((r) => r.scanId === first.scanId).length, 3);
  // Another patient with the same paper is another sheet, and so is a different photo.
  const other = await named('Meena');
  assert.equal((await post('/api/prescriptions/scan', { ...body, patientId: other.id, by: other.name })).body.duplicate, undefined);
  assert.equal((await post('/api/prescriptions/scan', { ...body, images: [PAGE2] })).body.duplicate, undefined);
  // Once the nurse has dealt with every line, the same photo is a new sheet again.
  for (const rx of first.drafts) await post(`/api/prescriptions/${rx.id}/cancel`, { by: 'Nurse Asha' });
  const later = (await post('/api/prescriptions/scan', body)).body;
  assert.equal(later.duplicate, undefined);
  assert.notEqual(later.scanId, first.scanId);
});

test('one patient cannot bury the board: a fourth sheet from their phone waits until the nurse has looked', async () => {
  await post('/api/reset');
  const p = await named('Arjun');
  const shot = (n) => `${PHOTO}${Buffer.from(`page ${n}`).toString('base64').replace(/=/g, '')}`;
  const send = (n, source = 'patient_scan') => post('/api/prescriptions/scan', { patientId: p.id, all: true, source, by: source === 'nurse_scan' ? 'Nurse Asha' : p.name, images: [shot(n)], unread: source === 'patient_scan' || undefined, fixture: source === 'nurse_scan' ? 'neuro' : undefined, confirmed: true });
  for (const n of [1, 2, 3]) assert.equal((await send(n)).status, 200);
  const fourth = await send(4);
  assert.equal(fourth.status, 400);
  assert.match(fourth.body.error, /Your nurse already has 3 sheets from you to check/);
  assert.equal((await send(5, 'nurse_scan')).status, 200, 'the desk is never held up by what a patient sent');
  const flag = store.get().flags.find((f) => f.type === 'sheet' && f.status === 'open');
  await post(`/api/flags/${flag.id}/close`, { outcome: 'called_patient', nurse: 'Nurse Asha' });
  assert.equal((await send(4)).status, 200, 'once the nurse has dealt with one, the next can be sent');
});

test('nothing given is nothing to read: no sample is put in its place', async () => {
  await post('/api/reset');
  const p = await named('Arjun');
  const before = store.get().prescriptions.length;
  for (const [path, body] of [['/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan' }], ['/api/prescriptions/scan/preview', { patientId: p.id }], ['/api/prescriptions/scan/preview', { text: '   ' }]]) {
    const r = await post(path, body);
    assert.equal(r.status, 400, path);
    assert.match(r.body.error, /There is nothing to read yet/);
  }
  assert.equal(store.get().prescriptions.length, before);
});

test('a very long typed list is cut to a sheet\'s worth of lines, and each warning is said once', async () => {
  const r = await post('/api/prescriptions/scan/preview', { text: 'Tab. Aspirin 75 mg 1-0-0 x 5 days\n'.repeat(3000) });
  assert.equal(r.status, 200);
  assert.equal(r.body.items.length, 30);
  assert.equal(r.body.warnings.filter((w) => w.code === 'twice').length, 1);
});

test('a patient\'s own photo is never given a sample reading: with no reader it goes to the nurse as a photo', async () => {
  await post('/api/reset');
  const p = await named('Meena');
  const pv = (await post('/api/prescriptions/scan/preview', { patientId: p.id, image: PHOTO, source: 'patient_scan' })).body;
  assert.equal(pv.mode, 'unread');
  assert.deepEqual(pv.items, []);
  const sent = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'patient_scan', image: PHOTO })).body;
  assert.equal(sent.drafts.length, 0);
  const flag = store.get().flags.find((f) => f.id === sent.flag.id);
  assert.match(flag.reason, /The app could not read it: read it from the photo/);
  assert.equal((await get(`/api/scans/${sent.scanId}`)).body.image, PHOTO);
  assert.equal((await post(`/api/scans/${sent.scanId}/check`, { nurse: 'Nurse Asha' })).status, 400, 'a sheet nobody read cannot be marked as checked');
  // At the desk a sheet with no lines is not saved at all.
  const desk = await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', image: PHOTO, items: [{ drug_name: '' }] });
  assert.equal(desk.status === 200 ? desk.body.drafts.length : 0, 0);
});

test('what is read from a photo is kept as text and never trusted as anything else', async () => {
  await post('/api/reset');
  const p = await named('Meena');
  const items = [{ drug_name: '<img src=x onerror=alert(1)>', strength: '5', unit: 'mg', form: 'tablet', frequency_code: '1-0-1', duration_days: 5, confidence: 2, note: 'x'.repeat(5000), reasons: ['y'.repeat(900)], no: -4, unclear: ['__proto__', 'strength'] }];
  const saved = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', image: PHOTO, items, header: { hospital: '{name} <script>', doctor: 'Dr. "X"', date: 'tomorrow', validDays: -3 } })).body;
  const rx = saved.drafts[0];
  assert.ok(rx.score <= 99 && rx.score >= 0);
  assert.ok(rx.readNote.length <= 240);
  assert.ok(rx.reasons[0].length <= 120);
  assert.deepEqual(rx.unclear, ['strength']);
  assert.equal(rx.lineNo, null);
  assert.equal(rx.hospital, 'name script', 'braces and brackets never reach a call line');
  assert.equal(rx.doctor, 'Dr. X');
  assert.equal(rx.sheetDate, null);
  assert.equal(typeof rx.medicine, 'string');
});

test('a request that is too large or is not JSON gets plain words back, never a stack trace', async () => {
  const send = async (p, body) => { const res = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body }); return { status: res.status, type: res.headers.get('content-type'), text: await res.text() }; };
  const big = await send('/api/prescriptions/scan', JSON.stringify({ image: `data:image/jpeg;base64,${'A'.repeat(5000000)}` }));
  assert.equal(big.status, 413);
  assert.match(big.type, /json/);
  assert.deepEqual(JSON.parse(big.text), { error: 'That photo or file is too large to send. Use a smaller one.' });
  const bad = await send('/api/lens/strip', '{not json');
  assert.equal(bad.status, 400);
  assert.deepEqual(JSON.parse(bad.text), { error: 'The request could not be read.' });
  for (const r of [big, bad]) assert.doesNotMatch(r.text, /node_modules|at \w+ \(|Error:/);
});
