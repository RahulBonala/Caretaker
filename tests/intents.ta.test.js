'use strict';
require('./helpers').intentSuite('ta', [
  ['தலை சுற்றுது', 'unwell'], ['udambu sariyilla', 'unwell'],
  ['கால் பண்ணாதீங்க', 'optOut'], ['call pannatheenga', 'optOut'],
  ['நர்ஸ் கிட்ட பேசணும்', 'wantPerson'], ['doctor kitta pesanum', 'wantPerson'],
  ['அவங்க வீட்டில் இல்லை', 'someoneElse'], ['amma veetla illa', 'someoneElse'],
  ['நிறுத்திட்டேன்', 'stopped'], ['naan niruthitten', 'stopped'],
  ['இன்னும் சாப்பிடல', 'notEaten'], ['saapidala', 'notEaten'],
  ['அரை மணி அப்புறம்', 'later', 30], ['20 nimisham apram', 'later', 20],
  ['இன்னும் எடுக்கல', 'notTaken'], ['maranthutten', 'notTaken'],
  ['எடுத்துட்டேன்', 'taken'], ['tablet pottuten', 'taken'],
  ['இல்லை', 'no'], ['illa', 'no'],
  ['ஆமாம்', 'yes'], ['sari', 'yes'],
  // Found by the accuracy set: spoken short form.
  ['தலை சுத்துது', 'unwell'],
  // Fresh-eyes check, 12 Dec: the test scripts ask testers to type these in Latin letters.
  ['thalai suthuthu', 'unwell'], ['thala suthuthu', 'unwell'], ['aamaam', 'yes'],
  ['maathirai pottuten aana thalai suthuthu', 'unwell'],
  // Busy, not free, or after a while, said with or without a yes (live Tamil call, 13 Dec): never a plain yes.
  ['ஆமாம் பட் ஆனால் எனக்கு பிஸியாக இருக்கேன் கொஞ்சம் நாள் கழிச்சு நான் கால் பண்ணுங்கள்', 'later'],
  ['இல்லை நான் பிஸியாக இருக்கிறேன்', 'later'],
  ['ம் சரிங்க', 'yes'],
  ['கொஞ்சம் கழித்து கூப்பிடுங்க', 'later'],
  ['naan busy ah irukken', 'later'],
]);
