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
