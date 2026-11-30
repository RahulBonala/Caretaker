'use strict';
require('./helpers').intentSuite('hi', [
  ['galti se do baar le li', 'doubleDose'], ['मैंने दो बार दवाई ले ली', 'doubleDose'], ['I think double dose ho gaya', 'doubleDose'],
  ['galat goli kha li', 'wrongDose'], ['गलती से किसी और की दवा ले ली', 'wrongDose'], ['wrong tablet le liya', 'wrongDose'],
  ['pata nahi maine li ya nahi', 'unsure'], ['याद नहीं कि ली या नहीं', 'unsure'], ['sure nahi hoon', 'unsure'],
  ['galti se do goli le li', 'doubleDose'], ['dobara le li', 'doubleDose'],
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
]);
