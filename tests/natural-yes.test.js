'use strict';
// Live calls, 12 Dec: people say yes in many ways, mixed with English. Each must be understood,
// and none of the "go ahead" kind may ever log a dose.
const test = require('node:test');
const assert = require('node:assert/strict');
const { seed } = require('../server/seed');
const flow = require('../server/flow');
const { parse } = require('../server/intents');

const YES = [
  ['te', 'ha'], ['te', 'haa'], ['te', 'ఆ'], ['te', 'హా'], ['te', 'ha unnanu'], ['te', 'haa time undi'],
  ['te', 'haa it is a good time'], ['te', 'yeah'], ['te', 'ఆ చెప్పండి'],
  ['hi', 'haan ji bolo'], ['hi', 'hanji'], ['en', 'yeah it is a good time'], ['en', 'ya'],
  ['ta', 'aamanga'], ['kn', 'howdu'], ['kn', 'ಹೂ'], ['mr', 'ho na'], ['mr', 'haa'], ['ml', 'ha'], ['bn', 'ha'],
];
for (const [lang, text] of YES) {
  test(`yes in ${lang}: "${text}"`, () => assert.equal(parse(text, { lang }).intent, 'yes'));
}

const GO_AHEAD = [['te', 'nene'], ['te', 'cheppandi'], ['te', 'ఉన్నాను'], ['hi', 'boliye'], ['ta', 'sollunga'], ['kn', 'heli'], ['en', 'go ahead']];
for (const [lang, text] of GO_AHEAD) {
  test(`go ahead in ${lang}: "${text}"`, () => assert.equal(parse(text, { lang }).intent, 'goAhead'));
}

const STILL_NOT_YES = [
  ['te', 'ఆగండి', 'unclear'], ['te', 'ha ledu', 'no'], ['te', 'aa nenu kaadu', 'no'], ['te', 'haa vesukoledu', 'notTaken'],
  ['en', 'not a good time', 'later'], ['hi', 'chakkar aa raha hai', 'unwell'], ['kn', 'ಹೂ ಇಲ್ಲ', 'no'],
];
for (const [lang, text, want] of STILL_NOT_YES) {
  test(`not a yes in ${lang}: "${text}" is ${want}`, () => assert.equal(parse(text, { lang }).intent, want));
}

const fresh = () => seed(new Date('2026-11-28T03:00:00Z'));
const pid = (db, name) => db.patients.find((p) => p.name.startsWith(name)).id;
const ring = (db, name) => flow.answer(db, flow.startNext(db, pid(db, name)));

test('go ahead answers who is speaking and a good time, then the dose question is asked', () => {
  const db = fresh();
  const call = ring(db, 'Lakshmi');
  call.lang = 'te';
  flow.reply(db, call, { text: 'nene' });
  assert.equal(call.stage, 'consent');
  flow.reply(db, call, { text: 'haa cheppandi' });
  assert.equal(call.stage, 'ask');
  assert.equal(db.doseLogs.filter((l) => l.callId === call.id).length, 0);
});

test('go ahead at the tablet read-back never logs a dose', () => {
  const db = fresh();
  const call = ring(db, 'Lakshmi');
  call.lang = 'te';
  flow.reply(db, call, { text: 'avunu' });
  flow.reply(db, call, { text: 'avunu' });
  flow.reply(db, call, { text: 'vesukunnanu' });
  assert.equal(call.stage, 'confirm');
  const before = db.doseLogs.length;
  flow.reply(db, call, { text: 'cheppandi' });
  assert.equal(db.doseLogs.length, before);
  assert.notEqual(call.outcome, 'taken');
});

// Fresh-eyes check, 12 Dec: a taken reply that names the tablet in the patient's own words
// ("goli kha li", "maatre tagonde") was understood as taken but then treated as unclear, because
// only English tablet words counted as filler. Naming the medicine is still a clear taken reply.
const { clearYes } = require('../server/intents');
const NAMED = [
  ['hi', 'dawai le li'], ['hi', 'goli kha li'], ['hi', 'dava le li'], ['hi', 'goliyan le li'], ['hi', 'haan dawai le li'],
  ['mr', 'goli ghetli'], ['mr', 'aushadh ghetla'], ['ta', 'maathirai pottuten'], ['kn', 'maatre tagonde'], ['kn', 'gulige tagonde'],
  ['te', 'mandu vesukunnanu'], ['te', 'mandulu vesukunnanu'], ['ml', 'gulika kazhichu'], ['ml', 'marunnu kazhichu'],
  ['bn', 'oshudh kheyechi'], ['gu', 'dava lidhi'], ['en', 'I took the pill'], ['en', 'took my pills'],
];
for (const [lang, text] of NAMED) {
  test(`naming the medicine is still a clear taken reply in ${lang}: "${text}"`, () => {
    const r = parse(text, { lang });
    assert.equal(r.intent, 'taken');
    assert.equal(clearYes(r, lang, { via: 'typed' }), true);
  });
}

const NAMED_NOT = [['hi', 'goli nahi li', 'notTaken'], ['hi', 'dawai nahi li', 'notTaken'], ['te', 'mandu vesukoledu', 'notTaken'], ['hi', 'goli kha li par chakkar aa raha hai', 'unwell']];
for (const [lang, text, want] of NAMED_NOT) {
  test(`naming the medicine never makes a no a yes in ${lang}: "${text}" is ${want}`, () => assert.equal(parse(text, { lang }).intent, want));
}

test('"goli kha li" moves to the read-back, and only the yes there logs the dose', () => {
  const db = fresh();
  const call = ring(db, 'Lakshmi');
  call.lang = 'hi';
  flow.reply(db, call, { text: 'haan' });
  flow.reply(db, call, { text: 'haan' });
  assert.equal(call.stage, 'ask');
  const before = db.doseLogs.length;
  flow.reply(db, call, { text: 'goli kha li' });
  assert.equal(call.stage, 'confirm', 'read back, not asked again');
  assert.equal(db.doseLogs.length, before, 'nothing logged before the yes');
  flow.reply(db, call, { text: 'haan' });
  assert.equal(db.doseLogs.length, before + 1);
});
