'use strict';
require('./helpers').intentSuite('en', [
  ['I feel dizzy', 'unwell'], ['I have chest pain', 'unwell'],
  ['please stop calls', 'optOut'], ['do not call me again', 'optOut'],
  ['I want to talk to a nurse', 'wantPerson'], ['can I speak to someone', 'wantPerson'],
  ['she is not at home', 'someoneElse'], ['this is her son', 'someoneElse'],
  ['I feel fine, I have stopped', 'stopped'], ['I stopped taking them', 'stopped'],
  ['I have not eaten yet', 'notEaten'], ['haven\'t eaten', 'notEaten'],
  ['call me in half an hour', 'later', 30], ['later please', 'later', 30],
  ['I have not taken it', 'notTaken'], ['I forgot', 'notTaken'],
  ['I took it', 'taken'], ['yes I have taken them', 'taken'],
  ['no', 'no'], ['that is wrong', 'no'],
  ['yes', 'yes'], ['correct', 'yes'],
  // Found by the accuracy set.
  ['what is this medicine for', 'question'],
  ['I took it twice', 'doubleDose'], ['I have taken them twice', 'doubleDose'],
  // Off-script mentor replies, 13 Dec.
  ['call me after lunch', 'later'], ['what is this tablet for', 'question'],
  ['my son will answer', 'someoneElse'],
  // A plain yes with "I will answer" must stay taken, not someone else.
  ['yes I took it, I will answer', 'taken'],
  // Busy, not free, or after a while, said with or without a yes (live Tamil call, 13 Dec): never a plain yes.
  ['yes but I am busy, call me after some time', 'later'],
  ['yeah this is me but I am outside, call me later', 'later'],
  ["I'm busy right now", 'later'],
  // Outside, away from home: ask when to call back.
  ['I am outside', 'later'],
  ["I'm outside right now", 'later'],
]);
