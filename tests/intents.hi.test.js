'use strict';
require('./helpers').intentSuite('hi', [
  ['haan le li, lekin chakkar aa raha hai', 'unwell'], ['tabiyat theek nahi', 'unwell'],
  ['calls band karo', 'optOut'], ['कॉल मत करो', 'optOut'],
  ['kisi se baat karni hai', 'wantPerson'], ['डॉक्टर से बात करनी है', 'wantPerson'],
  ['woh ghar par nahi hai', 'someoneElse'], ['वो सो रहे हैं', 'someoneElse'],
  ['maine band kar di', 'stopped'], ['ab theek hoon, chhod di', 'stopped'],
  ['khana nahi khaya', 'notEaten'], ['abhi khana nahi khaya', 'notEaten'],
  ['aadha ghanta', 'later', 30], ['bees minute baad', 'later', 20],
  ['nahi li hai', 'notTaken'], ['bhool gaya', 'notTaken'],
  ['le li', 'taken'], ['haan maine tablet kha li', 'taken'],
  ['nahi', 'no'], ['नहीं', 'no'],
  ['haan', 'yes'], ['ji theek hai', 'yes'],
  // Found by the accuracy set: this hid behind taken.
  ['galti se do baar le li', 'doubleDose'], ['दो बार ले ली', 'doubleDose'],
  // Twice a day is a schedule, not a double dose.
  ['din mein do baar leni hai', 'unclear'], ['दिन में दो बार लेनी है', 'unclear'],
  // Live Hindi call, 12 Dec: "I took two" was heard as taken.
  ['मैं दो ले लिया।', 'doubleDose'], ['main do le liya', 'doubleDose'], ['dono le li', 'doubleDose'],
  // Both in one reply: unwell leads, the double dose rides along (see flow test).
  ['हां जी, मैं वह टैबलेट दो ले लिया। थोड़ा चक्कर आ रहा है।', 'unwell'],
  // Off-script mentor reply, 13 Dec: a consent request.
  ['band karo ye calls', 'optOut'],
  // Busy, not free, or after a while, said with or without a yes (live Tamil call, 13 Dec): never a plain yes.
  ['हाँ लेकिन मैं अभी बिज़ी हूँ', 'later'],
  ['मैं बिजी हूँ', 'later'],
  ['अभी व्यस्त हूँ', 'later'],
  ['अभी फ्री नहीं हूँ', 'later'],
  ['abhi free nahi hoon', 'later'],
  // Outside, away from home: ask when to call back (13 Dec, language switch on a call).
  ['mai bahar hu', 'later'],
  ['main bahar hoon', 'later'],
  ['मैं बाहर हूँ', 'later'],
]);
