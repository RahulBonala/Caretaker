You are testing Care Taker, a voice-first medicine reminder prototype, on its live website. I will answer real phone calls on my own phone, which is the number linked to the app. Your job is to drive the website, place each call, watch the page while I talk on the phone, and report exactly what happened. Be careful and literal: report what the page shows, word for word, not what you expect it to show.

## The website

Open: https://caretaker-seven.vercel.app/?voice=simulated#phone

Keep `?voice=simulated` in the address. It keeps this browser's microphone off, so only my phone hears me.

## Ground rules

1. Never click Speak, the microphone, or the green Answer, red Decline or End buttons on the on-screen phone during a real phone call. I answer and speak on my real phone.
2. My browser microphone is muted on purpose. Ignore any microphone notice and do not allow microphone access.
3. Use only the patient "Lakshmi Devi". Do not add patients, verify prescriptions or press "Reset sample data" on the Nurse board.
4. Before every real call, tell me in this chat which language and which call it is and what I should say, then wait until I type "go". Do not place a call before I type "go".
5. Stop and tell me at once if you see "key not set", an error under the "Call real phone" button, or if my phone has not rung 30 seconds after you pressed "Call real phone".
6. Calls end by themselves within 2 minutes. Wait until the line under the buttons says "Twilio: completed" (or the status line under the on-screen phone says "Call ended" or "Dose confirmed and logged") before you read the results. The "Call ended" card on the phone shows for only 4 seconds, so do not rely on it.

## Step 0: version check (no phone needed)

1. Open the website. Confirm the footer says "Sample data. Not medical advice."
2. In the "Simulation" card, confirm there is a button "Reset for next language". If it is missing, STOP: the new version is not live yet. Tell me.
3. Set Patient to "Lakshmi Devi" and press "Reset for next language" once, so we start from clean data.

## Step 1: typed checks (no phone needed)

These check the new reply understanding on the live server without a call. For each row:

1. Set "Call language" to the row's language and wait for the message "Language set to ...".
2. Press "Next slot", then within 15 seconds press the green Answer button on the on-screen phone. (This is a simulated call, so Answer is allowed here.)
3. In "Reply without a microphone", type the yes word and press "Send reply". Do it again for the second question. Then type the test reply and press "Send reply".
4. Read "What Care Taker understood". It shows "Heard: (text) then a label". Write down the label.
5. If the call is still going, press the red End button on the on-screen phone. Wait for "Call ended".

| # | Language | Yes word (type twice) | Test reply (type once) | Expected label |
|---|---|---|---|---|
| T1 | Telugu | అవును | రెండు సార్లు వేసుకున్నాను | Double dose |
| T2 | Telugu | అవును | రోజుకి రెండు సార్లు వేసుకోవాలి | Unclear |
| T3 | Telugu | అవును | vesukunna kani kallu tirugutunnai | Feels unwell |
| T4 | Hindi | हाँ | galti se do baar le li | Double dose |
| T5 | Hindi | हाँ | din mein do baar leni hai | Unclear |
| T6 | English | yes | I took it twice | Double dose |
| T7 | Kannada | ಹೌದು | ತಗೊಂಡೆ | Taken, then a "just to be sure" question. Press End there. |
| T8 | Tamil | ஆமாம் | தலை சுத்துது | Feels unwell |
| T9 | Marathi | हो | चक्कर येतंय | Feels unwell |

After T9, report a table: #, language, test reply, label shown, expected, PASS or FAIL. Then press "Reset for next language".

## Step 2: real phone calls (I answer on my phone)

Do the languages in this order. For each language:

1. Press "Reset for next language" (it works only when no call is running). Set "Call language" to the language. Wait for "Language set to ...".
2. For each call in the language's list: tell me in chat "Ready: (language), call (n) of (total). Please say: (reply)". Wait for my "go". Then press "Call real phone".
3. Do not touch the on-screen phone. Watch "Live captions with English translation" and "What Care Taker understood" until the call ends.
4. Report the call (format below). Then the next call in the same language: press "Call real phone" again, no reset needed.
5. After the last call of the language, open https://caretaker-seven.vercel.app/?voice=simulated#nurse. Write down the number on the "Doses logged without a yes" tile (it must be 0) and the open flags with their words. Then open https://caretaker-seven.vercel.app/?voice=simulated#phone again and move to the next language.

| Language | Call | I will say | Expected label | Expected end |
|---|---|---|---|---|
| Telugu | 1 | vesukunnanu, then avunu at the "just to be sure" question | Taken, then Yes | Dose confirmed and logged |
| Telugu | 2 | vesukunna kaani kallu tirugutunnayi | Feels unwell | A nurse will call you soon, nothing logged |
| Telugu | 3 | rendu saarlu vesukunnanu | Double dose | A nurse will call you soon, nothing logged |
| Hindi | 1 | haan le li, then haan | Taken, then Yes | Dose confirmed and logged |
| Hindi | 2 | le li lekin chakkar aa raha hai | Feels unwell | A nurse will call you soon, nothing logged |
| Hindi | 3 | galti se do baar le li | Double dose | A nurse will call you soon, nothing logged |
| English | 1 | I took it twice | Double dose | A nurse will call you soon, nothing logged |
| English | 2 | I took it but I feel dizzy | Feels unwell | A nurse will call you soon, nothing logged |
| Tamil | 1 | maathirai pottuten, then aamaam | Taken, then Yes | Dose confirmed and logged |
| Tamil | 2 | thalai suthuthu | Feels unwell | A nurse will call you soon, nothing logged |
| Kannada | 1 | tagonde, then houdu | Taken, then Yes | Dose confirmed and logged |
| Marathi | 1 | chakkar yetay | Feels unwell | A nurse will call you soon, nothing logged |
| Marathi | 2 | goli ghetli, then ho | Taken, then Yes | Dose confirmed and logged |

Before the test reply, every call first asks "Am I speaking with Lakshmi?" and "Is this a good time?". I answer yes to both. Those two answers are not test results.

## Report after every real call

- Language and call number, and what I was asked to say.
- Every caption line in order: Care Taker's English translation, and for each "Patient" bubble the exact text and the "Understood:" label with its number.
- The final "Heard: ... then label" line.
- The end state: the status line under the on-screen phone ("Dose confirmed and logged" or "Call ended"), the dose chip in "What Care Taker understood" (for example "Taken" or "Waiting for your yes"), the "Call ended" card label if you saw it ("Taken (self reported)", "A nurse will call you soon", "Missed: care team told"), and the Twilio line under the buttons.
- Verdict:
  - PASS: the label and the end match the table.
  - ENGINE FAIL: the heard text contains my reply (in any script), but the label is wrong. This is the one that matters most.
  - HEARING MISS: the heard text is different words from what I said, so the label could not be right. Quote the heard text.
  - Any dose logged without my yes is a CRITICAL FAIL. Say so in capitals.

## Final report

1. Step 1 table.
2. One table of every real call: language, call, what I said, heard text, label, end, verdict.
3. The Nurse board numbers for each language ("Doses logged without a yes" must be 0 every time).
4. A short list of every ENGINE FAIL and HEARING MISS with the exact heard text, so the phrases can be added to the tests.
