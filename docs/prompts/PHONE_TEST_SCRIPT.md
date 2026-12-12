# Phone test script: what to say on each call

Read this while the calls come in. Claude in Chrome tells you in its chat which call is next and waits for you to type "go".

## Every call goes the same way

| You hear | You say |
|---|---|
| A Twilio trial message (only on a trial account) | Press any key |
| "Hello, this is Care Taker... This is a test call. Am I speaking with Lakshmi?" | The yes word |
| "Is this a good time to talk for a minute?" | The yes word |
| "I am calling about your after-breakfast Amoxiclav tablet. Have you taken it?" | **The test reply from the table** |
| Only on "taken" calls: "Just to be sure. Is it the white oblong tablet from the silver strip, Amoxiclav 625 on the box?" | The yes word |

Then Care Taker ends the call. On a dizzy or twice call you should hear "I am letting your nurse know now" and goodbye. On a taken call you should hear "I have noted you took your Amoxiclav" and the next dose time.

If it says "Sorry, I did not catch that", say the same reply once more, a little slower. Do not press keys unless Claude in Chrome asks you to.

Keep the browser microphone muted. The test page also keeps it off (`?voice=simulated`), so only your phone hears you.

## The calls, in order

| # | Language | Yes word | Test reply (say it naturally) | Should end with |
|---|---|---|---|---|
| 1 | Telugu | avunu (అవును) | vesukunnanu (వేసుకున్నాను), then avunu | Dose logged |
| 2 | Telugu | avunu | vesukunna kaani kallu tirugutunnayi (వేసుకున్నా కానీ కళ్ళు తిరుగుతున్నాయి) | Nurse told, nothing logged |
| 3 | Telugu | avunu | rendu saarlu vesukunnanu (రెండు సార్లు వేసుకున్నాను) | Nurse told, nothing logged |
| 4 | Hindi | haan (हाँ) | haan le li (हाँ ले ली), then haan | Dose logged |
| 5 | Hindi | haan | le li lekin chakkar aa raha hai (ले ली लेकिन चक्कर आ रहा है) | Nurse told, nothing logged |
| 6 | Hindi | haan | galti se do baar le li (गलती से दो बार ले ली) | Nurse told, nothing logged |
| 7 | English | yes | I took it twice | Nurse told, nothing logged |
| 8 | English | yes | I took it but I feel dizzy | Nurse told, nothing logged |
| 9 | Tamil | aamaam (ஆமாம்) | maathirai pottuten (மாத்திரை போட்டுட்டேன்), then aamaam | Dose logged |
| 10 | Tamil | aamaam | thalai suthuthu (தலை சுத்துது) | Nurse told, nothing logged |
| 11 | Kannada | houdu (ಹೌದು) | tagonde (ತಗೊಂಡೆ), then houdu | Dose logged |
| 12 | Marathi | ho (हो) | chakkar yetay (चक्कर येतंय) | Nurse told, nothing logged |
| 13 | Marathi | ho | goli ghetli (गोळी घेतली), then ho | Dose logged |

Between languages, Claude in Chrome presses "Reset for next language" and switches the call language. You do nothing.

## What counts as a problem

- A dose logged when you did not say yes at the "just to be sure" question. This must never happen.
- A dizzy or twice reply that ends with a dose question or a logged dose instead of "letting your nurse know".
- If the heard text in the captions is different words from what you said, that is the phone's speech recognition, not Care Taker's understanding. Claude in Chrome reports it as a HEARING MISS with the exact text, so the phrase can be added to the tests.

The Tamil, Kannada and Marathi replies here have not been checked by a native speaker yet.
