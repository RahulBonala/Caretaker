'use strict';
// Things that are not swallowed (third round): a cream, a face wash, a moisturiser, a shampoo, a
// spray. They are named by what they are, said by how often and when, never by a dose, and their
// reminders are the patient's choice: one answer at the Nurse board, and a switch on the phone.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-puton-'));
for (const k of ['SARVAM_API_KEY', 'Sarvamapi', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'LLM_API_KEY', 'GEMINI_API_KEY', 'Gemini_api_key', 'OPENAI_API_KEY', 'Chatgpt_api_key']) delete process.env[k];

const { createApp } = require('../server/app');
const store = require('../server/store');
const L = require('../server/vision/lexicon');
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
const named = async (name) => (await get('/api/patients')).body.find((p) => p.name.startsWith(name));
const skinSheet = async (name = 'Arjun') => {
  await post('/api/reset');
  const p = await named(name);
  const saved = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', image: PHOTO, fixture: 'skin', live: false })).body;
  return { p, saved, putOn: saved.drafts.filter((r) => r.optional), swallowed: saved.drafts.filter((r) => !r.optional) };
};
const slotsOf = (id) => store.get().slots.filter((s) => s.prescriptionId === id);

test('what a thing is comes from its own name, whatever form a reader gave it', () => {
  const cases = [['tablet', 'Clevera Moisturising Lotion', 'lotion'], ['tablet', 'Triclear Face Wash', 'wash'], ['', 'Epiturn Body Wash', 'wash'], ['capsule', 'Sebocyt Shampoo', 'shampoo'],
    ['', 'Acnelude Body Acne Spray', 'skin spray'], ['tablet', 'Mupirocin Ointment 2%', 'ointment'], ['', 'Adapalene Gel 0.1%', 'ointment'], ['', 'Sunscreen SPF 50', 'sunscreen'],
    ['', 'Ceramide moisturiser', 'lotion'], ['', 'Hair serum', 'serum'], ['', 'Lip balm', 'ointment'], ['', 'Anti-dandruff hair oil', 'lotion'], ['', 'Candid dusting powder', 'dusting powder'],
    // Not swallowed, but medicines with their own times: used, not "a tablet taken".
    ['', 'Eye drops', 'drops'], ['', 'Nasal spray', 'spray'], ['', 'Budecort Respules', 'inhaler'], ['tablet', 'Chlorhexidine Mouth Wash', 'mouthwash'], ['', 'Betadine gargle', 'mouthwash'],
    ['', 'Nicotine patch', 'patch'], ['', 'Dulcolax suppository', 'suppository'],
    // Swallowed: a gel for the stomach, a sachet, a powder to drink, and the plain cases.
    ['', 'Mucaine Oral Gel', 'syrup'], ['', 'ORS Sachet', 'sachet'], ['', 'Protein powder', 'powder'], ['tablet', 'Azithromycin', 'tablet'], ['', 'Cap. Follijuv', 'capsule']];
  for (const [said, name, form] of cases) assert.equal(L.formOf(said, name, name), form, `${name} (reader said "${said}")`);
  const use = (forms) => forms.map(L.useOf);
  assert.deepEqual(use(['ointment', 'lotion', 'wash', 'shampoo', 'sunscreen', 'serum', 'skin spray', 'dusting powder']), Array(8).fill('applied'), 'put on the skin or hair: reminders are the patient\'s choice');
  assert.deepEqual(use(['drops', 'spray', 'inhaler', 'mouthwash', 'patch', 'suppository']), Array(6).fill('used'), 'used at set times, with calls like any medicine');
  assert.deepEqual(use(['tablet', 'capsule', 'syrup', 'sachet', 'powder', 'injection']), Array(6).fill('taken'));
});

test('a line read as a tablet is still a face wash when its name says so: how often, not a dose', () => {
  const item = S.normalizeVisionItem({ drug_name: 'Triclear Face Wash', form: 'tablet', frequency_code: '1-0-1', duration_days: 30, confidence: 0.9, raw_text: 'Triclear face wash M/N x 30 days' }, { strict: true });
  assert.equal(item.form, 'wash');
  assert.equal(S.kindOfLine(item), 'applied');
  const v = S.reviewOf(item);
  assert.deepEqual([v.use, v.often], ['applied', 'Twice a day']);
  assert.match(S.meaningOf(item), /^Triclear Face Wash: twice a day, in the morning and at night, for 30 days\. Reminders only if the patient wants them\.$/);
  assert.doesNotMatch(S.meaningOf(item), /tablet|after breakfast/);
});

test('things put on become drafts of their own kind, with how often and no dose question', async () => {
  const { putOn, swallowed } = await skinSheet();
  assert.deepEqual(swallowed.map((r) => r.medicine), ['Follijuv', 'Azithromycin']);
  assert.deepEqual(putOn.map((r) => [r.medicine, r.use, r.often, r.slots.join('+')]), [['Minoxidil Solution', 'applied', 'Once a day', 'night'], ['Salicylic Acid Face Wash', 'applied', 'Twice a day', 'breakfast+night'],
    ['Moisturiser', 'applied', 'Twice a day', 'breakfast+night'], ['Sunscreen SPF 50', 'applied', 'Once a day', 'breakfast'], ['Tacrolimus Ointment', 'applied', 'Once a day', 'night']]);
  assert.ok(putOn.every((r) => r.status === 'draft_unverified'), 'a nurse still checks each one');
  const view = (await named('Arjun')).prescriptions.find((r) => r.medicine === 'Moisturiser');
  assert.deepEqual([view.use, view.often, view.optional, view.reminders], ['applied', 'Twice a day', true, false], 'the Nurse board is told how it is used');
});

test('one OK at the Nurse board confirms the sheet and starts reminders for what is put on', async () => {
  const { p, saved, putOn } = await skinSheet();
  const ready = saved.drafts.filter((r) => r.slots.length);
  const done = await post('/api/verify-many', { ids: ready.map((r) => r.id), nurse: 'Nurse Asha', ack: true });
  assert.equal(done.status, 200);
  assert.equal(done.body.confirmed, 6);
  for (const r of putOn) assert.ok(slotsOf(r.id).length > 0, `${r.medicine} has its reminder times`);
  const pack = (await get(`/api/lens/pack/${p.id}`)).body;
  assert.deepEqual(pack.regimen.filter((r) => r.optional).map((r) => [r.medicine, r.reminders]), putOn.map((r) => [r.medicine, true]));
});

test('"no reminders" lists them for the patient with no calls, and the tablets still get theirs', async () => {
  const { p, saved, putOn, swallowed } = await skinSheet();
  const ready = saved.drafts.filter((r) => r.slots.length);
  assert.equal((await post('/api/verify-many', { ids: ready.map((r) => r.id), nurse: 'Nurse Asha', ack: true, remind: false })).status, 200);
  const d = store.get();
  for (const r of putOn) {
    const rx = d.prescriptions.find((x) => x.id === r.id);
    assert.deepEqual([rx.status, rx.verified, rx.remind, slotsOf(r.id).length], ['listed', true, false, 0], r.medicine);
  }
  assert.ok(slotsOf(swallowed[0].id).length > 0, 'Follijuv is taken at set times: it has its calls whatever was answered');
  const pack = (await get(`/api/lens/pack/${p.id}`)).body;
  assert.deepEqual(pack.regimen.filter((r) => r.optional).map((r) => r.reminders), [false, false, false, false, false], 'they are on the patient\'s list, with reminders off');
  assert.equal(pack.next && /Minoxidil|Wash|Moisturiser|Sunscreen|Tacrolimus/.test(pack.next.medicine), false, 'no call is waiting for any of them');
});

test('a whole sheet is confirmed or none of it: one line that needs its times stops the lot', async () => {
  const { saved } = await skinSheet();
  const all = await post('/api/verify-many', { ids: saved.drafts.map((r) => r.id), nurse: 'Nurse Asha', ack: true });
  assert.equal(all.status, 400);
  assert.match(all.body.error, /Choose the times of day for Azithromycin first/);
  assert.ok(store.get().prescriptions.filter((r) => saved.drafts.some((x) => x.id === r.id)).every((r) => r.status === 'draft_unverified'), 'nothing was confirmed');
  const azi = saved.drafts.find((r) => r.medicine === 'Azithromycin');
  const fixed = await post('/api/verify-many', { ids: saved.drafts.map((r) => r.id), nurse: 'Nurse Asha', ack: true, edits: { [azi.id]: { slots: ['lunch'] } } });
  assert.deepEqual([fixed.status, fixed.body.confirmed], [200, 7], 'with the nurse\'s choice for that line, all seven go through in one save');
  assert.equal((await post('/api/verify-many', { ids: [], nurse: 'Nurse Asha' })).status, 400);
});

test('the patient switches reminders for one product on and off, and only for something put on', async () => {
  const { p, saved, putOn, swallowed } = await skinSheet();
  await post('/api/verify-many', { ids: saved.drafts.filter((r) => r.slots.length).map((r) => r.id), nurse: 'Nurse Asha', ack: true, remind: false });
  const mino = putOn[0];
  const on = await post(`/api/prescriptions/${mino.id}/reminders`, { on: true, by: 'Arjun' });
  assert.deepEqual([on.status, on.body.status], [200, 'active']);
  assert.equal(slotsOf(mino.id).filter((s) => s.status === 'pending').length, 30, 'thirty nights of reminders');
  const off = await post(`/api/prescriptions/${mino.id}/reminders`, { on: false, by: 'Arjun' });
  assert.equal(off.body.status, 'listed');
  assert.ok(slotsOf(mino.id).every((s) => s.status === 'cancelled' && s.offByChoice), 'the times still to come are switched off, by choice');
  const rx = store.get().prescriptions.find((r) => r.id === mino.id);
  assert.deepEqual(rx.audit.filter((a) => a.field === 'reminders').map((a) => [a.by, a.to]), [['Arjun', true], ['Arjun', false]], 'who switched it is kept');
  await post(`/api/prescriptions/${mino.id}/reminders`, { on: true, by: 'Arjun' });
  assert.ok(slotsOf(mino.id).some((s) => s.status === 'pending'), 'switched on again, the same times come back');
  assert.equal((await get(`/api/lens/pack/${p.id}`)).body.regimen.find((r) => r.id === mino.id).reminders, true);
  // Never for a tablet, a draft, or a thing that does not exist.
  assert.equal((await post(`/api/prescriptions/${swallowed[0].id}/reminders`, { on: false })).status, 400);
  assert.equal((await post('/api/prescriptions/nope/reminders', { on: true })).status, 400);
  const fresh = await skinSheet();
  assert.equal((await post(`/api/prescriptions/${fresh.putOn[0].id}/reminders`, { on: true })).status, 400, 'not before a nurse has checked it');
});

test('a product listed with no reminders still needs the nurse\'s tick when its line was hard to read', async () => {
  const { saved, putOn } = await skinSheet();
  const unsure = putOn.find((r) => Number(r.confidence) < 0.85);
  assert.ok(unsure, 'the sample has a put-on line read with doubt');
  const noTick = await post(`/api/verify/${unsure.id}`, { nurse: 'Nurse Asha', remind: false });
  assert.equal(noTick.status, 400);
  assert.match(noTick.body.error, /Tick each unclear or high-risk line/);
  assert.equal(store.get().prescriptions.find((r) => r.id === unsure.id).status, 'draft_unverified');
  const ticked = await post(`/api/verify/${unsure.id}`, { nurse: 'Nurse Asha', remind: false, ack: true });
  assert.equal(ticked.status, 200);
  const rx = store.get().prescriptions.find((r) => r.id === unsure.id);
  assert.deepEqual([rx.status, rx.checked.by, slotsOf(rx.id).length], ['listed', 'Nurse Asha', 0], 'listed, with who checked it, and no calls');
  assert.equal(saved.drafts.length, 7);
});
