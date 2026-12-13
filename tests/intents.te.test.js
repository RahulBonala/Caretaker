'use strict';
require('./helpers').intentSuite('te', [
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
  // Found by the accuracy set: these hid behind taken or no.
  ['vesukunna kani kallu tirugutunnai', 'unwell'], ['ఒంట్లో బాలేదు', 'unwell'],
  ['రెండు సార్లు వేసుకున్నాను', 'doubleDose'], ['rendu sarlu vesukunna', 'doubleDose'],
  // Twice a day is a schedule, not a double dose.
  ['rojuki rendu sarlu veskovali', 'unclear'], ['రోజుకి రెండు సార్లు వేసుకోవాలి', 'unclear'],
  // The one miss in the accuracy set: "wait a while and call". A while ago is still taken.
  ['konchem sepu aagi call cheyandi', 'later'], ['కొంచెం సేపు ఆగి కాల్ చేయండి', 'later'],
  ['konchem sepu mundu vesukunnanu', 'taken'],
  // Busy, not free, or after a while, said with or without a yes (live Tamil call, 13 Dec): never a plain yes.
  ['అవును కానీ నేను బిజీగా ఉన్నాను తర్వాత కాల్ చేయండి', 'later'],
  ['నేను బిజీ', 'later'],
  ['ఇప్పుడు ఖాళీ లేదు', 'later'],
  ['ఫ్రీగా లేను', 'later'],
]);
