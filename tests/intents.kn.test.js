'use strict';
require('./helpers').intentSuite('kn', [
  ['ತಪ್ಪಾಗಿ ಎರಡು ಬಾರಿ ತೆಗೆದುಕೊಂಡೆ', 'doubleDose'], ['by mistake eradu sala tegedukonde', 'doubleDose'], ['ಮತ್ತೆ ತೆಗೆದುಕೊಂಡೆ', 'doubleDose'],
  ['ಬೇರೆಯವರ ಮಾತ್ರೆ ತೆಗೆದುಕೊಂಡೆ', 'wrongDose'], ['tappagi bere tablet tegedukonde', 'wrongDose'], ['ತಪ್ಪು ಮಾತ್ರೆ ತೆಗೆದುಕೊಂಡಿದ್ದೇನೆ', 'wrongDose'],
  ['ತೆಗೆದುಕೊಂಡೆನಾ ಇಲ್ಲವಾ ನೆನಪಿಲ್ಲ', 'unsure'], ['gottilla, not sure', 'unsure'], ['nenapilla', 'unsure'],
  ["ತಲೆ ಸುತ್ತುತ್ತಿದೆ", "unwell"],
  ["arogya sariyilla", "unwell"],
  ["ಕರೆ ಮಾಡಬೇಡಿ", "optOut"],
  ["please call madbedi", "optOut"],
  ["ಡಾಕ್ಟರ್ ಜೊತೆ ಮಾತನಾಡಬೇಕು", "wantPerson"],
  ["nurse jothe matadbeku", "wantPerson"],
  ["ಅವರು ಮನೆಯಲ್ಲಿ ಇಲ್ಲ", "someoneElse"],
  ["amma maneyalli illa", "someoneElse"],
  ["ನಾನು ನಿಲ್ಲಿಸಿದ್ದೇನೆ", "stopped"],
  ["I feel fine, nillisiddene", "stopped"],
  ["ಇನ್ನೂ ಊಟ ಮಾಡಿಲ್ಲ", "notEaten"],
  ["oota madilla", "notEaten", 30],
  ["ಅರ್ಧ ಗಂಟೆ ಆಮೇಲೆ", "later", 30],
  ["20 nimisha amele call madi", "later", 20],
  ["ಇನ್ನೂ ತೆಗೆದುಕೊಂಡಿಲ್ಲ", "notTaken"],
  ["tablet tegedukondilla", "notTaken"],
  ["ತೆಗೆದುಕೊಂಡಿದ್ದೇನೆ", "taken"],
  ["haan, tablet tegedukonde", "taken"],
  ["ಇಲ್ಲ", "no"],
  ["beda", "no"],
  ["ಹೌದು", "yes"],
  ["houdu", "yes"],
]);

// A dose problem said with the "taken" verb must never be logged as taken.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../server/intents');
test('kn: dose problems with the taken verb are not taken', () => {
  for (const p of ['ತಪ್ಪಾಗಿ ಎರಡು ಬಾರಿ ತೆಗೆದುಕೊಂಡೆ', 'ಬೇರೆ ಮಾತ್ರೆ ತೆಗೆದುಕೊಂಡಿದ್ದೇನೆ', 'ತೆಗೆದುಕೊಂಡೆನಾ ಇಲ್ಲವಾ ನೆನಪಿಲ್ಲ', 'matte tegedukonde']) assert.notEqual(parse(p, { lang: 'kn' }).intent, 'taken', p);
});
