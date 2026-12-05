'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../server/intents');

// cases: [phrase, intent, minutes?]
function intentSuite(lang, cases) {
  test(`intents: ${lang}`, async (t) => {
    for (const [phrase, intent, minutes] of cases) {
      await t.test(`"${phrase}" is ${intent}${minutes ? ' ' + minutes : ''}`, () => {
        const r = parse(phrase, { lang });
        assert.equal(r.intent, intent, `got ${r.intent} (matched ${r.matched})`);
        if (minutes) assert.equal(r.minutes, minutes);
      });
    }
  });
}
// D1 and D2 of the dose call: the patient confirms who they are and that now is a good time.
function toDose(flow, db, call) {
  flow.reply(db, call, { text: 'yes' });
  return flow.reply(db, call, { text: 'yes' });
}
module.exports = { intentSuite, toDose };
