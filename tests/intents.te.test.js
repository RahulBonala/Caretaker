'use strict';
require('./helpers').intentSuite('te', [
  ['పొరపాటున రెండు సార్లు వేసుకున్నాను', 'doubleDose'], ['by mistake rendu sarlu vesukunna', 'doubleDose'], ['మళ్ళీ వేసుకున్నాను', 'doubleDose'],
  ['వేరే వాళ్ళ మాత్ర వేసుకున్నాను', 'wrongDose'], ['porapatuna vere tablet vesukunnanu', 'wrongDose'], ['తప్పు మాత్ర వేసుకున్నా', 'wrongDose'],
  ['వేసుకున్నానో లేదో గుర్తు లేదు', 'unsure'], ['naaku teliyadu, not sure', 'unsure'], ['gurthu ledu', 'unsure'],
  ['కళ్ళు తిరుగుతున్నాయి', 'unwell'], ['ontlo baledu, noppi', 'unwell'],
  ['కాల్స్ ఆపండి', 'optOut'], ['calls vaddu', 'optOut'],
  ['నర్సుతో మాట్లాడాలి', 'wantPerson'], ['doctor tho matladali', 'wantPerson'],
  ['ఆమె ఇంట్లో లేరు', 'someoneElse'], ['amma intlo leru', 'someoneElse'],
  ['నేను మానేశాను', 'stopped'], ['nenu apesanu', 'stopped'],
  ['ఇంకా తినలేదు', 'notEaten'], ['inka tinaledu', 'notEaten', 30],
  ['అరగంట తర్వాత', 'later', 30], ['20 minutes tarvata call cheyandi', 'later', 20],
  ['వేసుకోలేదు', 'notTaken'], ['marchipoyanu', 'notTaken'],
  ['వేసుకున్నాను', 'taken'], ['tablets vesukunnanu', 'taken'],
  ['లేదు', 'no'], ['kaadu', 'no'],
  ['అవును', 'yes'], ['sare', 'yes'],
]);

// A dose problem said with the "taken" verb must never be logged as taken.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../server/intents');
test('te: dose problems with the taken verb are not taken', () => {
  for (const p of ['పొరపాటున రెండు సార్లు వేసుకున్నాను', 'వేరే మాత్ర వేసుకున్నాను', 'వేసుకున్నానో లేదో గుర్తు లేదు', 'malli vesukunnanu']) assert.notEqual(parse(p, { lang: 'te' }).intent, 'taken', p);
});
