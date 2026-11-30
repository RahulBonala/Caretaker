'use strict';
require('./helpers').intentSuite('ta', [
  ['தவறுதலா ரெண்டு தடவை போட்டுட்டேன்', 'doubleDose'], ['by mistake rendu thadava eduthuten', 'doubleDose'], ['மறுபடியும் எடுத்துட்டேன்', 'doubleDose'],
  ['வேற மாத்திரை போட்டுட்டேன்', 'wrongDose'], ['thavarudhala vera tablet pottuten', 'wrongDose'], ['தவறுதலாக எடுத்தேன்', 'wrongDose'],
  ['எடுத்தேனா என்று ஞாபகம் இல்லை', 'unsure'], ['theriyala, not sure', 'unsure'], ['nyabagam illa', 'unsure'],
  ['தலை சுற்றுது', 'unwell'], ['udambu sariyilla', 'unwell'],
  ['கால் பண்ணாதீங்க', 'optOut'], ['call pannatheenga', 'optOut'],
  ['நர்ஸ் கிட்ட பேசணும்', 'wantPerson'], ['doctor kitta pesanum', 'wantPerson'],
  ['அவங்க வீட்டில் இல்லை', 'someoneElse'], ['amma veetla illa', 'someoneElse'],
  ['நிறுத்திட்டேன்', 'stopped'], ['naan niruthitten', 'stopped'],
  ['இன்னும் சாப்பிடல', 'notEaten'], ['saapidala', 'notEaten'],
  ['அரை மணி அப்புறம்', 'later', 30], ['20 nimisham apram', 'later', 20],
  ['இன்னும் எடுக்கல', 'notTaken'], ['maranthutten', 'notTaken'],
  ['எடுத்துட்டேன்', 'taken'], ['tablet pottuten', 'taken'],
  ['இல்லை', 'no'], ['illa', 'no'],
  ['ஆமாம்', 'yes'], ['sari', 'yes'],
]);

// A dose problem said with the "taken" verb must never be logged as taken.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../server/intents');
test('ta: dose problems with the taken verb are not taken', () => {
  for (const p of ['தவறுதலா ரெண்டு தடவை போட்டுட்டேன்', 'வேற மாத்திரை எடுத்துட்டேன்', 'எடுத்தேனா என்று ஞாபகம் இல்லை', 'marupadiyum pottuten']) assert.notEqual(parse(p, { lang: 'ta' }).intent, 'taken', p);
});
