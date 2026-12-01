'use strict';
require('./helpers').intentSuite('pa', [
  ["ਚੱਕਰ ਆ ਰਹੇ ਨੇ", "unwell"],
  ["lai layi par tabiyat theek nahi", "unwell"],
  ["ਗਲਤੀ ਨਾਲ ਦੋ ਵਾਰ ਲੈ ਲਈ", "doubleDose"],
  ["by mistake do vaar lai layi", "doubleDose"],
  ["dubara lai layi", "doubleDose"],
  ["ਗਲਤ ਗੋਲੀ ਲੈ ਲਈ", "wrongDose"],
  ["galti naal kise hor di goli lai layi", "wrongDose"],
  ["wrong tablet lai layi", "wrongDose"],
  ["ਯਾਦ ਨਹੀਂ ਕਿ ਲਈ ਜਾਂ ਨਹੀਂ", "unsure"],
  ["pata nahi", "unsure"],
  ["not sure, lai layi hogi", "unsure"],
  ["ਫ਼ੋਨ ਨਾ ਕਰੋ", "optOut"],
  ["phone band karo", "optOut"],
  ["ਡਾਕਟਰ ਨਾਲ ਗੱਲ ਕਰਨੀ ਹੈ", "wantPerson"],
  ["nurse naal gall karni", "wantPerson"],
  ["ਬੀਬੀ ਜੀ ਘਰ ਨਹੀਂ", "someoneElse"],
  ["oh bahar gaye", "someoneElse"],
  ["ਮੈਂ ਗੋਲੀ ਬੰਦ ਕਰ ਦਿੱਤੀ", "stopped"],
  ["I feel fine, chhad ditti", "stopped"],
  ["ਹਾਲੇ ਨਹੀਂ ਖਾਧਾ", "notEaten"],
  ["khana nahi khadha", "notEaten", 30],
  ["ਅੱਧਾ ਘੰਟਾ ਬਾਅਦ", "later", 30],
  ["veeh mint baad", "later", 20],
  ["ਹਾਲੇ ਗੋਲੀ ਨਹੀਂ ਲਈ", "notTaken"],
  ["bhul gaya", "notTaken"],
  ["ਲੈ ਲਈ", "taken"],
  ["haanji, tablet lai layi", "taken"],
  ["ਨਹੀਂ", "no"],
  ["ਨਾ", "no"],
  ["ਹਾਂ", "yes"],
  ["haanji", "yes"],
  // A dose problem that also says the "taken" verb must never be logged as taken.
  ["ਫੇਰ ਲੈ ਲਈ", "doubleDose"],
]);

const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../server/intents');
test('pa: a dose problem said with the taken verb is never taken', () => {
  assert.notEqual(parse('ਗਲਤੀ ਨਾਲ ਦੋ ਵਾਰ ਗੋਲੀ ਲੈ ਲਈ', { lang: 'pa' }).intent, 'taken');
});
