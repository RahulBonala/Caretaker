'use strict';
require('./helpers').intentSuite('mr', [
  ["चक्कर येत आहे", "unwell"],
  ["ghetlya pan bara vatat nahi", "unwell"],
  ["चुकून दोनदा गोळ्या घेतल्या", "doubleDose"],
  ["by mistake don vela ghetli", "doubleDose"],
  ["punha ghetli", "doubleDose"],
  ["चुकीची गोळी घेतली", "wrongDose"],
  ["chukun dusryachi goli ghetli", "wrongDose"],
  ["wrong tablet ghetli", "wrongDose"],
  ["घेतली की नाही, आठवत नाही", "unsure"],
  ["mala mahit nahi", "unsure"],
  ["not sure, ghetli asel", "unsure"],
  ["फोन करू नका", "optOut"],
  ["phone band kara", "optOut"],
  ["डॉक्टरशी बोलायचे आहे", "wantPerson"],
  ["nurse shi bolaycha", "wantPerson"],
  ["आई घरी नाहीत", "someoneElse"],
  ["te baher gele", "someoneElse"],
  ["मी गोळ्या बंद केल्या", "stopped"],
  ["I feel fine, band kelya", "stopped"],
  ["अजून जेवलो नाही", "notEaten"],
  ["jevlo nahi", "notEaten", 30],
  ["अर्धा तास नंतर", "later", 30],
  ["vees minitani phone kara", "later", 20],
  ["अजून गोळ्या घेतल्या नाहीत", "notTaken"],
  ["visarlo", "notTaken"],
  ["गोळ्या घेतल्या", "taken"],
  ["ho, tablet ghetli", "taken"],
  ["नाही", "no"],
  ["nako", "no"],
  ["हो", "yes"],
  ["barobar", "yes"],
  // A dose problem that also says the "taken" verb must never be logged as taken.
  ["chukun don vela ghetlya", "doubleDose"],
]);

const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../server/intents');
test('mr: a dose problem said with the taken verb is never taken', () => {
  assert.notEqual(parse('चुकून दोनदा गोळ्या घेतल्या', { lang: 'mr' }).intent, 'taken');
});
