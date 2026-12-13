'use strict';
// The reschedule conversation, in every language, with that language's own words:
//   busy, no time  -> "Okay, can I reschedule this call? Let me know when you are free."
//   okay           -> "When are you free? For example, say in 30 minutes."
//   okay           -> rescheduled 30 minutes on, and said so
//   or a time said at any step -> that time, said back as said
// Never logged as taken, and never a time the patient did not agree to.
const test = require('node:test');
const assert = require('node:assert/strict');
const { seed } = require('../server/seed');
const flow = require('../server/flow');
const M = require('../server/model');
const lang = require('../server/lang');

const BUSY = { te: 'నేను బిజీగా ఉన్నాను', ta: 'நான் பிஸியாக இருக்கிறேன்', hi: 'मैं अभी बिज़ी हूँ', kn: 'ನಾನು ಬ್ಯುಸಿ ಇದ್ದೀನಿ', ml: 'ഞാൻ തിരക്കിലാണ്',
  mr: 'मी बिझी आहे', bn: 'আমি এখন ব্যস্ত', gu: 'હું બિઝી છું', pa: 'ਮੈਂ ਬਿਜ਼ੀ ਹਾਂ', or: 'ମୁଁ ବିଜି ଅଛି', en: 'I am busy' };
const TEN = { te: 'పది నిమిషాలు', ta: 'பத்து நிமிடம்', hi: 'दस मिनट', kn: 'ಹತ್ತು ನಿಮಿಷ', ml: 'പത്ത് മിനിറ്റ്', mr: 'दहा मिनिटांनी',
  bn: 'দশ মিনিট', gu: 'દસ મિનિટ', pa: 'ਦਸ ਮਿੰਟ', or: 'ଦଶ ମିନିଟ', en: 'ten minutes' };

function start(code) {
  const db = seed(new Date('2026-11-28T03:00:00Z'));
  const p = db.patients.find((x) => x.name.startsWith('Meena'));
  p.lang = code;
  const call = flow.answer(db, flow.startNext(db, p.id));
  const yes = lang.get(code).keywords.yes[0];
  flow.reply(db, call, { text: yes });
  assert.equal(call.stage, 'consent', `${code}: identity yes`);
  return { db, call, yes, logs: db.doseLogs.length };
}
const moved = (db, call, from) => (Date.parse(M.slot(db, call.slotId).due) - Date.parse(from)) / 60000;

for (const code of lang.codes()) {
  test(`${code}: busy, okay, okay: offer, ask the time, then 30 minutes`, () => {
    const { db, call, yes, logs } = start(code);
    flow.reply(db, call, { text: BUSY[code] });
    assert.equal(call.turn.say.at(-1).lineId, 'askCallbackWhen', `${code}: offers to reschedule`);
    flow.reply(db, call, { text: yes });
    assert.equal(call.turn.say.at(-1).lineId, 'askWhenFree', `${code}: asks for a time`);
    const from = db.clock;
    flow.reply(db, call, { text: yes });
    assert.equal(call.outcome, 'postponed', code);
    assert.equal(moved(db, call, from), 30, code);
    assert.match(call.turn.say.find((l) => l.lineId === 'postponeOk').en, /in 30 minutes/, code);
    assert.equal(db.doseLogs.length, logs, `${code}: nothing logged`);
  });

  test(`${code}: busy, then a time: that time, said back`, () => {
    const { db, call } = start(code);
    flow.reply(db, call, { text: BUSY[code] });
    const from = db.clock;
    flow.reply(db, call, { text: TEN[code] });
    assert.equal(call.outcome, 'postponed', code);
    assert.equal(moved(db, call, from), 10, code);
    assert.match(call.turn.say.find((l) => l.lineId === 'postponeOk').en, /in 10 minutes/, code);
  });
}
