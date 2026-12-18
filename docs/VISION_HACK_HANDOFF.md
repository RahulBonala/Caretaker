# Vision Hack build: what changed, how to apply it, what is still open

Built on the `Caretaker-main` code from the Wispr Flow hackathon, in three rounds on 18 and 19 December 2026. The first two rounds are deployed. This file covers all three; the third round comes first. Sample data. Not medical advice.

## How to apply

The zip holds only the files that changed or are new since the build that is deployed (the second-round zip), at their paths in the repository. Apply it on top of that build.

1. Unzip it over the repository root, replacing files.
2. Run `npm install`. It is needed this time: one small library was added (`heic2any`, MIT licence) so that iPhone HEIC photos open in any browser.
3. Run `npm test`, `npm run check` and `npm run smoke`. All three passed here: 938 of 938 tests, check clean, smoke clean.
4. Optional, with Playwright installed (`npm i -g playwright`): `npm run ui-check` (12 groups) and `npm run call-suite`. Both passed here.
5. Commit and push to `main`. Suggested message: `feat: reminders for creams and washes, natural replies, photo on call, one-OK verify, live read steps, self-running simulation, motion`.

If `main` has moved on since the second-round zip, replace-in-place can undo newer edits in the same files. In that case apply it on a branch and merge.

No setting has to change on Vercel. Three are new or wider, all optional: see Settings.

## Third round: what the live test found, and what was done

### The live test, 18 December, on the deployed site

- **A real call.** "Call real phone" rang the demo mobile in English: 76 seconds, answered, consent, the dose question, "Yeah. I took just now after my dinner" understood, the tablet check, logged as taken (self reported), the tablet count. Three things were wrong and are fixed: it asked about a dose from the day before, it read back "at 11:20 pm" for a tablet taken in the morning, and the captions on the page ran well behind the call.
- **A real two-page skin clinic sheet**, uploaded by the owner: all 13 lines read, by Sarvam OCR and Gemini. Four things were wrong and are fixed: ChatGPT did not answer in time (24 seconds, then 2.6 seconds left for the next model), so there was one reader and the lines were still scored Clear; the face wash, the moisturiser and the body wash came back as tablets with doses; the clinic's name carried its whole line of specialties; and the board showed "needs verification" again after a confirm.
- **Two replies the call got wrong**: "How can I help you?" was answered "I cannot advise on that", and "Yeah, I took it in the morning, after breakfast" was not understood, twice.
- **Speed.** Each request from the owner's browser took about 250 ms (the server is in the United States). The page made three in a row, then waited 0.7 seconds.

### What changed

1. **Things that are put on.** A cream, lotion, moisturiser, face or body wash, shampoo, serum, sunscreen, ointment or skin spray is named from its own name, whatever form a reader gave it. It is shown by how often and when ("Twice a day, in the morning and at night, for 30 days") and never by a dose. With times on the sheet it becomes a draft with reminders that are the patient's choice. Mouthwashes, drops, sprays, inhalers, patches and suppositories are "used", not "taken", and keep their calls. `docs/REAL_WORLD_CASES.md` has the table.
2. **One OK at the Nurse board.** Things put on are one short list with one question, "Does the patient want reminders for these?". "OK: confirm all" confirms the sheet in one save, all of it or none of it. The tick dialog has "I have checked all N". The confirmation shows at once with a tick, and the board then opens the patient's phone.
3. **The patient's own switch.** On the Lens, each thing put on has "Remind me".
4. **Hospital desk.** Recent patients are a row of pills; a tap opens one to correct their details or add a sheet. Family contact and Reports fold away, so the form goes from the patient straight to the scan. Several photos at once, of any type (HEIC from an iPhone too), become the pages of one sheet. While it is read the pages sit as a pile beside a progress bar and each reader as it answers. The sheet and what was read share the width half and half. "Save and send for verification" stays in reach at the bottom and opens the Nurse board at that patient. A new patient starts in the call language the desk used last, not in the first one of the list (it was always Bengali).
5. **The read itself.** ChatGPT is asked for little reasoning and the quicker model first. The slower reader gets 9 seconds after the first has answered. One reader alone is never scored Clear. The clinic is named without its line of specialties.
6. **The call talks the way people do.** A greeting is answered with who is calling. A yes that says when or how is a yes. "I took it but I am not sure it is the right one" asks for a photo of the pack in all eleven languages, tells the nurse and logs nothing. For a child under 13 the carer is asked about the child by name. A cream is "used", and its next call is a "reminder".
7. **The photo, right there.** After such a call the Patient phone screen shows "Send a photo of the pack" and the lock screen says so. What is read from the photo joins the flag the call raised.
8. **Captions keep up.** A live call is followed three times a second with one small request. The words Twilio heard show before the reply is ready, and partial results are asked for on every spoken turn.
9. **The real clock.** A dose time more than six hours old is not rung: it is marked not known, with one flag. A medicine confirmed in the evening can be rung at once.
10. **The simulation** (Lens, "Simulation") runs by itself. No "Next step". Six named steps, the sheet read live where the readers are set up, Care Taker's lines said out loud, and the dose call answered by whoever is watching, by voice or by a tap.
11. **Borders and motion.** No stripe or heavy edge marks anything. `public/css/motion.css` holds the motion, each piece there to answer one question. `docs/DESIGN.md` has the rules.

### Motion: the eleven patterns, and where each one went

The owner sent a list of eleven motion patterns. Each was used where it answers a question for the person at the screen, and left out where it would only decorate.

| Pattern | Where it is used | Left out, and why |
|---|---|---|
| Progress indicators | A read fills a bar step by step and names each reader as it answers. A real call shows Calling, Ringing, Talking, Ended. A photo being read has a band moving down it | |
| Skeleton transition | The lines of a sheet come in one after another once read. Screens already faded in from their skeletons | |
| Input feedback | Buttons, pills and tiles press in. A refused field nudges once. A confirmation draws its tick | Choice chips change colour only: a label that moved under its checkbox took the press |
| Hold to confirm | "Reset sample data" and "Reset for next language" need a hold, or two presses half a second apart. A single click arms the button for four seconds | Not on "Remove" or "Cancel": one prescription is easy to put back, and a hold there reads as a button that does not work |
| Floating toolbar | The bar that confirms a sheet, and the desk's save bar, stay at the bottom of the window. A message that pops up sits above them and never takes a press | |
| Particle feedback | A few dots leave the tick when a sheet is confirmed, a dose is logged, a patient is saved or a reminder is switched on | Nothing bigger: this is a ward tool |
| Multi-selection stacking | Several photos chosen at once sit as one pile while they are read, then open into their pages | |
| Empty-state transition | "Nobody is waiting" and "No open flags" arrive instead of snapping in | |
| Swipe actions | On a phone the recent patients and the pages of a sheet are swiped through, each stopping in place | No swipe changes a record: every action that does has a labelled button, and nothing is logged without a yes |
| Theme switching | Changing the patient's phone from keypad to smartphone fades from one to the other | No dark theme: every screen would need checking again the night before a demo |
| Elastic overscroll | Inner lists no longer drag the page behind them at their end | No rubber band of our own: phones already do it, and a second one fights the scroll |

A step forward in the flow (desk, nurse, phone) leaves to the left and arrives from the right, with the top bar held still. All of it stops under "reduce motion", and every state is also said in words.

### To show while presenting

1. Hospital desk: pick two photos of a sheet at once and watch the pile, the bar and the readers answer.
2. Nurse board: the consent beside the name, the sheet at half width, the list of things put on with its one question, the bar at the bottom, one OK, the tick.
3. Patient phone: it opens by itself with the patient chosen. "Call real phone" shows the four steps and the captions keeping up.
4. On the call say "I took it but I am not sure it is the right one", then send the photo from the card that appears.
5. Lens: "Remind me" on a cream, then "Simulation" from start to finish.

## What was built

### 1. Reading a prescription sheet
- Up to four pages, photographed or chosen, read as one sheet. Five made-up sample sheets to try: printed with a pen correction, handwritten Telugu, an out-patient slip with two-mark doses, a two-page skin clinic sheet, an eight-medicine discharge summary.
- **The same steps a careful person follows** (`server/vision/protocol.js`): say what the photo is and what is wrong with it; copy what is written before reading it; start with the print; read the handwriting one line at a time; check each name against known medicines and give the other names it could be; say how sure each field is.
- **Two readers.** Sarvam OCR reads the text. Gemini and ChatGPT both read the photo when both keys are set, and their readings are compared line by line (`consensus.js`). They agree on a name only when it is the same name: one letter or one suffix apart (Telma and Telma H) is shown to the nurse as two readings.
- **A score for every line**, 0 to 100, in three bands (Clear 85 and over, Check 60 to 84, Hard to read under 60), always with the reasons in plain words (`score.js`). Only two readers agreeing on everything makes a line Clear. A line with anything missing is never Clear.
- **Checks on the whole sheet**: another person's name on it (a stop a nurse must tick), a date ahead of today, past its validity or older than 30 days, numbering that starts above 1 or skips, a medicine twice, two brands with the same contents, lines not read, a photo that is blurred, dark or cut off, a photo that is not a prescription.
- **Nothing is invented.** A line with no dose, no unit, no time of day or no number of days stays that way. The board shows the field empty with the reason, and the line cannot start calls until the nurse has filled it in.
- **Three kinds of line.** Taken at set times: a draft, the nurse checks, then calls. Only when needed: never called. Put on the skin or hair (lotion, shampoo, face wash, sunscreen, ointment): never called, listed for the patient.

### 2. The hospital and doctor come from the prescription
- The letterhead is read with the sheet: the hospital as printed, the same name in English letters, the doctors named, the date, who it is written for.
- Each medicine keeps the hospital of its own sheet, and its calls say so: "from Viswasa Hospital after-care". The newest checked sheet's hospital becomes the patient's.
- A name printed in an Indian script is said as printed in languages of that script, and in English letters elsewhere.
- The desk shows the greeting before saving. The nurse can correct the hospital or doctor on the board; each correction is kept.

### 3. Medicine packs
- A strip, box, bottle or tube held up to the camera: whole, used, cut or torn, one pack or several in one photo. Only the printed words are read. Nine photographs of real packs are in the sample tray.
- Eight answers: on the prescription; another brand of it; a close name that is not the same (Telma H for Telma, a slow-release form, a brand one letter away); another strength; part of the name missing but it fits one medicine; not on the prescription; the name with no strength read; could not be read.
- The expiry date is compared with today: past, within 30 days, in date, not read. Two readings of a date that differ are "unsure", never "in date".
- Everything that is not a plain match goes to the nurse with the photo. A photo nobody can read is first the patient's to take again. No answer tells a patient what to do with a medicine, and a pack never logs a dose.

### 4. Reports, documents and the visit pack
- A lab report or other paper (PDF or photo) is kept with the patient, at the desk, on the Nurse board or from the patient's Lens. The file is kept as it was given.
- The result rows are copied as printed (test, value, unit, range, panel). A row is marked only when the report marks it, or the value is plainly outside the range printed beside it. The app never says what a result means.
- Two sample reports with real result rows (every name, number and lab removed).
- **Visit pack** on the Doctor screen: one patient on one page. Checked medicines with the doctor and hospital each came from, the last seven days, latest readings, reports with the rows outside range first. It prints as that page alone.

### 5. Nurse board
- The photo beside editable drafts, the letterhead, the sheet's warnings and score, each line with its score, reasons and the other names it could be.
- The server, not only the screen, refuses to start calls until: unclear and high-risk lines are ticked; every line of a sheet a patient sent from home is ticked; a doubt about the whole sheet is ticked; times of day are chosen; the number of days is entered.
- Flags sort Emergency, Urgent, Soon, Routine and close only with what was done. New flag kinds for a sheet and for a report. A report flag shows the rows outside range.
- A "Reports and documents" card: add, open, read again, remove, and a link to the visit pack.

### 6. The Lens (`/lens`)
The phone's camera and microphone standing in for smart glasses. Five tiles: Dose check-in, Check a medicine, New prescription, My reports, Ask the nurse. It keeps working with no network, and a person is always one tap away.

### 7. The reader from a terminal
`npm run analyze -- photo.jpg` reads one photo or PDF with the app's own reader and prints who was asked, what was copied off the page, the reading, the score with its reasons and the warnings. `--kind sheet|pack|report`, `--reader gemini|chatgpt|both`, `--json`, `--prompt sheet` (the steps a model is given), `--sample neuro` (no key needed).

## UI and UX changes, for presenting

| Where | Change |
|---|---|
| Every work screen | The footer card, the "Sample data. Not medical advice." notice and the policy links are gone from Hospital desk, Nurse board, Patient phone, Family, Doctor, Health devices and Lens. They stay on the landing page, the policy pages and every printed page |
| Every screen | A very long name or word breaks instead of pushing the page sideways. Text that looks like markup is shown as text |
| Top bar and Overview | "Lens" link; a strip under the role tiles: "Run the simulation" and "Open Lens" |
| Patient phone | The lock screen is the time and the date. The imitation notification cards and the "Sample data" pill are gone. After a missed call or a call that needs a nurse, one plain line says so |
| Hospital desk | "Scan the prescription": several pages, five sample sheets in a tray, the pages beside what was read. A letterhead card with the hospital and doctor (editable) and the greeting the call will use. Warnings for the whole sheet, with a tick for a stop. A score for the sheet and for each line, with reasons. "Use this name for the patient". A "Reports to keep" card. For a child's age, a line asking for the parent's or carer's phone and name |
| Nurse board | "Waiting for verification" at the top. For each sheet: photo, letterhead with Save, warnings, score. For each line: score chip, reasons, the reader's note, "Use <other name>" buttons, empty and marked fields for times or days the sheet did not give. Lines with no calls folded under the drafts. Sheet and report flags, with the rows outside range inside the flag. "Reports and documents" card. At tablet width a flag's buttons go under its words |
| Lens | Five large tiles. A calm help row: "Need a person? Emergency: call 108". Pack results with what was read off each pack, the expiry chip, a summary for several packs, "Take another photo". A sheet shown back in plain words with what the nurse will do. "My reports" with results as printed. "My medicines" shows the doctor and hospital. For a child, a line at the top saying a parent or carer answers |
| Doctor | "Visit pack" card with a patient picker and "Print or save this pack" |
| Results tables | Four columns where there is room, two lines per result where there is not. Rows outside range are tinted and say "Above range" or "Below range" with an arrow |

## What trying to break it found, and what was done

Asked to judge it brutally, the build was attacked through the API (150 hostile requests), through every screen with hostile content and 56-letter words at three widths, and through scripted journeys for the nurse and the patient. These were the faults, most serious first. All are fixed and have tests.

1. **A close relative of a medicine passed as a match.** A pack of Telma H 40/12.5 was "on your prescription" for Telma 40; a combination passed for the single medicine. Now `name_differs`, to the nurse.
2. **Two readers "agreed" on names a letter or a suffix apart**, so a line could be scored Clear with the wrong name. Agreement is now exact.
3. **A number of days was made up (5) when the sheet gave none**, and shown in the field like a value read off the sheet. Now empty, marked, and required.
4. **A request with nothing in it saved a sample prescription** (Amoxiclav) as a draft. Now refused.
5. **Scores came back through the patient's own phone and were trusted.** Every line a patient sends now needs the nurse's tick.
6. **A handler left behind by the Phone app screen answered taps on other screens.** With a call open there, tapping a sample sheet at the desk would have been sent as the patient's reply. Removed when the screen closes.
7. **One patient could bury the board.** The same pack shown 12 times made 12 flags. Now one; the same sheet is kept once; three sheets may wait.
8. **Amoxiclav 625 against a pack printing 500 mg + 125 mg was "a different strength"**: a false urgent flag on a very common medicine. One number on a sheet can now be the sum on the pack.
9. **A long typed list crashed the server** (6,000 lines made 18 million warnings). Capped at a sheet's worth of lines; each warning is said once.
10. **A line with something missing could be called Clear.** Never now.
11. **Two dates one day apart counted as the same date** in the letterhead comparison.
12. **A hard-to-read pack was said flatly to be "not on your prescription".** Said with doubt now.
13. **56-letter names pushed five screens sideways at 360 px; flags were squeezed into a ribbon at tablet width; result tables clipped in narrow panels.** Fixed with one wrapping rule and two container queries.
14. **Words written for the nurse were shown to the patient** ("read it from the photo and add the medicines at the desk"). The Lens now says it in the patient's terms.
15. **Text from outside was not bounded**: a medicine name could hold markup, an object could become "[object Object]", a patient name could be any length, an uploaded file had no `nosniff` header. All cleaned on the way in; every screen already escaped on the way out, and no injected script ran in any test.
16. **Accessibility**: a tab list with no tabs on the Phone app, and tables that scrolled sideways without taking the keyboard focus. Fixed; the axe-core sweep is clean.

Found earlier in the round and fixed: a real photo could be given a sample reading; sample readings invented "1 mg" and "1-0-1"; a consensus step merged two differently numbered lines into one; lookup tables answered to `__proto__`; a pack the readers disagreed on could pass as a match; a patient-sent sheet with nothing to confirm never reached the nurse; an oversized request returned a stack trace; reset left files behind in the store.

## Privacy choices made while building

- The real prescriptions and lab reports that were sent carry people's names, numbers and health data, and this repository is public. They were used as test cases and are **not** in the repository.
- The sample sheets are made-up clinics and patients. The sample reports use the real result rows with every identity removed.
- Nine cropped photographs of real medicine packs are in `public/img/rx/pack-*.jpg` and in the Lens sample tray. A pack carries no patient's name; one shows a hand holding a box; all show real brand packaging. To drop them, delete those files and the `real: true` entries in `public/js/lib.js`. Four more real packs were used as test cases only: what they read as is in the tests, their photographs are not in the repository. See `docs/REAL_WORLD_CASES.md`.

## New and changed files

New: `server/vision/` (12 files), `server/routes/` (`sheets.js`, `lens.js`, `documents.js`), `server/scans.js`, `server/lensflow.js`, `scripts/analyze.js`, `public/js/screens/lens.js`, `public/js/lens-sim.js`, `public/sw.js`, `public/img/rx/` (sample sheets and packs), `public/img/docs/` (two sample reports), eight test files (`vision-reader`, `vision-live`, `sheets-api`, `documents`, `lens-packs`, `lens-vision`, `lens-shared`, `analyze-script`), `docs/USER_JOURNEY.md`, `docs/VISION_HACK_PITCH.md`, `docs/REAL_WORLD_CASES.md`, this file.

Changed: `server/app.js` (the scan, lens and document routes live in `server/routes/`, so it grew by under 50 lines), `server/adapters/vision.js` (now a thin door to `server/vision/`), `server/model.js`, `server/flow.js`, `server/store.js`, `server/seed.js`, `server/report.js`, `server/intents.js`, `server/screens.js`, `public/index.html`, `public/js/app.js`, `public/js/lib.js`, `public/js/home/features.js`, the `desk`, `nurse`, `doctor`, `phone` and `mobile` screens, `public/css/base.css`, `components.css`, `handset.css`, `print.css`, `public/sitemap.xml`, `scripts/ui-check.js`, `scripts/call-suite.js`, `package.json` (one new script, no new dependency), `tests/seo.test.js`, `tests/support/fake-redis.js`, `.env.example`, `docker-compose.yml`, `CLAUDE.md`, `README.md`, `docs/DESIGN.md`, `docs/DECISIONS.md` (44 to 56), `docs/DEMO_SCRIPT.md`, `docs/prompts/CHROME_TEST_PROMPT.md`.

## Settings

The keys already on the Vercel project are used as they are named there: `Sarvamapi`, `Gemini_api_key`, `Chatgpt_api_key`. Everything below is optional and has a default.

| Name | Default | What it does |
|---|---|---|
| `GEMINI_VISION_MODEL`, `OPENAI_VISION_MODEL` | unset | The model each reader asks first for photos. Unset, names known to read images are tried in turn (`gemini-flash-latest`, `gemini-3.6-flash`, `gemini-2.5-flash`; `gpt-6-luna`, then `gpt-6.1-terra`), and the one that answers is remembered |
| `GEMINI_VISION_THINKING` | `low` | How long Gemini thinks before answering a photo |
| `VISION_FIRST` | `gemini` | Which reader is asked first |
| `VISION_SECOND_OPINION` | unset | `always` or `never`; unset means both for a sheet, the second only when unsure for a pack, one for a report |
| `VISION_OCR_MS` | 4000 | How long the Sarvam step may take |
| `VISION_TIMEOUT_MS` | 12000 | How long one model may take on a pack (twice for a sheet, four times for a report) |
| `VISION_TOTAL_MS`, `VISION_REPORT_MS` | 30000, 55000 | How long all steps may take for a sheet or pack, and for a report |
| `VISION_GRACE_MS` | 9000 | New in round three. When both readers are asked, how long the slower one gets after the first has answered |
| `OPENAI_VISION_EFFORT` | `low` | New in round three. How hard ChatGPT reasons over a photo; `default` leaves it to the model |
| `TWILIO_LIVE_CAPTIONS` | `on` | Wider in round three: asked for on every spoken turn. `plain` keeps it to Twilio's default recognizer, `off` turns it off |
| `DOCUMENT_DAYS` | 180 | How long a kept report stays in the shared store |

A sheet can take up to 30 seconds and a long report up to 55. Vercel's function time limit must allow that (it does by default on projects with Fluid compute; "Function Max Duration" in the project settings otherwise). If the host stops requests sooner, lower `VISION_TOTAL_MS` and `VISION_REPORT_MS` to fit.

## What was tested, and how

Round three:

- `npm test`: 938 tests, 0 failed. 30 are new: 25 in three new files (`natural-talk`, `put-on-products`, `desk-to-call`) and 5 added to `vision-live`, `live-captions` and `real-time`. Eight older tests were rewritten for the new rules.
- `npm run check`, `npm run smoke`, `npm run ui-check` (12 groups; group 8 now follows the desk to the nurse to the phone) and `npm run call-suite`: pass.
- The API attack script, with this round's routes added (confirm many, the reminders switch, a patient's details, the streamed read, a photo after a call): 186 requests, no server error, nothing accepted that should be refused.
- The hostile-content sweep at 360, 768 and 1280 px: 20 screen loads, no script ran, no sideways scroll, no console error, no axe-core violation. It found two things first, both fixed: a very long consent name pushed the Nurse board sideways at 360 px, and the patient pills carried an invalid pressed state.
- In Chrome on a local server, all with no console error: the desk to nurse to phone journey at 1280, 768 and 390 px; the photo asked for on a call; a two-page read in progress; the reminders switch; the held reset; the simulation from start to finish at 1280 and 390 px (145 seconds, one answer tapped, the rest given by itself). Round two's nurse journey (22 checks) and patient journey (20 checks) still pass on the new screens.
- `npm run smoke` and `npm run ui-check` now run on the simulated clock like the unit tests. On the real clock both failed after midnight, in the deployed build too, because a call made then is about the evening before.
- Not tested: anything on the live site. See "Still open".

Round two:

- `npm test`: 908 tests, 0 failed. 95 are new, in eight files; the 813 that were there still pass. The live reading path is tested with Sarvam, Gemini and ChatGPT stubbed: what is sent, who is asked when, and what happens when one is slow, wrong, refuses a setting or does not know a model name.
- `npm run check`, `npm run smoke`, `npm run ui-check` (12 groups, now including the Lens and the rule that work screens do not repeat the footer) and `npm run call-suite`: pass.
- An API attack script: 150 requests with wrong types, markup, oversized bodies, unknown ids, repeats and floods. No server error, no stack trace, nothing accepted that should be refused.
- A hostile-content sweep: all ten screens at 360, 768 and 1280 px, loaded with a patient, a sheet, flags, reports and self reports full of markup and 56-letter words. No script ran, nothing scrolled sideways, no console error, and no axe-core violation (WCAG 2 A and AA, 2.1 AA, 2.2 AA).
- Scripted journeys in Chrome: the nurse's (22 checks: empty days, missing times, the tick dialog, another name, correcting the hospital, removing a line, confirm all, the photo deleted), the patient's at 360 px (20 checks: no camera, a real photo with no reader, an unread sheet, a report, no network, back online), the simulation to the end, the desk, the doctor's visit pack on screen and printed to PDF.
- The live site was read, not changed.

Not tested, because no keys were available where this was built:
- **The live Sarvam, Gemini and ChatGPT calls.** The built-in model names were checked on 18 December 2026: `gpt-6.1-terra` and `gpt-6-luna` against OpenAI's API changelog, where both are listed for Chat Completions and the GPT-6 models take text and images; `gemini-3.6-flash` against Google's Gemini API model pages. `gemini-flash-latest` is the name the app's call replies already use, and the older names stay on the list as fallbacks. The requests send no temperature or other sampling setting, which Google's notes for the current Gemini models say to leave out. A name that fails is skipped for the next, and `GEMINI_VISION_MODEL` and `OPENAI_VISION_MODEL` set the first choice. Before the demo, read one real sheet and one real strip on the deployed site, or run `npm run analyze` with the keys set: its first lines say which model answered.
- A real phone camera and microphone, and real phone calls.

## Before the demo

1. Deploy. Open Hospital desk, "Take or choose photos", and read one real sheet. The line beside the result says who read it. "Text by Sarvam OCR, then read by Gemini and ChatGPT, compared line by line" is the full live path. "Sample reading" means no reader key reached the server. "Could not be read" means a key is set and no reader answered in time.
2. On the Lens, "Check a medicine", hold up one real strip.
3. Reset only if you mean to: "Hold to reset sample data" on the Nurse board removes every patient added since the samples, the test patient included. It needs a hold or two presses, so it cannot happen by a stray click on stage.
4. Run the simulation once from start to finish on the phone or laptop you will present from, with the sound on. The browser asks for the microphone the first time: allow it, or answer by tapping.
5. Place one real call and check three things this build could not check before it was deployed: the line beside a read sheet names two readers, the captions follow the call, and the reply to "I took it in the morning after breakfast" is understood.
6. On that phone, allow the camera and microphone for the site, and open Lens once while online so the medicines are kept for the offline demo.

## Still open

1. **The third round has not run on the live site.** It was tested here with the readers and Twilio stubbed, and in a browser on a local server. Whether ChatGPT now answers in time, whether Twilio sends partial results with its speech model, and how fast the captions feel can only be seen after deploying. `TWILIO_LIVE_CAPTIONS=plain` and `OPENAI_VISION_EFFORT=default` put those two back as they were.
2. **Every new spoken line waits for a native speaker.** Twenty-five lines in eleven languages were written this round (carer, things put on, the photo request), on top of the ones already waiting.
3. **Syrups, sachets, powders and injections still hear "tablet"** in the call, and a capsule is called a tablet in English.
4. **A reminder for a cream is a phone call.** A text or a notification would suit it better.
5. **After "send a photo" the call ends.** The photo comes afterwards, from the Patient phone screen or the Lens.
6. **No login.** Anyone with the address can read any patient, scan or report, and the owner's own test sheet is on the live site until the sample data is reset. That is the prototype as it was; it must change before real data.
7. **Removing the notice from work screens changed rule 6** in `CLAUDE.md` in round two. A reading that is a sample still says so beside it.
8. **A lab report's range written in words is not worked out**, and a report with no reader key is kept unread.
9. **The medicine lists are short** (a few hundred names). An unknown brand cannot be proved the same as its generic, so it goes to the nurse.
10. **A photographed page can carry words meant to steer a model.** Two readers, the checks in code and the nurse's tick stand in the way; nothing a model says starts a call.
11. **Reports are kept out of the family view**, and a patient may have 20.
12. Not on B glasses: the phone stands in. Ask the hosts for a unit or SDK.
13. One medicine per check-in. Merging doses that share a meal slot into one call is the next piece of work.
14. Speech recognition in the browser needs a network, and the simulation's spoken answers need the microphone allowed. Without either, answers are taps.
15. New on-screen labels are in English. The spoken lines are in eleven languages.
16. "I do not have chest pain" still goes to the nurse. A negation test set per language is needed before that can change.
17. The phone keeps the patient's medicines in the browser's own storage so the Lens works with no network. Real use needs the device protected.
18. The six-hour and four-hour limits on the real clock, and the 13-year limit for a carer, are judgements, not clinical rules.
19. Rule 10 in `CLAUDE.md` says all code was written during the November hackathon. This build was written after it. Ask the Vision Hack hosts whether building on an existing prototype is allowed.
20. No real patient until ethics review and clinician sign-off.
