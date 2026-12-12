'use strict';
// Times are said the way people say them: "tonight at 8:30 pm", "aaj raat 8:30 baje",
// never "20:30". Every language has a part of the day and a 12-hour clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const lang = require('../server/lang');
const { seed } = require('../server/seed');
const flow = require('../server/flow');
const { toDose } = require('./helpers');

const T = require('../server/time');
const IST = (date, hhmm) => T.at(date, hhmm);
const TODAY = '2026-11-28';
const NOW = IST(TODAY, '09:10');
const TWENTY_FOUR = /\b(1[3-9]|2[0-3]):[0-5]\d\b/;

test('clock: 12-hour time with am or pm in English, whole hours said plainly', () => {
  assert.equal(lang.clock(IST(TODAY, '20:30'), 'en'), '8:30 pm');
  assert.equal(lang.clock(IST(TODAY, '09:00'), 'en'), '9 am');
  assert.equal(lang.clock(IST(TODAY, '13:30'), 'en'), '1:30 pm');
  assert.equal(lang.clock(IST(TODAY, '00:15'), 'en'), '12:15 am');
  assert.equal(lang.clock(IST(TODAY, '12:00'), 'en'), '12 pm');
});

test('clock: Indian languages lead with the part of the day', () => {
  const at = IST(TODAY, '20:30');
  assert.equal(lang.clock(at, 'hi'), 'रात 8:30');
  assert.equal(lang.clock(at, 'te'), 'రాత్రి 8:30');
  assert.equal(lang.clock(at, 'ta'), 'இரவு 8:30');
  assert.equal(lang.clock(IST(TODAY, '18:00'), 'hi'), 'शाम 6');
  assert.equal(lang.clock(IST(TODAY, '18:00'), 'te'), 'సాయంత్రం 6');
  assert.equal(lang.clock(IST(TODAY, '13:30'), 'mr'), 'दुपारी 1:30');
  assert.equal(lang.clock(IST(TODAY, '09:00'), 'kn'), 'ಬೆಳಿಗ್ಗೆ 9');
});

test('next dose: "tonight at 8:30 pm", "aaj raat 8:30 baje", in every language', () => {
  const vars = { at: IST(TODAY, '20:30'), ref: NOW };
  assert.equal(lang.line('en', 'nextDose', vars).text, 'Your next dose is tonight at 8:30 pm. I will call you then.');
  assert.match(lang.line('hi', 'nextDose', vars).text, /आज रात 8:30 बजे/);
  assert.match(lang.line('te', 'nextDose', vars).text, /ఈ రోజు రాత్రి 8:30కి/);
  assert.match(lang.line('ta', 'nextDose', vars).text, /இன்று இரவு 8:30 மணிக்கு/);
  const tomorrow = { at: IST(T.addDays(TODAY, 1), '09:00'), ref: NOW };
  assert.equal(lang.line('en', 'nextDose', tomorrow).text, 'Your next dose is tomorrow morning at 9 am. I will call you then.');
  assert.match(lang.line('hi', 'nextDose', tomorrow).text, /कल सुबह 9 बजे/);
  assert.match(lang.line('te', 'nextDose', tomorrow).text, /రేపు ఉదయం 9కి/);
  for (const code of lang.codes()) {
    for (const hhmm of ['09:00', '13:30', '18:00', '20:30', '22:00']) {
      const l = lang.line(code, 'nextDose', { at: IST(TODAY, hhmm), ref: NOW });
      assert.doesNotMatch(l.text, TWENTY_FOUR, `${code} ${hhmm}: ${l.text}`);
      assert.doesNotMatch(l.en, TWENTY_FOUR, `${code} ${hhmm} en: ${l.en}`);
      assert.doesNotMatch(l.text, /\{\w+\}/, `${code}: a placeholder was left`);
    }
  }
});

test('read-back: the time the patient took it, with the part of the day', () => {
  const vars = { slot: 'dinner', at: IST(TODAY, '20:35') };
  assert.equal(lang.line('en', 'readback', vars).text, 'You took your after-dinner tablet at 8:35 pm. Is that right? Say yes or press 1.');
  assert.match(lang.line('hi', 'readback', vars).text, /रात 8:35 बजे/);
  assert.match(lang.line('te', 'readback', vars).text, /రాత్రి 8:35కి/);
});

test('a real call says the next dose naturally and never in 24-hour time', () => {
  const db = seed(new Date('2026-11-28T03:00:00Z'));
  const pid = db.patients.find((p) => p.name.startsWith('Lakshmi')).id;
  db.patients.find((p) => p.id === pid).lang = 'en';
  const call = flow.answer(db, flow.startNext(db, pid));
  toDose(flow, db, call);
  flow.reply(db, call, { text: 'yes I took it' });
  flow.reply(db, call, { text: 'yes' });
  const all = call.transcript.filter((t) => t.who === 'bot');
  for (const t of all) assert.doesNotMatch(`${t.text} ${t.en}`, TWENTY_FOUR, t.text);
  const next = all.find((t) => t.lineId === 'nextDose');
  assert.ok(next, 'the next dose is said after a confirmed dose');
  assert.match(next.text, /(this afternoon|this evening|tonight|tomorrow (morning|afternoon|evening|night)) at \d{1,2}(:\d\d)? (am|pm)\./);
});
