# Care Taker live test notes, 12 Dec 2026

Collected during the real phone tests. The task lists say what is fixed, what goes to main next, and what is parked on its own branch.

## Task list

### Fixed and merged to main (12 Dec)

- [x] Keypad: key 1 answers the question that was asked. At "Am I speaking with...?" and "Is this a good time?" it is a plain yes, so "Have you taken it?" is still asked. Key 1 means taken only at the dose question. Key 2 at the identity question means wrong person. (ENGINE FAIL 4, the live Kannada call.)
- [x] Hindi "I took two" ("मैं दो ले लिया", "do le liya", "dono le li" and similar) is a double dose, not taken. (ENGINE FAIL 1.)
- [x] A reply with both a double dose and feeling unwell flags unwell and adds "Also says they took more than prescribed" for the nurse. (ENGINE FAIL 2.)
- [x] No double "Thank you" when key 1 confirms the tablet: it now says "You pressed 1." then "Thank you, Meena...". (ENGINE FAIL 5.)

### Fix next, then merge to main (one step at a time)

1. [x] **Speech in Tamil, Kannada, Marathi and the other languages.** See "Speech input outside Telugu and Hindi" below. Done: ta, kn, ml, mr, bn, gu, pa and or use Deepgram Nova-3 (`"gather"` in each server/lang file, whole-second speechTimeout 2); te, hi and en keep the default that works. One silence switches the next turn to the other recognizer. Needs one live call per language.
2. [x] **Caption lag.** Partial results while speaking, faster refresh during a call, and less waiting for the voice. See "Caption lag" below. Done (and made faster on 19 Dec: the page now follows a live call every 0.3 s with one small request, and shows the words heard before the reply is ready): the page refreshes every 0.7 s during a live phone call (2 s otherwise), no whole-second pauses, and the patient's words show greyed as "Patient, speaking" while they talk (Telugu, Hindi, English, and any language after a silence moves it to the default recognizer). Still to check on a real call: that the greyed line appears. Turn it off with `TWILIO_LIVE_CAPTIONS=off`.
3. [x] **Live captions scrollbar.** Change 3 below. Done: the scrollbar has its own gutter, older lines fade at the top, the newest line stays in view.
4. [x] **Urgent alert wording** on screen and in the goodbye. Change 1 below. Done: screen "Urgent: a nurse will call you soon. If it feels serious, call 108 or go to the hospital."; every urgent call ends with the same two spoken lines (nurseComing, call108) in every language.
5. [x] **Keypad phone urgent alert.** Change 2 below. Done: the same urgent notification on the smartphone and keypad lock screens, until the next call.
6. [x] **Pauses**: shorter after a key press, a short break between sentences. Changes 5 and 6 below. Done: no `<Pause length="1"/>` between lines (Twilio pauses only in whole seconds); the browser call waits 0.3 s between lines.
7. [x] **Times said as clock times with am/pm and part of day.** Change 7 below. Done: "tonight at 8:30 pm", "आज रात 8:30 बजे", "ఈ రోజు రాత్రి 8:30కి" in every language (server/script/dose-call.js `partOfDay`), and 12-hour times on every screen.
8. [ ] **Missed call: call again soon.** Today an unanswered real call is logged "Missed: care team told" at once (since decision 37 the simulated phone also rings once, so both match). Wanted: "We will call you again in 10 minutes", a real follow-up call and a notification, and "Missed: care team told" only after the last try. A real follow-up call needs a timer on the server (a Vercel cron, a scheduled task, or Twilio calling back), so change the wording in the same step as the retry, not before.
9. [ ] Reply understanding found on calls: Telugu "ఆ" (aa) alone as yes; decide whether "Taken" at the read-back counts as the yes (ENGINE FAIL 3).

### Parked: branch `feature/upload-personalization` (merge only when it works end to end)

- [ ] **Prescription upload creates the patient.** Upload a photo or PDF. Sarvam reads the document (key is set). An LLM (ChatGPT or Gemini, key to be provided) turns the text into a profile (patient name, hospital) and a schedule of tablets, medicines and after-care tasks. Every reminder time is editable. Suggested safety step: the nurse checks the schedule before the first call.
- [ ] **Personal routines, not only tablets.** For example: daily hair wash, a morning hair-routine pill after breakfast, a night pill after dinner, sunscreen, morning and night skincare. Each user's routine is different and set per profile.
- [ ] **Notifications instead of calls for care tasks.** No call for sunscreen or moisturiser: a phone notification ("Time to apply sunscreen"). Weather aware: on a hot or high-UV day, remind them to carry sunscreen and reapply every 2 hours.
- [ ] **Meal check before the tablet question** (change 8 below) and **reschedule at a time the patient names** (change 9 below).

## Results so far

### Typed checks (Step 1)

| # | Language | Test reply | Label shown | Expected | Result |
|---|---|---|---|---|---|
| T1 | Telugu | రెండు సార్లు వేసుకున్నాను | Double dose | Double dose | PASS |
| T2 | Telugu | రోజుకి రెండు సార్లు వేసుకోవాలి | Unclear | Unclear | PASS |
| T3 | Telugu | vesukunna kani kallu tirugutunnai | Feels unwell | Feels unwell | PASS |
| T4 to T9 | | | | | Not run yet |

### Real call: Telugu (Lakshmi Devi, Amoxiclav, unscripted)

- Twilio: completed, 118 s, SIP 200
- Heard and labels: అవును → Yes (0.79); ఆ → Unclear (0.00); ఆ అవును మాట్లాడండి → Yes (0.66); వేసుకున్నాను కానీ వేసుకున్నాను లేదా తెలియదు → Not sure (0.79); వేసుకున్నాను ఆ టాబ్లెట్ ఎలా ఉంటది → Taken (0.79); at "Just to be sure": ఆ అదే ఉంది అదే వేసుకున్నాను → Taken (0.72), then "Logged: Taken (self reported)"
- End: Dose confirmed and logged. Nurse board "Doses logged without a yes": 0
- Verdict: PASS on end state

### Real call: Hindi (Arjun, Isotretinoin 20 mg, one tablet at bedtime)

- Twilio: completed, 93 s, SIP 200
- Heard and labels: (silence) → Unclear; आज! → Unclear (0.89); हां जी हां जी भजन बात कर रहा हूं। → Yes (0.89); हां जी बात करो! → Yes (0.89); मैं दो ले लिया। → **Taken (0.89)**; at "Just to be sure": हां जी, मैं वह टैबलेट दो ले लिया। थोड़ा चक्कर आ रहा है। → Feels unwell (0.88)
- End: Call ended. "Bedtime, 22:00 · Urgent: a nurse will call". Nothing logged. Nurse board "Doses logged without a yes": 0; urgent flag for Arjun: "Says they feel unwell or have side effects"
- Verdict: end state correct (nurse told, nothing logged), but see ENGINE FAIL below
- Screenshot: Hindi call urgent nurse alert.jpg

### Real call: Kannada (Meena, Cefuroxime 500 mg, keypad used)

- Twilio: completed, 91 s, SIP 200
- Spoken "houdu" (ಹೌದು) was heard as **(silence)** twice at "Am I speaking with Meena?". Care Taker then offered "press 1 for yes, or 2 for no".
- Pressed 1 → Key 1. Care Taker replied "You pressed 1. Thank you. Just to be sure. Is it the white oval tablet from the silver strip, Cefuroxime 500 on the box?"
- Pressed 1 → Key 1 → "Logged: Taken (self reported)"
- Goodbye: "You pressed 1. Thank you. Thank you, Meena. I have noted you took your Cefuroxime. Your next dose is today at 20:30. I will call you then. Take care. Goodbye."
- End: Dose confirmed and logged. Nurse board "Doses logged without a yes": 0
- Verdict: **CRITICAL, review before release.** See ENGINE FAIL 4.

## ENGINE FAIL

1. Hindi: **मैं दो ले लिया** ("I took two") was labelled **Taken**. Arjun's dose is one tablet, so this should be **Double dose**. The current fix covers "do baar" (two times) but not plain "do" (two) with le liya. Add: "do le liya", "do le li", "दो ले लिया", "दो ले ली", "do goli", "दो गोली", "dono le li".
2. Hindi: the last reply had both a double dose ("दो ले लिया") and dizziness. Only "Feels unwell" was flagged. The nurse flag should carry both, so the nurse knows about the second tablet.
3. Telugu: at the "Just to be sure" read-back, the reply was labelled **Taken**, not **Yes**, and the dose was still logged. The words did confirm the tablet. Decide whether a Taken label counts as the yes at that step. If it does, write it down as a rule. If it doesn't, the step should ask once more.
4. **Kannada, keypad (most serious so far):** the first 1 was pressed to answer "Am I speaking with Meena?", but it was treated as **1 = Taken**. Care Taker skipped "Is this a good time?" and "Have you taken it?" and went straight to the tablet read-back. The second 1 then logged the dose. Meena never said she took it. The 0 tile didn't catch this because a yes was given at the read-back. Fix: on the identity and good-time questions, key 1 must mean only Yes. Key 1 means Taken only at the "Have you taken it?" question. Add a typed test for this: keypad phone, press 1 at identity, check the next question is "Is this a good time?".
5. Kannada: the goodbye says "Thank you" twice ("You pressed 1. Thank you. Thank you, Meena.").

## HEARING MISS (add as keywords or ignore)

- Kannada: spoken ಹೌದು (houdu) at "Am I speaking with Meena?" was heard as **(silence)** twice. Check that the Kannada Gather uses language kn-IN with a speech model that supports it. Until then the keypad fallback is what makes Kannada work.

- Telugu: ఆ (aa) alone at "Is this a good time?" → Unclear. In speech this usually means yes.
- Hindi: आज! at "Am I speaking with Arjun?" → Unclear (heard 0.89, "no rule matched"). Probably "haan ji" misheard.
- Hindi: "Arjun" heard as भजन. It didn't affect the label.

## Changes to make

1. **Urgent alert wording.** Change "Urgent: a nurse will call" to a warning that tells the patient what to do, for example: "Urgent: please call your nurse, or your nurse will call you soon. If you feel worse than mild symptoms, call 108 now." Use the same wording for the spoken goodbye in every language.
2. **Keypad phone alert.** On a smartphone the urgent alert shows in the top notification bar. On a keypad phone it doesn't: the screen still shows the "Next dose, Tomorrow 22:00" card. Show the urgent alert on the keypad screen too.
3. **Live captions scrollbar.** The captions box (`.ct-captions`, 352 px high, about 1,480 px of content after one call) cuts the top bubble mid-line, and the scrollbar sits over the bubbles. Fix the scrollbar position and padding, and keep it pinned to the newest line during a call.
4. **Caption lag.** See below.
5. **Shorter pause after a key press.** After "You pressed 1. Thank you." the pause before the next question is a little too long. Shorten it slightly. Keypad answering itself works well, keep it.
6. **Short pauses between sentences in longer messages.** When Care Taker says three or four sentences in a row, put a short pause between them, for example after "I have noted you took your Cefuroxime." and before "Your next dose is tonight at 8:30 pm." Apply to every multi-sentence line in every language (in TwiML, a short `<Pause>` or a break between `<Say>` blocks).
7. **Say times as clock times with am/pm and the meal or part of day.** Never "in 24 hours" and never 24-hour time like "20:30". Examples: "tonight at 8:30 pm", "this evening at 8 pm", "this afternoon at 12:30 pm", "tomorrow morning at 9 am after breakfast". Use the same format in the on-screen captions and the phone notification ("Next dose: tonight, 8:30 pm").
8. **Check the meal before asking about the tablet.** For meal-linked doses, ask first: "Did you have your breakfast?" (or lunch, or dinner). If yes, go on to "Have you taken your tablet?". If not yet, offer to call back.
9. **Reschedule on request, at a time the patient names.** For example: "I just had breakfast, call me after 15 minutes" or "call me in half an hour". Care Taker confirms the new time out loud ("I will call you again at 9:15 am"), moves the call, logs nothing, and calls again then. Add test phrases in every language, for example:
   - Telugu: "ippude tiffin chesanu, 15 nimishala tarvata call cheyandi"
   - Hindi: "abhi nashta kiya hai, 15 minute baad call karna"
   - English: "I just had breakfast, call me in 15 minutes"
   - Tamil: "ippo thaan saapten, 15 nimisham kazhichu call pannunga"
   - Kannada: "eega tindi maadide, 15 nimisha aadmele call maadi"
   - Marathi: "aatach nashta kela, 15 minitani call kara"
   (Tamil, Kannada and Marathi wording needs a native speaker check.)

## Caption lag: likely cause

Seen on the live page:
- The page refreshes call state by polling every 2 seconds (`POLL_MS = 2000` in /js/app.js, calling /api/clock, /api/patients and a Twilio status poll). A new line can wait up to 2 s on the page even after the server has it.
- The patient's line only exists once Twilio sends its final speech result. Twilio `<Gather input="speech">` waits for a pause of `speechTimeout` seconds after you stop talking before it sends the result to the action URL. With `auto` it stops at the first pause. With a fixed number it waits that many seconds.
- Then the server labels the reply and returns the next TwiML.

So the delay is roughly: end-of-speech wait + Twilio speech-to-text finalising + server round trip + up to 2 s of polling.

Confirmed in the code (server/adapters/twilio.js, phone-voice.js, sarvam.js):
- The Gather uses `speechTimeout="auto"`, so Twilio stops at the first pause. That part is already short.
- Before answering Twilio, the server makes Care Taker's next lines with Sarvam text to speech and waits up to 4 s for them (`TTS_WAIT_MS = 4000`). Each line is one Sarvam request. Twilio then fetches each clip from /api/twilio/audio, which calls Sarvam again when the in-memory cache is on another server instance. This is likely the biggest part of the gap between your reply and Care Taker's answer.
- Lines are joined by `<Pause length="1"/>`, a full second each.

Ways to cut it: keep a shared cache of the Sarvam clips (Redis or Blob) so each line is made once; record the fixed lines ahead of time (public/audio/{lang}/{line}.mp3, already supported); make the turn's clips in one go; and return the TwiML as soon as the first clip is ready.

## Can captions be real time?

Mostly yes, in two steps:
1. **Show words while the patient is still speaking.** Done. Each speech `<Gather>` on Twilio's default recognizer has a `partialResultCallback` to /api/twilio/partial, with the call token and the turn number. Twilio posts `UnstableSpeechResult` as it recognises speech. The server keeps the newest one per call, apart from the call record (memory, or a Redis key that expires in two minutes on the hosted demo), so it never changes the flow or a dose log. The calls list adds it as `partial` for the call's current turn only, and the phone page shows it greyed as "Patient, speaking" until the final line and label arrive. Turns with a speech model (Tamil, Kannada and the others) do not ask for it, since Twilio's docs do not promise partial results there.
2. **Push instead of poll during a live call.** Use Server-Sent Events while a call is active, or drop polling to about 300 to 500 ms during a call only. Keep 2 s when idle.

Limits: partial words may change as recognition goes on, and the label still comes only after the final result. Fully word-by-word captions on Care Taker's side would need Twilio Media Streams with a streaming speech-to-text service, which is a bigger change.

Also check: lowering a fixed `speechTimeout` (for example from 3 to 1 or 2 s) cuts the wait after you stop talking. Too low cuts off slow speakers, so test it with the elderly-paced replies.

## Speech input outside Telugu and Hindi

What the code does: every language sends its own speech code to Twilio (`language="ta-IN"`, `kn-IN`, `mr-IN` and so on, from server/lang/*.json), with `input="speech dtmf"`, `speechTimeout="auto"` and no `speechModel`. So the code does allow speech in every language. With no `speechModel`, Twilio picks the speech provider and model itself. If that pick doesn't support the language, Twilio sends back no `SpeechResult`, and the server counts it as silence. That matches the Kannada call: "houdu" said twice, "(silence)" twice. The Twilio call records showed no notifications, and the alerts lookup failed with 401, so Twilio's own warning for this couldn't be read from here.

Options, in order:
1. Set an explicit `speechModel` per language in server/lang/*.json for the weak languages (for example a Google STT V2 model that lists ta-IN, kn-IN, mr-IN), with a whole-second `speechTimeout` (Twilio does not allow `auto` with a speechModel). Test one call per language.
2. If Twilio still hears nothing, use Sarvam speech to text (key already set, supports all 11 languages): stream the call audio with Twilio Media Streams, or record the reply and send it to Sarvam. This fits tomorrow's real-time voice work.
3. Until then, the keypad fallback keeps those languages usable, and the key 1 fix above makes it safe.

## Process notes

- All three real calls were placed from your side, not by me pressing "Call real phone".
- The Kannada call used patient **Meena**.
- The Hindi call used patient **Arjun**, not Lakshmi Devi as the test rules say. The result is still valid, but the Nurse board numbers now mix patients.
- The Nurse board shows "Suggest intent (key not set)" next to misheard replies. That button needs an API key. Calls are not affected.
