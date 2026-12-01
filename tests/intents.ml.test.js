'use strict';
require('./helpers').intentSuite('ml', [
  ['അബദ്ധത്തിൽ രണ്ട് തവണ കഴിച്ചു', 'doubleDose'], ['by mistake randu thavana kazhichu', 'doubleDose'], ['ഗുളിക വീണ്ടും കഴിച്ചു', 'doubleDose'],
  ['വേറെ ഗുളിക കഴിച്ചു', 'wrongDose'], ['abadhathil vere tablet kazhichu', 'wrongDose'], ['തെറ്റായ ഗുളിക കഴിച്ചിട്ടുണ്ട്', 'wrongDose'],
  ['കഴിച്ചോ എന്ന് ഓർമ്മയില്ല', 'unsure'], ['ariyilla, not sure', 'unsure'], ['ormayilla', 'unsure'],
  ["തലകറക്കം ഉണ്ട്", "unwell"],
  ["kurachu sukhamilla", "unwell"],
  ["ഇനി വിളിക്കരുത്", "optOut"],
  ["please vilikkaruthu", "optOut"],
  ["ഡോക്ടറോട് സംസാരിക്കണം", "wantPerson"],
  ["nurseodu samsarikkanam", "wantPerson"],
  ["അമ്മ വീട്ടിൽ ഇല്ല", "someoneElse"],
  ["amma veettil illa", "someoneElse"],
  ["ഞാൻ നിർത്തി", "stopped"],
  ["I feel fine, nirthi", "stopped"],
  ["ഭക്ഷണം കഴിച്ചിട്ടില്ല", "notEaten"],
  ["bhakshanam kazhichittilla", "notEaten", 30],
  ["അര മണിക്കൂർ പിന്നീട്", "later", 30],
  ["20 minute kazhinju vilikku", "later", 20],
  ["ഇതുവരെ കഴിച്ചിട്ടില്ല", "notTaken"],
  ["tablet kazhichilla", "notTaken"],
  ["ഗുളിക കഴിച്ചു", "taken"],
  ["yes, kazhichu", "taken"],
  ["ഇല്ല", "no"],
  ["alla", "no"],
  ["അതെ", "yes"],
  ["athe", "yes"],
]);

// A dose problem said with the "taken" verb must never be logged as taken.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../server/intents');
test('ml: dose problems with the taken verb are not taken', () => {
  for (const p of ['അബദ്ധത്തിൽ രണ്ട് തവണ കഴിച്ചു', 'വേറെ ഗുളിക കഴിച്ചിട്ടുണ്ട്', 'കഴിച്ചോ എന്ന് ഓർമ്മയില്ല', 'veendum kazhichu']) assert.notEqual(parse(p, { lang: 'ml' }).intent, 'taken', p);
});
