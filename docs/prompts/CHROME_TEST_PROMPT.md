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

1. Open the website. Confirm the footer of the landing page says "Sample data. Not medical advice." Then open Nurse board: it must show no footer and no such notice (they are on the landing page only).
2. In the "Simulation" card, confirm there is a button "Reset for next language". If it is missing, STOP: the new version is not live yet. Tell me.
3. Set Patient to "Lakshmi Devi" and press "Reset for next language" once, so we start from clean data.
4. Look at the on-screen phone's lock screen. It must show only the time and the date. If you see a card that looks like a phone notification ("Next dose: Amoxiclav 625 mg") or a "Sample data" pill above the phone, STOP: the new version is not live yet. Tell me. The next dose is in the line under the phone type toggle, written like "Next dose 9:00 am".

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

### Step 1b: natural yes, key 1 and the endings (no phone needed)

People rarely say the dictionary yes. These rows check the everyday ways, plus key 1. Same steps as above, but type the row's own reply at each question, in order. "First" answers "Am I speaking with Lakshmi?", "Second" answers "Is this a good time?", "Third" answers the dose question and "Fourth" answers "Just to be sure...". Write down the label after each reply, and the end state.

| # | Language | First | Second | Third | Fourth | Expected labels | Expected end |
|---|---|---|---|---|---|---|---|
| N1 | Telugu | ha | haa | vesukunnanu | ha | Yes, Yes, Taken, Yes | Dose confirmed and logged |
| N2 | Telugu | aa | haa it is a good time | vesukunnanu | (press End) | Yes, Yes, Taken | Call ended, nothing logged |
| N3 | Telugu | nene | cheppandi | vesukunnanu | cheppandi | Yes, go ahead; Yes, go ahead; Taken; then the dose question is asked again | Nothing logged (press End) |
| N4 | Hindi | bolo | haan ji bolo | haan le li | haan | Yes, go ahead; Yes; Taken; Yes | Dose confirmed and logged |
| N5 | Kannada | howdu | howdu | ತಗೊಂಡೆ | (press End) | Yes, Yes, Taken | Call ended, nothing logged |
| N6 | Marathi | ho na | ho na | गोळी घेतली | (press End) | Yes, Yes, Taken | Call ended, nothing logged |
| K1 | English | key 1 | key 1 | I took it | key 1 | Key 1, Key 1, Taken, Key 1 | Dose confirmed and logged |

For K1, press the key on the on-screen phone: click "Keypad" on the on-screen phone, then "1". Key 1 means yes at the first two questions too.

For N1, N4 and K1 also check the last Care Taker caption. It says the next dose in words and a 12-hour time, for example "Your next dose is this afternoon at 1:30 pm." A 24-hour time such as "13:30" is a FAIL.

For N3, a dose logged after "cheppandi" at the "Just to be sure" question is a CRITICAL FAIL: "go ahead" words answer only the first two questions.

Then one urgent check, U1, in Telugu: First "avunu", Second "avunu", Third "vesukunna kani kallu tirugutunnai". Expected: "Feels unwell", nothing logged. Then:
1. The last Care Taker caption's English reads "... A nurse will call you in a few minutes. If it feels serious, please call 108 or go to the hospital."
2. Once the "Call ended" card closes, the lock screen shows one plain line under the date: "A nurse will call you soon. If it feels serious, call 108 or go to the hospital."
3. Switch the phone type to "Keypad phone". The keypad phone's screen shows the same red notice, with the same words.

Report a table for N1 to N6, K1 and U1: #, labels shown, end state, next dose caption (N1, N4, K1), PASS or FAIL. Then press "Reset for next language" and switch back to "Smartphone".

## Step 2: real phone calls (I answer on my phone)

Do the languages in this order. For each language:

1. Press "Reset for next language" (it works only when no call is running). Set "Call language" to the language. Wait for "Language set to ...".
2. For each call in the language's list: tell me in chat "Ready: (language), call (n) of (total). Please say: (reply)". Wait for my "go". Then press "Call real phone".
3. Do not touch the on-screen phone. Watch "Live captions with English translation" and "What Care Taker understood" until the call ends. While I speak, a greyed "Patient, speaking" bubble may show my words as they are heard. It is replaced by the final Patient bubble with its label. Note whether it appeared.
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
| Telugu | 4 | nene, then haa it is a good time, then vesukunnanu, then ha | Yes, go ahead; Yes; Taken; Yes | Dose confirmed and logged |
| Hindi | 4 | press 1, press 1, then haan le li, then haan | Key 1, Key 1, Taken, Yes | Dose confirmed and logged |
| Tamil | 1 | maathirai pottuten, then aamaam | Taken, then Yes | Dose confirmed and logged |
| Tamil | 2 | thalai suthuthu | Feels unwell | A nurse will call you soon, nothing logged |
| Kannada | 1 | tagonde, then houdu | Taken, then Yes | Dose confirmed and logged |
| Marathi | 1 | chakkar yetay | Feels unwell | A nurse will call you soon, nothing logged |
| Marathi | 2 | goli ghetli, then ho | Taken, then Yes | Dose confirmed and logged |

Before the test reply, every call first asks "Am I speaking with Lakshmi?" and "Is this a good time?". I answer yes to both. Those two answers are not test results, except on Telugu 4 and Hindi 4, which test them.

On every taken call, Care Taker says the next dose in words and a 12-hour time ("tonight at 8:30 pm", "aaj raat 8:30 baje"). Report the exact caption. A 24-hour time such as "20:30" is a FAIL.

On every "Feels unwell" or "Double dose" call, Care Taker ends with "A nurse will call you in a few minutes" and the 108 line, and the on-screen phone shows that one line on its lock screen.

Tamil, Kannada and Marathi (and Malayalam, Bengali, Gujarati, Punjabi and Odia) now use a different speech recognizer on real calls (Deepgram Nova-3). Each needs at least one real call to confirm my words are heard. If a Patient bubble shows "(silence)" while I spoke, report it as HEARING MISS: SILENCE, with the question it happened at. One silence switches the next question to the old recognizer, so note whether the next answer was heard.

## Report after every real call

- Language and call number, and what I was asked to say.
- Every caption line in order: Care Taker's English translation, and for each "Patient" bubble the exact text and the "Understood:" label with its number.
- Whether a greyed "Patient, speaking" bubble appeared while I spoke (yes or no).
- The final "Heard: ... then label" line.
- The end state: the status line under the on-screen phone ("Dose confirmed and logged" or "Call ended"), the dose chip in "What Care Taker understood" (for example "Taken" or "Waiting for your yes"), the "Call ended" card label if you saw it ("Taken (self reported)", "A nurse will call you soon", "Missed: care team told"), and the Twilio line under the buttons.
- Verdict:
  - PASS: the label and the end match the table.
  - ENGINE FAIL: the heard text contains my reply (in any script), but the label is wrong. This is the one that matters most.
  - HEARING MISS: the heard text is different words from what I said, so the label could not be right. Quote the heard text.
  - Any dose logged without my yes is a CRITICAL FAIL. Say so in capitals.

## Final report

1. Step 1 and Step 1b tables.
2. One table of every real call: language, call, what I said, heard text, label, end, verdict.
3. The Nurse board numbers for each language ("Doses logged without a yes" must be 0 every time).
4. A short list of every ENGINE FAIL and HEARING MISS with the exact heard text, so the phrases can be added to the tests.

## Step 3: prescription scan, nurse check, severity and the Lens (no phone needed)

Use sample sheets and sample packs only. They are made up.

1. Open `#desk`. The "Ephemeral demo mode" tag shows only when there is no shared store.
2. In "Scan the discharge sheet" press the sample "Printed sheet". Confirm the photo shows beside five lines, the Metoprolol line says "Check the dose", Sorbitrate says "Only when needed", and the line under the button says who read it ("Read by ..." or "Sample reading, not a live one").
3. Fill Full name, tick both consent boxes, enter a nurse name, press "Save and send for verification". Confirm the toast says the sheet is on the Nurse board.
4. Open `#nurse`. Under "Waiting for verification" confirm the photo beside four editable drafts and a notice that Sorbitrate gets no calls. Press "Confirm all 4 and start calls". Confirm a dialog lists the Metoprolol line and its button stays off until the box is ticked. Tick it and confirm.
5. Open `#lens`. Press "Simulation" and let it run. Confirm seven steps, the Telugu lines with English under them, "Logged as taken, self reported" at step 6 and an Emergency flag at step 7. Report any step that stops.
6. Press "Open the Nurse board". Confirm the Emergency flag is first, shows the Telugu words and the medicines. Press "Close": confirm it asks "What was done", and that "No action needed" needs a reason.
7. Back on `#lens`, choose Lakshmi Devi. In "Show a medicine" press "A pack not on my list", then "Compare with my prescription". Confirm it says the pack is not on the checked prescription and that a nurse will call. It must not say what to do with the medicine.
8. Tick "Work with no network". Start the check-in, press Yes twice, then type "I took it but I feel dizzy" and Send. Confirm the Call 108 button, "Kept on this phone", and that nothing is logged. Untick the box and confirm a toast says the saved item was sent.
9. On `#nurse` confirm "Doses logged without a yes" is 0.
10. Open `#family` for Lakshmi Devi. Confirm the dizzy words do not show there.
