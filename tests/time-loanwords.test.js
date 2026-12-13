'use strict';
// A time said with the English word for minutes or hours, as the Indian-language recognisers
// write it in their own script ("आफ्टर 2 मिनिट्स", "2 మినిట్స్"), or with the language's own
// word and a small digit ("2 মিনিট"). Seen on a real Hindi call: "आफ्टर 2 मिनिट्स" was unclear
// twice, and the call fell back to the 30 minute example. The time said must be the time used.
const test = require('node:test');
const assert = require('node:assert/strict');
const { seed } = require('../server/seed');
const flow = require('../server/flow');
const M = require('../server/model');
const lang = require('../server/lang');
const { parse } = require('../server/intents');

const TWO = [
  ['hi', 'आफ्टर 2 मिनिट्स!', 2], ['hi', '2 मिनिट्स।', 2], ['hi', 'टू मिनिट्स', 2], ['hi', '1 ऑवर बाद', 60],
  ['hi', 'आफ्टर वन आवर', 60], ['hi', 'फाइव मिनिट बाद', 5],
  ['mr', '2 मिनिटांनी', 2], ['mr', '2 तासाने', 90], ['mr', 'टू मिनिट्स', 2],
  ['te', '2 మినిట్స్', 2], ['te', 'టూ మినిట్స్ తర్వాత', 2], ['te', '1 అవర్', 60], ['te', '2 నిమిషాల తర్వాత', 2],
  ['ta', '2 மினிட்ஸ்', 2], ['ta', '2 நிமிடம்', 2],
  ['kn', '2 ಮಿನಿಟ್ಸ್', 2], ['kn', '2 ನಿಮಿಷ', 2], ['kn', '1 ಗಂಟೆ', 60],
  ['bn', '2 মিনিট', 2], ['bn', '1 ঘণ্টা', 60],
  ['gu', '2 મિનિટ', 2], ['gu', '1 કલાક', 60],
  ['pa', '2 ਮਿੰਟ', 2], ['pa', '1 ਘੰਟੇ', 60],
  ['ml', '2 മിനിറ്റ്', 2], ['ml', '1 മണിക്കൂർ', 60],
  ['or', '2 ମିନିଟ', 2], ['or', '1 ଘଣ୍ଟା', 60],
];

for (const [code, text, minutes] of TWO) {
  test(`${code}: "${text}" is later, in ${minutes} minutes`, () => {
    const r = parse(text, { lang: code });
    assert.equal(r.intent, 'later', `${text}: ${r.intent}`);
    assert.equal(r.minutesHeard, true, text);
    assert.equal(r.minutes, minutes, text);
  });
}

test('an English number word in Devanagari counts only right before a unit', () => {
  for (const text of ['मैं मीटिंग अटेन्ड कर रहा हूँ', 'जीवन में टेंशन है', 'टू व्हीलर पर हूँ']) {
    const r = parse(text, { lang: 'hi' });
    assert.ok(!r.minutesHeard, `${text}: no time heard`);
  }
});

test('"2 minutes ago" is not a time to call back', () => {
  for (const text of ['2 मिनिट्स पहले', '2 minit ago', 'I took it 10 minutes ago', '10 मिनट पहले ले ली', 'took it an hour ago']) {
    const r = parse(text, { lang: 'hi' });
    assert.notEqual(r.intent, 'later', text);
  }
});

test('a time with a unit is never read as taken', () => {
  for (const [code, text] of TWO) assert.notEqual(parse(text, { lang: code }).intent, 'taken', text);
});

function hindiCall() {
  const db = seed(new Date('2026-11-28T03:00:00Z'));
  const p = db.patients.find((x) => x.name.startsWith('Meena'));
  p.lang = 'hi';
  const call = flow.answer(db, flow.startNext(db, p.id));
  flow.reply(db, call, { text: 'हाँ' });
  assert.equal(call.stage, 'consent');
  flow.reply(db, call, { text: 'मैं अभी बिज़ी हूँ' });
  assert.equal(call.turn.say.at(-1).lineId, 'askCallbackWhen');
  return { db, call, logs: db.doseLogs.length };
}
const moved = (db, call, from) => (Date.parse(M.slot(db, call.slotId).due) - Date.parse(from)) / 60000;

test('the real Hindi call: busy, then "आफ्टर 2 मिनिट्स" moves the call 2 minutes, not 30', () => {
  const { db, call, logs } = hindiCall();
  const from = db.clock;
  flow.reply(db, call, { text: 'आफ्टर 2 मिनिट्स!', confidence: 0.89 });
  assert.equal(call.outcome, 'postponed');
  assert.equal(moved(db, call, from), 2);
  assert.match(call.turn.say.find((l) => l.lineId === 'postponeOk').en, /2 minutes/);
  assert.equal(db.doseLogs.length, logs, 'nothing logged');
});

test('asked "when are you free", then "2 मिनिट्स" moves the call 2 minutes', () => {
  const { db, call } = hindiCall();
  flow.reply(db, call, { text: 'हाँ' });
  assert.equal(call.turn.say.at(-1).lineId, 'askWhenFree');
  const from = db.clock;
  flow.reply(db, call, { text: '2 मिनिट्स।', confidence: 0.88 });
  assert.equal(call.outcome, 'postponed');
  assert.equal(moved(db, call, from), 2);
});

test('at "when are you free" the model may give the minutes the words did not', () => {
  const { db, call } = hindiCall();
  flow.reply(db, call, { text: 'हाँ' });
  const from = db.clock;
  flow.reply(db, call, { text: 'थोड़ा रुक के, पंद्रह के आसपास', understood: { intent: 'later', minutes: 15, by: 'gemini' } });
  assert.equal(call.outcome, 'postponed');
  assert.equal(moved(db, call, from), 15);
});

test('at "when are you free" the model never gives a yes, a no or a taken', () => {
  for (const intent of ['taken', 'yes', 'no', 'notTaken']) {
    const { db, call, logs } = hindiCall();
    flow.reply(db, call, { text: 'हाँ' });
    flow.reply(db, call, { text: 'हम्म अच्छा वो', understood: { intent, by: 'gemini' } });
    assert.equal(call.status, 'active', `${intent}: the call goes on`);
    assert.equal(call.turn.say.at(-1).lineId, 'askWhenFree', `${intent}: asks the time again`);
    assert.equal(db.doseLogs.length, logs, `${intent}: nothing logged`);
  }
});

test('a keyword "later" with no time takes the minutes the model heard', () => {
  const { db, call } = hindiCall();
  const from = db.clock;
  flow.reply(db, call, { text: 'बाद में करना, अभी बाहर हूँ', understood: { intent: 'later', minutes: 20, by: 'gemini' } });
  assert.equal(call.outcome, 'postponed');
  assert.equal(moved(db, call, from), 20);
});
