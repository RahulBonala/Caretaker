'use strict';
// English said on an Indian-language call. The Hindi, Telugu and Tamil recognisers write English
// words in their own script ("आफ्टर 2 मिनिट्स"). Care Taker reads those words as English, and:
//   all English  -> the call answers in English, with no announcement;
//   mixed        -> the call stays in its language ("बाद में कॉल करो इन 2 मिनिट्स");
//   one word     -> "OK", "yes", "busy" never move a call: everyone says them.
// The patient's own language (next calls) never becomes English unless they ask for it by name.
const test = require('node:test');
const assert = require('node:assert/strict');
const { seed } = require('../server/seed');
const flow = require('../server/flow');
const M = require('../server/model');
const lang = require('../server/lang');
const twilio = require('../server/adapters/twilio');
const { parse, saidInEnglish } = require('../server/intents');

test('the real call: English in Devanagari is someone else answering', () => {
  const r = parse('नो आई एम योर ब्रदर अर्जुन वेंट आउटसाइड', { lang: 'hi' });
  assert.equal(r.intent, 'someoneElse');
});

const READ = [
  ['hi', 'आफ्टर 2 मिनिट्स', 'later'], ['hi', 'यस', 'yes'], ['hi', 'नॉट टेकन', 'notTaken'], ['hi', 'आई एम बिजी', 'later'],
  ['hi', 'आई एम आउटसाइड', 'later'], ['hi', 'outside हूँ', 'later'], ['hi', 'आई डिडंट टेक इट', 'notTaken'],
  ['te', 'ఐ యామ్ బిజీ', 'later'], ['te', 'నేను outside ఉన్నాను', 'later'], ['te', 'నేను అవుట్సైడ్ ఉన్నాను', 'later'], ['te', 'నో', 'no'],
  ['te', 'కాల్ మీ ఆఫ్టర్ టెన్ మినిట్స్', 'later'],
  ['ta', 'ஐ வாஸ் பிஸி', 'later'], ['ta', 'நோ', 'no'], ['ta', 'outside இருக்கேன்', 'later'],
  ['en', 'no I am his brother, he went outside', 'someoneElse'],
];
for (const [code, text, intent] of READ) {
  test(`${code}: "${text}" is ${intent}`, () => assert.equal(parse(text, { lang: code }).intent, intent));
}

test('"call me after ten minutes" in Telugu script is 10 minutes', () => {
  const r = parse('కాల్ మీ ఆఫ్టర్ టెన్ మినిట్స్', { lang: 'te' });
  assert.equal(r.minutes, 10);
});

const LANGUAGE = [
  ['hi', 'नो आई एम योर ब्रदर अर्जुन वेंट आउटसाइड', true], ['hi', 'आफ्टर 2 मिनिट्स', true], ['hi', 'I was outside', true],
  ['hi', 'बाद में कॉल करो इन 2 मिनिट्स', false], ['hi', 'baad mein call karo in 2 minutes', false], ['hi', 'ओके', false],
  ['hi', 'यस', false], ['hi', 'बिजी हूँ', false], ['hi', 'call back', false], ['hi', 'okay yes', false],
  ['te', 'ఐ యామ్ బిజీ', true], ['te', 'నేను outside ఉన్నాను', false], ['te', 'nenu outside unnanu', false],
  ['ta', 'ஐ வாஸ் பிஸி', true], ['ta', 'நான் outside இருக்கேன்', false],
];
for (const [code, text, english] of LANGUAGE) {
  test(`${code}: "${text}" ${english ? 'is' : 'is not'} said in English`, () => assert.equal(saidInEnglish(text, code), english));
}

function callFor(name, code) {
  const db = seed(new Date('2026-11-28T03:00:00Z'));
  const p = db.patients.find((x) => x.name.startsWith(name));
  p.lang = code;
  const call = flow.answer(db, flow.startNext(db, p.id));
  return { db, p, call };
}
const lastLang = (call) => call.turn.say.at(-1).lang;

test('a Hindi call answered in English goes on in English, with no announcement', () => {
  const { db, p, call } = callFor('Meena', 'hi');
  flow.reply(db, call, { text: 'हाँ' });
  assert.equal(call.stage, 'consent');
  flow.reply(db, call, { text: 'आफ्टर 2 मिनिट्स!' });
  assert.equal(call.outcome, 'postponed');
  assert.equal(call.lang, 'en');
  assert.equal(lastLang(call), 'en', 'answered in English');
  assert.ok(call.turn.say.every((l) => l.lang === 'en'), 'every line in English');
  assert.ok(!call.turn.say.some((l) => /language/i.test(l.en)), 'no line about the language');
  assert.equal(p.lang, 'hi', 'the patient record stays Hindi');
});

test('English twice still does not change the patient record; Hindi again moves the call back', () => {
  const { db, p, call } = callFor('Meena', 'hi');
  flow.reply(db, call, { text: 'yes it is me' });
  assert.equal(call.lang, 'en');
  flow.reply(db, call, { text: 'yes I am free now' });
  assert.equal(p.lang, 'hi');
  flow.reply(db, call, { text: 'मैंने अभी नहीं ली' });
  assert.equal(call.lang, 'hi');
  assert.equal(lastLang(call), 'hi');
});

test('a mixed reply keeps the call in Hindi', () => {
  const { db, call } = callFor('Meena', 'hi');
  flow.reply(db, call, { text: 'हाँ' });
  flow.reply(db, call, { text: 'बाद में कॉल करो इन 2 मिनिट्स' });
  assert.equal(call.outcome, 'postponed');
  assert.notEqual(call.lang, 'en');
  assert.equal(lastLang(call), 'hi');
});

test('"OK" and "yes" never move a Hindi call to English', () => {
  const { db, call } = callFor('Meena', 'hi');
  flow.reply(db, call, { text: 'ओके' });
  flow.reply(db, call, { text: 'yes' });
  assert.notEqual(call.lang, 'en');
  assert.equal(lastLang(call), 'hi');
});

test('a Telugu call answered in English goes on in English; Telugu again moves it back', () => {
  const { db, call } = callFor('Meena', 'te');
  flow.reply(db, call, { text: 'అవును' });
  flow.reply(db, call, { text: 'ఐ యామ్ బిజీ' });
  assert.equal(call.turn.say.at(-1).lineId, 'askCallbackWhen');
  assert.equal(lastLang(call), 'en');
  flow.reply(db, call, { text: 'సరే' });
  assert.equal(lastLang(call), 'te');
});

test('a Tamil call answered in English goes on in English', () => {
  const { db, call } = callFor('Meena', 'ta');
  flow.reply(db, call, { text: 'ஆமாம்' });
  flow.reply(db, call, { text: 'ஐ வாஸ் பிஸி' });
  assert.equal(lastLang(call), 'en');
});

test('a Hindi caller moved to English is still heard with the Hindi recogniser', () => {
  const { db, p, call } = callFor('Meena', 'hi');
  call.via = 'twilio';
  flow.reply(db, call, { text: 'yes it is me' });
  assert.equal(call.lang, 'en');
  assert.equal(flow.listenLang(call, p), 'hi');
  const xml = twilio.twiml(call, lang.get(flow.listenLang(call, p)), '');
  assert.match(xml, /language="hi-IN"/);
});

test('a Telugu caller moved to English is still heard with the Telugu recogniser', () => {
  const { db, p, call } = callFor('Meena', 'te');
  flow.reply(db, call, { text: 'yes it is me' });
  assert.equal(flow.listenLang(call, p), 'te');
});

test('an English patient moved to Hindi is heard in Hindi', () => {
  const { db, p, call } = callFor('Meena', 'en');
  flow.reply(db, call, { text: 'हाँ मैं बोल रही हूँ' });
  assert.equal(call.lang, 'hi');
  assert.equal(flow.listenLang(call, p), 'hi');
});

test('nothing is logged as taken from an English word in Devanagari alone', () => {
  const { db, call } = callFor('Meena', 'hi');
  const logs = db.doseLogs.length;
  flow.reply(db, call, { text: 'यस' });
  flow.reply(db, call, { text: 'यस' });
  flow.reply(db, call, { text: 'यस' });
  assert.notEqual(call.stage, 'ended');
  assert.equal(db.doseLogs.length, logs, 'the read-back and its yes are still needed');
  assert.ok(M.slot(db, call.slotId));
});
