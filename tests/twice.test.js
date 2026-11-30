'use strict';
// "Twice" is a double dose only when the patient says they took it twice (or took two).
// "Twice a day" is how often the medicine is taken, and must never send the reply to a nurse.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../server/intents');

// [lang, escalates (double dose), does not escalate (frequency)]
const CASES = [
  ['en', ['I took it twice', 'I took it twice by mistake', 'took two by mistake', 'I took two tablets', 'I think I took a double dose', 'took it again'],
    ['I take it twice a day', 'yes I took it, twice a day as the doctor said', 'twice daily', 'yes I took my two tablets', 'twice']],
  ['hi', ['galti se do baar le li', 'मैंने दो बार दवाई ले ली', 'do goli le li', 'double dose ho gaya'],
    ['din mein do baar leta hoon', 'haan le li, din mein do baar', 'दिन में दो बार लेता हूँ', 'roz do baar']],
  ['te', ['పొరపాటున రెండు సార్లు వేసుకున్నాను', 'by mistake rendu sarlu vesukunna', 'రెండు మాత్రలు వేసుకున్నాను'],
    ['రోజుకు రెండు సార్లు వేసుకుంటాను', 'వేసుకున్నాను, రోజుకు రెండు సార్లు', 'rojuku rendu sarlu']],
  ['ta', ['தவறுதலா ரெண்டு தடவை போட்டுட்டேன்', 'by mistake rendu thadava eduthuten'],
    ['ஒரு நாளைக்கு ரெண்டு தடவை எடுத்துட்டேன்', 'தினமும் இரண்டு முறை']],
  ['kn', ['ತಪ್ಪಾಗಿ ಎರಡು ಬಾರಿ ತೆಗೆದುಕೊಂಡೆ', 'by mistake eradu sala tegedukonde'],
    ['ದಿನಕ್ಕೆ ಎರಡು ಬಾರಿ ತೆಗೆದುಕೊಂಡೆ', 'dinakke eradu bari']],
  ['ml', ['അബദ്ധത്തിൽ രണ്ട് തവണ കഴിച്ചു', 'by mistake randu thavana kazhichu'],
    ['ദിവസം രണ്ട് തവണ കഴിച്ചു', 'divasam randu thavana']],
  ['mr', ['चुकून दोनदा गोळ्या घेतल्या', 'दोन गोळ्या घेतल्या'],
    ['दिवसातून दोनदा घेतल्या', 'roj don vela']],
  ['or', ['ଭୁଲରେ ଦୁଇ ଥର ଔଷଧ ଖାଇଦେଲି', 'dui thara khaili'],
    ['ଦିନକୁ ଦୁଇ ଥର ଖାଇଲି', 'pratidina dui thara']],
  ['pa', ['ਗਲਤੀ ਨਾਲ ਦੋ ਵਾਰ ਲੈ ਲਈ', 'do vaar lai layi'],
    ['ਦਿਨ ਵਿੱਚ ਦੋ ਵਾਰ ਲੈ ਲਈ', 'roz do vaar']],
  ['bn', ['ভুল করে দুবার খেয়ে ফেলেছি', 'dubar kheyechi'],
    ['দিনে দুবার খেয়েছি', 'protidin dubar']],
  ['gu', ['ભૂલથી બે વાર લીધી', 'be vaar lidhi'],
    ['દિવસમાં બે વાર લીધી', 'roj be vaar']],
];

for (const [lang, escalates, frequency] of CASES) {
  test(`twice: ${lang}`, async (t) => {
    for (const phrase of escalates) {
      await t.test(`"${phrase}" is a double dose`, () => {
        assert.equal(parse(phrase, { lang }).intent, 'doubleDose', `matched ${parse(phrase, { lang }).matched}`);
      });
    }
    for (const phrase of frequency) {
      await t.test(`"${phrase}" is not a double dose`, () => {
        const r = parse(phrase, { lang });
        assert.notEqual(r.intent, 'doubleDose', `matched ${r.matched}`);
        assert.ok(!['wrongDose', 'unsure', 'unwell'].includes(r.intent), `escalated as ${r.intent}`);
      });
    }
  });
}
