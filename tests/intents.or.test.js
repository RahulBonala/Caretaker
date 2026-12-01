'use strict';
require('./helpers').intentSuite('or', [
  ["ମୁଣ୍ଡ ବୁଲାଉଛି", "unwell"],
  ["khaili kintu deha kharap", "unwell"],
  ["ଭୁଲରେ ଦୁଇ ଥର ଔଷଧ ଖାଇଦେଲି", "doubleDose"],
  ["by mistake dui thara khaili", "doubleDose"],
  ["puni khaideli", "doubleDose"],
  ["ଭୁଲ ଔଷଧ ଖାଇଲି", "wrongDose"],
  ["bhulare anya kahara ousadha khaili", "wrongDose"],
  ["wrong tablet khaili", "wrongDose"],
  ["ଖାଇଲି କି ନାହିଁ ମନେ ନାହିଁ", "unsure"],
  ["mu janini", "unsure"],
  ["not sure, khaili ki", "unsure"],
  ["ଫୋନ କରନ୍ତୁ ନାହିଁ", "optOut"],
  ["phone bandha karantu", "optOut"],
  ["ଡାକ୍ତରଙ୍କ ସହ କଥା ହେବା", "wantPerson"],
  ["nurse sahita katha heba", "wantPerson"],
  ["ମା ଘରେ ନାହାନ୍ତି", "someoneElse"],
  ["ghare nahanti", "someoneElse"],
  ["ମୁଁ ଔଷଧ ବନ୍ଦ କରିଦେଲି", "stopped"],
  ["I feel fine, chhadideli", "stopped"],
  ["ଏଯାଏଁ ଖାଦ୍ୟ ଖାଇନି", "notEaten"],
  ["khadya khaini", "notEaten", 30],
  ["ଅଧ ଘଣ୍ଟା ପରେ", "later", 30],
  ["kodie minit pare", "later", 20],
  ["ଏଯାଏଁ ଔଷଧ ଖାଇନି", "notTaken"],
  ["bhuligali", "notTaken"],
  ["ଖାଇଲି", "taken"],
  ["han, tablet khaili", "taken"],
  ["ନା", "no"],
  ["ନାହିଁ", "no"],
  ["ହଁ", "yes"],
  ["thik achhi", "yes"],
  // A dose problem that also says the "taken" verb must never be logged as taken.
  ["ଭୁଲ ଟାବଲେଟ ଖାଇସାରିଲି", "wrongDose"],
]);

const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../server/intents');
test('or: a dose problem said with the taken verb is never taken', () => {
  assert.notEqual(parse('ଭୁଲରେ ଦୁଇ ଥର ଔଷଧ ଖାଇଲି', { lang: 'or' }).intent, 'taken');
});
