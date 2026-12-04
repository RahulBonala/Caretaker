'use strict';
// Item 11: a wrong, unsure or extra dose goes to a nurse, but "I took two" on a prescription of
// two tablets is the dose itself. Tested on the parser and on a whole call for 1 and 2 tablets.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { parse } = require('../server/intents');

// [lang, phrase, intent with 1 tablet, intent with 2 tablets]
const CASES = [
  ['en', 'I took two', 'doubleDose', 'taken'],
  ['en', 'yes I took two tablets', 'doubleDose', 'taken'],
  ['en', 'had two after breakfast', 'doubleDose', 'taken'],
  ['en', 'I took one', 'taken', 'wrongDose'],
  ['en', 'only one tablet today', 'unclear', 'wrongDose'],
  ['en', 'I took three tablets', 'doubleDose', 'doubleDose'],
  ['en', 'I took a double dose', 'doubleDose', 'doubleDose'],
  ['en', 'I took it twice', 'doubleDose', 'doubleDose'],
  ['en', 'took two by mistake', 'doubleDose', 'wrongDose'],
  ['en', 'took two, feeling dizzy', 'unwell', 'unwell'],
  ['en', 'not sure if I took two', 'doubleDose', 'unsure'],
  ['en', 'I took the wrong tablet', 'wrongDose', 'wrongDose'],
  ['en', 'yes I took it', 'taken', 'taken'],
  ['hi', 'do goli le li', 'doubleDose', 'taken'],
  ['hi', 'दो गोलियां ले ली', 'doubleDose', 'taken'],
  ['hi', 'galti se do baar le li', 'doubleDose', 'doubleDose'],
  ['te', 'రెండు మాత్రలు వేసుకున్నాను', 'doubleDose', 'taken'],
  ['te', 'rendu matralu vesukunna', 'doubleDose', 'taken'],
  ['te', 'పొరపాటున రెండు సార్లు వేసుకున్నాను', 'doubleDose', 'doubleDose'],
  ['ta', 'ரெண்டு மாத்திரை போட்டுட்டேன்', 'doubleDose', 'taken'],
  ['kn', 'ಎರಡು ಮಾತ್ರೆ ತೆಗೆದುಕೊಂಡೆ', 'doubleDose', 'taken'],
  ['ml', 'രണ്ട് ഗുളിക കഴിച്ചു', 'doubleDose', 'taken'],
  ['mr', 'दोन गोळ्या घेतल्या', 'doubleDose', 'taken'],
  ['bn', 'দুটো ট্যাবলেট খেয়েছি', 'doubleDose', 'taken'],
  ['gu', 'બે ગોળી લીધી', 'doubleDose', 'taken'],
  ['or', 'ଦୁଇଟା ଟାବଲେଟ ଖାଇଲି', 'doubleDose', 'taken'],
  ['pa', 'ਦੋ ਗੋਲੀਆਂ ਲੈ ਲਈਆਂ', 'doubleDose', 'taken'],
];

test('the same words mean a different thing on a 1-tablet and a 2-tablet prescription', async (t) => {
  for (const [lang, phrase, one, two] of CASES) {
    await t.test(`${lang} "${phrase}": 1 tablet ${one}, 2 tablets ${two}`, () => {
      assert.equal(parse(phrase, { lang, tablets: 1 }).intent, one, '1 tablet');
      assert.equal(parse(phrase, { lang, tablets: 2 }).intent, two, '2 tablets');
    });
  }
  assert.equal(parse('I took two', { lang: 'en' }).intent, 'doubleDose', 'no tablet count means one tablet');
});

// Whole calls through the HTTP API.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-tablets-'));
const { createApp } = require('../server/app');
const store = require('../server/store');
let server; let base;
test.before(async () => { store.load(); server = createApp().listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => server.close());
test.beforeEach(() => store.reset());
const req = async (method, p, body) => {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};

async function patientWith(tablets) {
  const p = (await req('POST', '/api/patients', { name: `Tab ${tablets}`, lang: 'en', consent: { calls: true, stopInfo: true, recordedBy: 'Nurse A' } })).body;
  await req('POST', '/api/prescriptions', { patientId: p.id, medicine: 'Metformin', dose: '500 mg', colour: 'white', shape: 'round', tablets, slots: ['breakfast', 'lunch', 'dinner', 'night'], days: 3 });
  assert.equal((await req('POST', `/api/verify/${p.id}`, { nurse: 'Nurse A' })).status, 200);
  return p;
}
async function callAndSay(p, words) {
  const ring = await req('POST', '/api/slots/next', { patientId: p.id });
  await req('POST', `/api/calls/${ring.body.id}/answer`);
  return (await req('POST', `/api/calls/${ring.body.id}/reply`, { text: words })).body;
}
const logsFor = async (p) => (await req('GET', `/api/slots?patientId=${p.id}`)).body.filter((s) => s.status === 'taken').length;
const flagsFor = async (p) => (await req('GET', `/api/flags?patientId=${p.id}&status=open`)).body;

test('1-tablet prescription: "I took two" raises a dose problem flag, logs nothing and gives no advice', async () => {
  const p = await patientWith(1);
  const c = await callAndSay(p, 'I took two');
  assert.equal(c.outcome, 'doseProblem');
  assert.deepEqual(c.turn.say.map((l) => l.lineId).slice(0, 1), ['nurseShortly']);
  assert.equal(await logsFor(p), 0);
  const f = await flagsFor(p);
  assert.ok(f.some((x) => x.type === 'doseProblem' && x.words === 'I took two' && x.group === 'wrongDose' && x.groupLabel === 'Wrong dose' && x.simulated));
});

test('2-tablet prescription: "I took two" is read back, and logged only after yes', async () => {
  const p = await patientWith(2);
  const c = await callAndSay(p, 'I took two');
  assert.equal(c.stage, 'confirm');
  assert.equal(c.turn.say[0].lineId, 'readbackRx');
  assert.match(c.turn.say[0].en, /Metformin, the white round/);
  assert.equal(await logsFor(p), 0, 'nothing logged before the yes');
  const yes = (await req('POST', `/api/calls/${c.id}/reply`, { text: 'yes' })).body;
  assert.equal(yes.outcome, 'taken');
  assert.equal(await logsFor(p), 1);
  assert.equal((await flagsFor(p)).filter((x) => x.type === 'doseProblem').length, 0);
});

test('2-tablet prescription: "I took one" and "took it twice" still go to a nurse', async () => {
  const p = await patientWith(2);
  const one = await callAndSay(p, 'I took one');
  assert.equal(one.outcome, 'doseProblem');
  const twice = await callAndSay(p, 'I took it twice');
  assert.equal(twice.outcome, 'doseProblem');
  assert.equal(await logsFor(p), 0);
  const kinds = (await flagsFor(p)).filter((x) => x.type === 'doseProblem').map((x) => x.intent).sort();
  assert.deepEqual(kinds, ['doubleDose', 'wrongDose']);
});
