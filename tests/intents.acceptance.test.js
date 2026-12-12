'use strict';
// The phrases from the original brief. These must always pass.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../server/intents');

const CASES = [
  ['వేసుకున్నాను', 'te', 'taken'],
  ['le li', 'hi', 'taken'],
  ['nahi li hai', 'hi', 'notTaken'],
  ['వేసుకోలేదు', 'te', 'notTaken'],
  ['haan le li, lekin chakkar aa raha hai', 'hi', 'unwell'],
  ['tabiyat theek nahi', 'hi', 'unwell'],
  ['20 minutes tarvata call cheyandi', 'te', 'later', 20],
  ['aadha ghanta', 'hi', 'later', 30],
  ['I feel fine, I have stopped', 'en', 'stopped'],
];

for (const [text, lang, intent, minutes] of CASES) {
  test(`acceptance: "${text}" (${lang}) is ${intent}${minutes ? ' ' + minutes : ''}`, () => {
    const r = parse(text, { lang });
    assert.equal(r.intent, intent);
    if (minutes) assert.equal(r.minutes, minutes);
  });
}

test('low confidence is unclear even when a keyword matches', () => {
  assert.equal(parse('వేసుకున్నాను', { lang: 'te', confidence: 0.4 }).intent, 'unclear');
  assert.equal(parse('వేసుకున్నాను', { lang: 'te', confidence: 0.9 }).intent, 'taken');
});

test('silence and noise are unclear, never taken', () => {
  for (const t of ['', '   ', 'hmm', 'aaa', 'ok ok ok?'.replace(/ok/g, 'uh'), 'radio song playing']) {
    assert.notEqual(parse(t, { lang: 'hi' }).intent, 'taken');
  }
  assert.equal(parse('', { lang: 'te' }).intent, 'unclear');
});

test('later minutes default to 30 and are clamped to 1..90', () => {
  assert.equal(parse('baad mein', { lang: 'hi' }).minutes, 30);
  assert.equal(parse('call me in 5 minutes', { lang: 'en' }).minutes, 5);
  assert.equal(parse('call me in 3 hours', { lang: 'en' }).minutes, 90);
});

// Live test, 12 Dec: "can you schedule this call to 5 minutes?" was rescheduled to 10 minutes.
// A call-back as soon as a minute away is what the patient asked for.
test('a short call-back is kept as asked, down to one minute', () => {
  const cases = [
    ['can you schedule this call to 5 minutes?', 'en', 5], ['call me in 1 minute', 'en', 1], ['call me in a minute', 'en', 1],
    ['call me after one minute', 'en', 1], ['call me in two minutes', 'en', 2], ['call me in five minutes', 'en', 5],
    ['ek minute baad call karo', 'hi', 1], ['2 minute baad call karna', 'hi', 2], ['paanch minute baad call karo', 'hi', 5],
    ['oka nimisham tarvata call cheyandi', 'te', 1], ['rendu nimishala tarvata', 'te', 2], ['1 minute tarvata call cheyandi', 'te', 1],
  ];
  for (const [text, lang, minutes] of cases) {
    const r = parse(text, { lang });
    assert.equal(r.intent, 'later', text);
    assert.equal(r.minutes, minutes, text);
  }
  // A number of tablets is not a time.
  assert.equal(parse('ek goli le li', { lang: 'hi' }).intent, 'taken');
  assert.equal(parse('I took one tablet', { lang: 'en' }).intent, 'taken');
});

test('stop calls comes right after unwell', () => {
  assert.equal(parse('calls band karo', { lang: 'hi' }).intent, 'optOut');
  assert.equal(parse('కాల్స్ ఆపండి', { lang: 'te' }).intent, 'optOut');
  assert.equal(parse('stop calls, I feel dizzy', { lang: 'en' }).intent, 'unwell');
});
