'use strict';
// The weekly tablet count. Nobody sees a dose taken, so about once a week, after a dose is
// confirmed, the patient is asked how many tablets are left. The answer is checked against the
// doses logged:
//   fits            -> "That matches our record."
//   more left       -> "By our count, N doses may have been missed. Do you remember when?" -> nurse
//   fewer left      -> nurse (extra doses, lost or shared tablets: the nurse asks, not Care Taker)
//   no number, "I don't know" -> left there, no flag.
// A dose already logged is never changed by the count, by a hang-up, or by a key press.
const test = require('node:test');
const assert = require('node:assert/strict');
const { seed } = require('../server/seed');
const flow = require('../server/flow');
const M = require('../server/model');
const lang = require('../server/lang');
const { readCount } = require('../server/intents');

// Arjun: Isotretinoin, one tablet at night, 60 days, day 15. Days 1 to 14 logged as taken except
// day 9. After tonight's dose: 14 taken, 1 not, of 60 given: 45 or 46 should be left.
function arjun(code = 'hi') {
  const db = seed(new Date('2026-11-28T03:00:00Z'));
  const p = db.patients.find((x) => x.name === 'Arjun');
  p.lang = code;
  const call = flow.answer(db, flow.startNext(db, p.id));
  return { db, p, call, rx: db.prescriptions.find((r) => r.patientId === p.id) };
}
function toCount({ db, call }) {
  // Answered in the call's own language, so the call stays in it.
  const L = lang.get(call.lang || M.patient(db, call.patientId).lang);
  const yes = L.keywords.yes[0];
  flow.reply(db, call, { text: yes });
  flow.reply(db, call, { text: yes });
  flow.reply(db, call, { text: L.keywords.taken[0] });
  assert.equal(call.stage, 'confirm');
  flow.reply(db, call, { text: yes });
  return call;
}
const nurseFlags = (db, p) => db.flags.filter((f) => f.patientId === p.id && f.intent === 'tabletCount');

test('after the dose is logged, the count is asked in the call language', () => {
  const ctx = arjun('hi');
  const logs = ctx.db.doseLogs.length;
  toCount(ctx);
  assert.equal(ctx.call.stage, 'tabletCount');
  assert.equal(ctx.db.doseLogs.length, logs + 1, 'the dose is logged before the count');
  const ask = ctx.call.turn.say.at(-1);
  assert.equal(ask.lineId, 'askTabletsLeft');
  assert.match(ask.text, /Isotretinoin/);
  assert.match(ask.text, /बची/);
});

for (const said of ['46', '46 बची हैं', 'पैंतालीस', '45 left']) {
  test(`"${said}" fits the doses logged`, () => {
    const ctx = arjun('hi');
    toCount(ctx);
    flow.reply(ctx.db, ctx.call, { text: said });
    assert.equal(ctx.call.outcome, 'taken');
    assert.ok(ctx.call.turn.say.some((l) => l.lineId === 'countMatches'));
    assert.equal(nurseFlags(ctx.db, ctx.p).length, 0);
    assert.equal(ctx.rx.counts.at(-1).left, Number.isNaN(Number(said.split(' ')[0])) ? 45 : Number(said.split(' ')[0]));
  });
}

test('more tablets left than logged: asked when, the nurse is told, no log changes', () => {
  const ctx = arjun('hi');
  toCount(ctx);
  const logs = ctx.db.doseLogs.length;
  const taken = ctx.db.slots.filter((s) => s.status === 'taken').length;
  flow.reply(ctx.db, ctx.call, { text: '48 बची हैं' });
  assert.equal(ctx.call.stage, 'countWhen');
  const line = ctx.call.turn.say.at(-1);
  assert.equal(line.lineId, 'countMissed');
  assert.match(line.en, /2 doses may have been missed/);
  assert.doesNotMatch(line.en, /you missed/i);
  flow.reply(ctx.db, ctx.call, { text: 'परसों रात भूल गया था' });
  assert.equal(ctx.call.outcome, 'taken');
  const [f] = nurseFlags(ctx.db, ctx.p);
  assert.ok(f, 'a nurse flag');
  assert.equal(f.type, 'tabletCount', 'its own flag type, "Tablet count"');
  assert.match(f.reason, /48 Isotretinoin left, expected 45 to 46/);
  assert.match(f.reason, /About 2 doses logged as taken may have been missed/);
  assert.equal(f.count.when, 'परसों रात भूल गया था', 'their answer to "when", as said');
  assert.deepEqual([f.count.left, f.count.least, f.count.most, f.count.given, f.count.doses, f.count.kind], [48, 45, 46, 60, 2, 'more']);
  assert.equal(f.say, 'As per our calculation, 2 doses may have been missed. Can you tell me when?', 'words for the nurse to use');
  assert.equal(ctx.db.doseLogs.length, logs, 'no log removed');
  assert.equal(ctx.db.slots.filter((s) => s.status === 'taken').length, taken, 'no slot changed');
});

test('one more than logged says one dose, singular; the nurse is given "one dose may have been missed"', () => {
  const ctx = arjun('en');
  toCount(ctx);
  flow.reply(ctx.db, ctx.call, { text: 'forty seven tablets left' });
  assert.match(ctx.call.turn.say.at(-1).en, /By our count, 1 dose may have been missed/);
  flow.reply(ctx.db, ctx.call, { text: 'I think Tuesday night' });
  assert.equal(nurseFlags(ctx.db, ctx.p)[0].say, 'As per our calculation, one dose may have been missed. Can you tell me when?');
});

test('fewer tablets than possible: the nurse is told, and the patient is not questioned', () => {
  const ctx = arjun('hi');
  toCount(ctx);
  flow.reply(ctx.db, ctx.call, { text: 'चालीस' });
  assert.equal(ctx.call.outcome, 'taken');
  assert.ok(ctx.call.turn.say.some((l) => l.lineId === 'tellingTeam'));
  const [f] = nurseFlags(ctx.db, ctx.p);
  assert.match(f.reason, /40 Isotretinoin left, expected 45 to 46.*Fewer than expected/);
  assert.equal(f.count.kind, 'fewer');
  assert.match(f.say, /fewer tablets than expected/);
});

test('"I don\'t know" or no number: left there, with no flag', () => {
  const a = arjun('hi');
  toCount(a);
  flow.reply(a.db, a.call, { text: 'pata nahi' });
  assert.equal(a.call.outcome, 'taken');
  assert.ok(a.call.turn.say.some((l) => l.lineId === 'countOkay'));
  const b = arjun('hi');
  toCount(b);
  flow.reply(b.db, b.call, { text: 'hmm' });
  assert.equal(b.call.stage, 'tabletCount', 'asked once more');
  flow.reply(b.db, b.call, { silence: true });
  assert.equal(b.call.outcome, 'taken');
  assert.equal(nurseFlags(a.db, a.p).length + nurseFlags(b.db, b.p).length, 0);
});

test('a count above what was given is asked again, then checked by the nurse', () => {
  const ctx = arjun('en');
  toCount(ctx);
  flow.reply(ctx.db, ctx.call, { text: '500' });
  assert.equal(ctx.call.stage, 'tabletCount');
  flow.reply(ctx.db, ctx.call, { text: '500' });
  assert.equal(ctx.call.outcome, 'taken');
  assert.match(nurseFlags(ctx.db, ctx.p)[0].reason, /more than the 60 given/);
});

test('the count in Telugu, Tamil and English words', () => {
  for (const [code, said] of [['te', 'నలభై ఆరు ఉన్నాయి'], ['ta', 'நாற்பத்தி ஆறு இருக்கு'], ['en', 'forty six']]) {
    const ctx = arjun(code);
    toCount(ctx);
    assert.equal(ctx.call.stage, 'tabletCount', code);
    flow.reply(ctx.db, ctx.call, { text: said });
    assert.ok(ctx.call.turn.say.some((l) => l.lineId === 'countMatches'), `${code}: ${said}`);
  }
});

test('a hang-up at the count keeps the dose logged; at "when" the nurse still hears', () => {
  const a = arjun('hi');
  toCount(a);
  flow.hangUp(a.db, a.call);
  assert.equal(a.call.outcome, 'taken');
  assert.equal(M.slot(a.db, a.call.slotId).status, 'taken');
  assert.ok(!a.db.flags.some((f) => f.slotId === a.call.slotId && f.type === 'missed'));
  const b = arjun('hi');
  toCount(b);
  flow.reply(b.db, b.call, { text: '48' });
  flow.phoneEnded(b.db, b.call, 'completed');
  assert.equal(b.call.outcome, 'taken');
  assert.equal(M.slot(b.db, b.call.slotId).status, 'taken');
  assert.match(nurseFlags(b.db, b.p)[0].reason, /ended before they said when/);
});

test('key 3 at the count reaches a nurse, and the dose stays logged', () => {
  const ctx = arjun('hi');
  toCount(ctx);
  flow.key(ctx.db, ctx.call, '3');
  assert.equal(ctx.call.outcome, 'taken');
  assert.equal(ctx.call.endedAs, 'urgent');
  assert.equal(M.slot(ctx.db, ctx.call.slotId).status, 'taken');
  assert.ok(ctx.db.flags.some((f) => f.slotId === ctx.call.slotId && f.type === 'urgent'));
});

test('not asked before day 8, within a week of the last count, or on a keypad call', () => {
  // Lakshmi is on day 3.
  const db = seed(new Date('2026-11-28T03:00:00Z'));
  const lakshmi = db.patients.find((x) => x.name.startsWith('Lakshmi'));
  const c1 = flow.answer(db, flow.startNext(db, lakshmi.id));
  flow.reply(db, c1, { text: 'అవును' });
  flow.reply(db, c1, { text: 'అవును' });
  flow.reply(db, c1, { text: 'వేసుకున్నాను' });
  flow.reply(db, c1, { text: 'అవును' });
  assert.equal(c1.outcome, 'taken');
  assert.ok(!c1.turn.say.some((l) => l.lineId === 'askTabletsLeft'));
  // Arjun was counted today.
  const ctx = arjun('hi');
  ctx.rx.counts = [{ at: ctx.db.clock, left: 46 }];
  toCount(ctx);
  assert.equal(ctx.call.outcome, 'taken');
  // Arjun on the keypad.
  const k = arjun('hi');
  flow.key(k.db, k.call, '1');
  flow.key(k.db, k.call, '1');
  flow.key(k.db, k.call, '1');
  flow.key(k.db, k.call, '1');
  assert.equal(k.call.outcome, 'taken');
});

test('the nurse can ask for a count on the next call, even early', () => {
  const db = seed(new Date('2026-11-28T03:00:00Z'));
  const meena = db.patients.find((x) => x.name.startsWith('Meena'));
  meena.lang = 'en';
  db.prescriptions.find((r) => r.patientId === meena.id).countAsk = 'next';
  const call = flow.answer(db, flow.startNext(db, meena.id));
  toCount({ db, call });
  assert.equal(call.stage, 'tabletCount');
});

const COUNTS = [
  ['en', 'five left', 5], ['en', 'I have 12 tablets', 12], ['en', 'none, all gone', 0], ['hi', 'पाँच', 5], ['hi', 'फाइव टैबलेट्स', 5],
  ['hi', '७ दिन में ५ बची', 5], ['hi', 'khatam ho gayi', 0], ['mr', 'पाच गोळ्या', 5], ['te', 'ఐదు మాత్రలు', 5], ['te', 'ఐదే ఉన్నాయి', 5],
  ['te', 'పదిహేను', 15], ['te', 'ఫైవ్ టాబ్లెట్స్', 5], ['ta', 'பத்து இருக்கு', 10], ['kn', 'ಹತ್ತು ಮಾತ್ರೆ', 10], ['ml', 'അഞ്ച് ഗുളിക', 5],
  ['te', 'ఐదున్నాయి', 5], ['te', 'ఆరోగ్యం బాగుంది', null], ['ta', 'பத்தே இருக்கு', 10], ['bn', 'পাঁচটা আছে', 5], ['gu', 'પાંચ ગોળી', 5], ['pa', 'ਪੰਜ ਗੋਲੀਆਂ', 5], ['or', 'ପାଞ୍ଚଟି', 5], ['hi', 'pata nahi', null],
];
for (const [code, text, n] of COUNTS) {
  test(`${code}: "${text}" is ${n === null ? 'no count' : n}`, () => assert.equal(readCount(text, code), n));
}
