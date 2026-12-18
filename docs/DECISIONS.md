# Architectural and product decisions

Choices made during the build where the specification left room for interpretation. Each choice favours keeping `docker compose up` self-contained with zero keys, zero native build tools, and clear clinical boundaries.

## 1. Simulated clock driven by `Next slot` (now optional, see 35)
- **Context:** Real meal slots sit hours apart (`09:00`, `13:30`, `20:30`, `22:00` IST), while judges and nurses testing the prototype need to step through calls, 10-minute ring retries, and 30-minute postpones in seconds.
- **Decision:** Store a single simulated IST clock (`db.clock`) in `data/db.json`, seeded at `08:55` on the current date. Pressing **Next slot** advances `db.clock` to that patient's next pending or postponed slot (when it is in the future) and starts ringing; declining advanced `db.clock` by 10 minutes per retry (one ring since decision 37, so a decline now ends the slot). All five screens poll `/api/clock` every 2 seconds so every role sees the same time.

## 2. Atomic JSON file store instead of SQLite
- **Context:** Native addons such as `better-sqlite3` are disallowed and fail inside slim containers without build toolchains.
- **Decision:** `server/store.js` persists the entire state in `data/db.json` using write-to-temp-and-rename (`db.json.tmp` -> `db.json`), seeded automatically on first boot and mounted as a named Docker volume at `/app/data`.

## 3. Self-hosted Noto Sans copied at install and start
- **Context:** Indic scripts (Telugu, Devanagari, Tamil) render inconsistently across minimal OSes, and offline runs cannot depend on Google Fonts CDNs.
- **Decision:** Install `@fontsource/noto-sans`, `@fontsource/noto-sans-telugu`, `@fontsource/noto-sans-devanagari`, and `@fontsource/noto-sans-tamil` (weights 400, 500, 700) and copy the `.woff2` files into `public/fonts` via `scripts/copy-assets.js` on `postinstall`, `npm start`, and `docker build`.

## 4. Audio fallback discovery without 404 console noise
- **Context:** Browsers on macOS/Linux often lack built-in `te-IN` or `ta-IN` `speechSynthesis` voices, and pre-recorded human `.mp3` clips are optional until a native speaker records them.
- **Decision:** `/api/config` inspects `public/audio/{lang}/*.mp3` at request time and tells the client which `lineId` clips exist on disk. When neither a browser voice nor `SARVAM_API_KEY` nor an `.mp3` clip is present, `public/js/voice.js` displays the native and English text on the phone screen for its natural reading duration without requesting missing files or logging 404 errors.

## 5. Typed reply and sample chips alongside browser speech recognition
- **Context:** `webkitSpeechRecognition` works in Google Chrome with a working microphone over `localhost` or `HTTPS`, whereas automated tests, non-Chrome browsers, or quiet review rooms may not have mic input.
- **Decision:** Keep Chrome voice input automatic during active call turns (never listening while Care Taker is speaking), and also expose a **Reply without a microphone** card with a text input and per-language sample chips that hit the exact same `/api/calls/:id/reply` state machine.

## 6. Read-back confirmation required for keypad `1` as well as spoken `"yes"`
- **Context:** Hard rule 4 states nothing is logged as `taken` without a spoken or pressed yes.
- **Decision:** Pressing `1` during the initial `ask` or `keypad` stage still triggers the `readback` prompt (`"You took your {slot} tablets at {time}. Is that right? Say yes or press 1."`) and logs the dose only when confirmed at `stage === 'confirm'`.

## 7. Seeded privacy states for Family view
- **Context:** The Family screen must only show records when `"Share with family"` is enabled, and reviewers need to see both the shared report and the locked state immediately.
- **Decision:** Seed `Lakshmi Devi` and `Meena` with `shareWithFamily: true` and `Arjun` with `shareWithFamily: false`, with a live checkbox on the Nurse board (`PATCH /api/patients/:id`) to toggle sharing at any time.

## 8. `optOut` flag classification
- **Context:** Saying `"stop calls"` or pressing `9` must cancel future slots and flag the care team, while the Nurse board sorts four flag categories (`Urgent`, `Stopped early`, `Not reachable`, `Missed`).
- **Decision:** Record `optOut` under `type: 'stoppedEarly'` with `intent: 'optOut'` and `reason: 'Asked to stop the calls'` so it surfaces immediately right below `Urgent` on the Nurse board without inventing a fifth status color token.

## 9. Non-root Docker image with Node `fetch` healthcheck
- **Context:** `node:20-slim` does not ship with `curl` or `wget`.
- **Decision:** Use Node's built-in `fetch` in `Dockerfile` `HEALTHCHECK` against `http://127.0.0.1:3000/healthz`, run the server as the unprivileged `node` user with `/app/data` pre-owned by `node:node`, and handle `SIGINT`/`SIGTERM` in `server/index.js` so `docker compose down` exits immediately.

## 10. Product website, 3-track tour, and dual-persona mobile prototype in plain ES modules
- **Context:** Judges, clinicians, and first-time visitors benefit from a clear landing page, an interactive product tour for both patients and doctors, and a mobile app walkthrough (onboarding, login, setup, and live tabs) without adding a frontend build step or external auth dependencies.
- **Decision:** Add `#home` (`public/js/screens/home.js`), `#tour` (`public/js/screens/tour.js`), and `#mobile` (`public/js/screens/mobile.js`) on the same token-only `ct-` design system while keeping all five role screens (`#desk`, `#nurse`, `#phone`, `#family`, `#doctor`) one click away in the top bar. Mobile sign-in uses clearly labelled sample codes (`4210` for patients, `1204` for clinicians) so zero SMS keys are needed.

## 11. Navbar as a grid with one, two or three rows
- **Context:** Every label in the top bar must stay on one line (brand, product tabs, role screens, the clock with time and date, the Call button).
- **Decision:** The pill is a CSS grid: one row from 1360px, two rows (role screens below) from 900px, three rows on phones with the role screens as a swipe row. Labels use `white-space: nowrap`; nothing is hidden. Below 900px the bar scrolls away instead of staying pinned, so it does not cover a third of a phone screen. The scroll progress line and the rail fill use CSS scroll timelines instead of inline styles (rule 7); browsers without them show a static line.

## 12. Hero headline on one line
- **Context:** "Don't type, just speak. Don't miss, just answer." must never break inside a sentence.
- **Decision:** Both sentences share one line from 1100px. Below that each sentence keeps its own single line. The serif face (Newsreader) is self-hosted like Noto Sans so the headline looks the same offline.

## 13. Voice to report ribbon rebuilt
- **Context:** The landing page should show a reply turning into a report: words appear, then processing, then the clean report on the right, then the report in Care Taker.
- **Superseded on 28 Nov by the hero call (below).** `public/js/voice-ribbon.js` ran four example calls (Telugu, Hindi, Tamil, English and Hindi). Each word of the spoken reply appears along the left curve, the pill listens then processes, the report writes itself onto the dark band, and a Care Taker report card fills in. Each example follows the real rules (unwell outranks taken, nothing logged without a yes). Under 900px the same steps stack vertically. Under reduced motion the final state is shown with no animation, and a Pause button stops the loop.

## 14. Step 04 scroll animation and smooth scrolling
- **Context:** The numbered rows from step 04 of the earlier portfolio site were missing.
- **Decision:** `public/js/motion.js` adds the same system to every screen: blocks rise 24px over 0.4s, rows in a numbered index rise 18px over 0.35s, 60ms apart, starting when their top reaches 85% of the viewport. Lenis gives smooth wheel scrolling and is copied from `node_modules` into `public/vendor` by `scripts/copy-assets.js` (no CDN, works offline). Reduced motion turns all of it off.

## 15. Health devices
- **Context:** Patients may own blood pressure monitors, glucose meters, smartwatches (Apple Watch, Android watches) and smart rings. Their readings (steps, active and total calories, heart rate, sleep, oxygen, blood pressure, sugar) should sit next to the dose record and give useful feedback.
- **Decision:**
  - Blood pressure monitors, glucose meters and heart rate straps that use the standard Bluetooth health services (0x1810, 0x1808, 0x180D) pair for real in Chrome through Web Bluetooth (`public/js/ble.js`, decoders unit-tested).
  - Watches and rings do not share steps or sleep over standard Bluetooth. They reach a phone's health app (Apple Health or Health Connect), so a real link needs the Care Taker phone app. The prototype offers clearly labelled sample devices instead. Any watch, band or ring that writes to those health apps would work the same way.
  - Readings can also be said or typed ("BP 130 by 85", "sugar 145 after food", Hindi and Telugu words for BP and sugar are understood).
  - The doctor sets alert ranges per patient. A reading outside a range raises a "Reading to review" flag, sorted right after Urgent. One open flag per reading type is kept up to date instead of stacking duplicates.
  - Feedback is factual only (steps against the doctor's goal, averages, sleep, last readings against ranges). A test checks it never contains advice words. Out-of-range lines always say a nurse will look at it.

## 16. Sample data notice moved from the top strip to the footer and hero
- **Context:** The owner asked to remove the top "Sample data. Not medical advice." strip. The brief and CLAUDE.md rule 6 require the notice on every screen.
- **Decision:** The strip is gone. The exact sentence stays visible on every page in the footer, and under the home hero buttons. CLAUDE.md rule 6 now says where it lives. The check script still verifies the sentence on every HTML page.

## 17. Top bar: Features menu, no clock, no scroll line
- **Context:** The five role screens crowded the bar, and the owner asked for them under Features, without the clock or the line under the bar.
- **Decision:** Overview, Features (a menu with the five roles and Health devices, one line each), Tour, Mobile app, Devices, and Call. The menu opens on click and on hover, closes on Escape or an outside click, and returns focus. Under 900px the links fold into a Menu panel. The simulated clock now shows on the role screens, where it matters, above each page title.

## 18. Tagline
- **Context:** "Don't type, just speak. Don't miss, just answer." described voice input in general, not this product.
- **Decision:** "Just answer the call. Every dose, confirmed." The patient's only job is to answer; Care Taker's promise is that every dose is confirmed before it counts. Sub line: "In your language, by voice or keypad, on any phone."

## 19. Logo
- **Decision:** A phone outline with a heart inside, and two voice waves in marigold. Inline SVG so its colours come from the tokens. Used in the top bar, footer, legal pages and favicon.

## 20. Pinned scroll stories instead of a scroll library
- **Context:** The owner wanted sections that stay on screen while their steps advance with the scroll, like their portfolio. The portfolio's own page names GSAP scroll choreography, but its source could not be read from here.
- **Decision:** `public/js/story.js` pins a section with CSS sticky and moves one step per slice of scroll (the same pin-and-scrub idea as GSAP ScrollTrigger), on top of the portfolio's smooth scroll and reveal timings already in `motion.js`. No extra library. Under 900px, or with reduced motion, the steps stack and play as they scroll in. If the owner shares the portfolio source, the exact GSAP timings can be matched.

## 21. Ten Indian languages, detection and switching
- **Context:** Patients should not be limited to four languages; they should pick from a list or just speak.
- **Decision:** Added Kannada, Malayalam, Bengali, Marathi, Gujarati, Punjabi and Odia, each with every call line, reply keywords in native script and romanised form, number words, app wording and tests, all marked not yet reviewed by a native speaker. Detection uses a named language first, then the script, then romanised words; Devanagari is split between Hindi and Marathi by their keywords. English alone never moves a call away from an Indian language. Browser speech recognition needs a language set in advance, so without a Sarvam key "detect from voice" listens for the name of the language; with the key, Sarvam detects it from the audio.
- **Fonts:** Noto Sans Gujarati, Gurmukhi and Oriya were added to `--font-sans` in `tokens.css` so the new scripts render. This is the only change to the given token values.

## 22. The mobile app on a real phone
- **Decision:** Under 560px the mobile app prototype drops its phone bezel and fills the screen, with the tab bar pinned to the bottom, so on a phone it looks like the app itself rather than a phone inside a phone.

## 23. Footer signature: from a spoken reply to a check-in
- **Context:** The owner sketched the closing animation: words flow into the phone, the Care Taker wordmark turns into dots that become the phone's input, the heart becomes Recorded and a tick, the label becomes Check in, the phone moves across Check in, and the logo returns.
- **Decision:** Built as `public/js/signature.js` with CSS. A small timer sets `data-phase` and the CSS does the motion, following the motion rules in the design skill: transform and opacity first (clip-path for the letters the phone covers), strong ease-out for things that appear and ease-in-out for the phone's move, 40ms letter stagger, nothing from scale 0. It only runs while the footer is visible, and reduced motion keeps the static logo. Motion curves were added to `tokens.css` as `--ease-out` and `--ease-in-out`.

## 24. Working method: plan first, subagents, project agents, pass or fail
- **Context:** The owner asked for four habits on every task: plan mode first, subagents for parallel jobs, reusable agents saved in the repo, and a test that returns pass or fail so mistakes are fixed before they reach the owner.
- **Decision:** `.claude/settings.json` starts sessions in plan mode. Four agents live in `.claude/agents/` (ui-verifier, intent-tester, language-builder, submission-checker). `npm run smoke` starts the app and checks every page, asset and browser module, the notice, "key not set", and that a dose is logged only after a yes; it exits 1 on any failure. The three commands run locally before every push, and CI runs them again with the Docker start (decision 34). CLAUDE.md lists the habits under "How to work".


## 25. Second design round: readings of the owner's notes
- **Context:** The owner asked for a hero shift, a doctor prescription animation, images of elderly people and grandchildren, emoji role cards with states, "an overlay with votes on the phone", per-role How it works screens with a navbar step line, a languages circle, one widget concept, a guided tour like a reference screenshot, a new footer loop and a name label.
- **Decision:**
  - "Overlay with votes" is read as a voice-wave overlay on the phone while the patient speaks.
  - "Stock skeleton images" and photos: stock photo sites cannot be reached from the build environment, so the doctor and the people strip are our own line-art SVG. `public/img/README.md` lists the photo for each slot; a photo dropped into `public/img/photos/` and listed in `manifest.json` replaces its drawing with no code change.
  - The widget concept is the Care card (`ct-care-card`), titled with the screen it lands on ("Nurse board", "Doctor review", "Family view"), with a fixed list of seven states. See DESIGN.md.
  - The navbar step line is hidden under 900px: the steps stack there as "n of 4" sections, and the four labels do not fit at 360px.
  - The language ring settles once and stays still. A long idle sway would need a pause control under WCAG 2.2.2.
  - Health feedback is translated into all 11 languages; clinician screens stay English. Every translation still needs a native speaker: `docs/LANGUAGE_REVIEW.md` (made by `npm run review-sheet`) is the sheet for that.
- **Consequence:** Translations and the new copy are marked unreviewed until a native speaker ticks them.

## 26. No CI pipeline (superseded by 34)
- **Context:** The owner asked to remove the GitHub Actions pipeline as not needed.
- **Decision:** `.github/workflows/ci.yml` is deleted. `npm test`, `npm run check` and `npm run smoke` run locally before every push, as CLAUDE.md already requires.

## 27. Vercel Mumbai (`bom1`) region, parallel fetches, and synchronous skeletons
- **Context:** On the deployed Vercel site, serverless functions defaulted to `iad1` (Washington) while traffic arrived at `bom1` (Mumbai), adding ~300ms per `/api/*` request. Sequential waterfall fetches in `family.js` and `doctor.js` left card bodies empty for nearly a second on first load.
- **Decision:** Added `vercel.json` pinning `"regions": ["bom1"]`, parallelised `/api/report/:id` and `/api/health/:id` in `family.js` (using `lang` from `/api/patients`) and per-patient health fetches in `doctor.js`, and added synchronous `ct-skeleton` placeholders (`aria-busy="true"`) plus `ct-error-box` with a `Retry` button across `#nurse`, `#family`, `#doctor`, `#desk`, and `#devices`.

## 28. Unmistakable read-back confirmation (`ct-dose-chip`) and confirm chime
- **Context:** When a patient replies `"వేసుకున్నాను"` (`taken`), `#ph-heard` shows `Heard: వేసుకున్నాను -> Taken` while Care Taker asks the read-back question. A judge or patient glancing at the phone needed an unmistakable visual distinction between "heard taken, waiting for your yes" and "confirmed and logged".
- **Decision:** Added `doseChipState(call)` and `renderDoseChip(call, { animate })` in `public/js/screens/phone.js` (and reused it in `mobile.js`, `tour.js`, and `hero-call.js`). During `stage === 'confirm'` (or `keypad` with `pendingTaken`), `#ph-chip` renders a marigold pending chip (`Waiting for your yes` / `Waiting for key 1`). Only when `status === 'ended' && outcome === 'taken'` does it become a green `Taken` chip with a 240ms stroke-drawn checkmark and a soft two-note Web Audio chime (`playConfirmTone`), while `#ph-state` (`role="status"`) announces `"Dose confirmed and logged"` once.

## 29. Family `todaySummary`, printable weekly reports (`print.css`), and clinician triage sorting
- **Context:** Distant family members need one sentence at the top telling them whether today's doses were confirmed, and both family and doctors need a clean one-page summary they can print or save as PDF. Nurses need to see how long a flagged patient has waited and call them in one tap; doctors need courses sorted by clinical urgency with the patient's own words right in the table.
- **Decision:** Extended `server/report.js` with `todaySummary: { due, confirmed, lastTakenAt }` and rendered `#fa-today-summary` at the top of `#family`. Added **Print or save this week** buttons on `#family` and `#doctor` backed by `public/css/print.css`. Added `waitLabel(createdAt)` and `tel:` call links on `#nurse` open flags, and sorted `#doctor` course rows by `stopped > confirmedPct > name` with `latestQuote` rendered inline.

## 30. Font preloading and Indic `unicode-range` descriptors
- **Context:** Above-the-fold Latin copy on `#home` uses Noto Sans (400, 700) and Newsreader (400 normal and italic), while Indic `.woff2` files should only download when their script codepoints appear on screen.
- **Decision:** Added `<link rel="preload" as="font" type="font/woff2" crossorigin>` for those four Latin font files in `public/index.html` and updated `scripts/copy-assets.js` to emit `unicode-range` on every Indic `@font-face` rule in `public/css/fonts.css`.

## 31. Universal Docker Compose environment block
- **Context:** `env_file` with `required: false` in `docker-compose.yml` requires Docker Compose 2.24.0+, causing older `docker compose` installations to reject the file when `.env` is absent.
- **Decision:** Replaced `env_file` with an `environment:` block using `${VAR:-}` empty defaults for all 11 optional variables so `docker compose up` works on every Compose version with no `.env` file.

## 32. Device frames fit the pinned screen, borderless Care cards, original footer loop, no swap on refresh
- **Context:** The owner reported four regressions from the illustration pass: the How it works phone ran past the dark band (a fixed 9:19.5 phone was 607px tall, so its bottom sat 140 to 160px below the screen at 1180x740, 1366x768 and 1534x894), Care cards had borders, the footer loop had been replaced by an SVG, and refreshing showed the old drawings and footer first and then swapped in the new art 300 to 500ms later.
- **Decision:** Phone and tablet frames in the pinned story take their height from the space under the step line (phone `clamp(26rem, calc(100vh - 17rem), 32rem)`, short screens scale the phone screen to 0.94); Care cards drop border and shadow but keep the emoji, name, line and state chip; the coded `ct-sig` footer loop is restored and `footer-loop.svg` removed; the doctor and people art is set in the same task as the markup (no manifest fetch or HEAD requests), and the hero doctor art is preloaded.
- **Checks:** `ui-check` group 9 measures every How it works step at 1024x700, 1180x740, 1366x768, 1534x894 and 1920x1080 (frame inside the screen, no Care card clipped); `tests/repo-rules.test.js` guards the footer, the synchronous art and the borderless card.


## 33. Real handsets, a floating tour card, scroll memory and seamless home sections
- **Context:** Owner review on 28 Nov: the Patient phone grew with every line and its keypad fell below the fold, only keys 1, 2, 3 and 9 existed, the poll rebuilt the reply chips every two seconds (hover and focus flickered), the tour card sat under a growing frame, "See how it works" landed 96px short of the pinned story, Back always went to the top, the mobile app frame was a box, section borders and pill labels broke the page into pieces, and the footer stroke flowed back into the phone.
- **Decision:** One shared handset (`js/handset.js`): a keypad phone or a smartphone to match the patient, all 12 keys plus answer and decline, a fixed body with the transcript scrolling inside; unused keys explain themselves instead of calling the server; the poll only rewrites parts that changed. What Care Taker heard and the dose chip moved beside the phone. The tour preview keeps one height and its card floats beside the highlighted element (a bottom sheet on phones). Pinned stories are reached at their exact top. Each history entry carries an id in `history.state` and its scroll position is kept in `sessionStorage`: Back and refresh return to the same spot, a new link starts at the top (this replaces the "refresh goes to the top" rule from the previous round, which the owner reversed). Home sections are one-screen frames with no borders, white ones fading in from the cream; section labels are small headings, never pills. Care cards are named after the screen they land on (Nurse board, Doctor review, Family view). The footer stroke now carries on to the right, out past the edge, so the whole signature moves one way.
- **Checks:** `ui-check` group 10 now asserts refresh and Back return to the same section and a new screen starts at the top; groups 3, 4 and 8 run the call through the new handset.

## 34. CI is back, to prove the Docker start
- **Context:** The submission review needs proof that `docker compose up` starts on a fresh clone. The last CI runs (#17 to #19) failed: at start, `server/index.js` re-copied fonts into `public/`, which the image's `node` user cannot write, so the container exited with EACCES.
- **Decision:** The start-up copy is wrapped in try/catch (the build already copied the assets). `.github/workflows/ci.yml` is restored: `npm run check` (tests included), `npm run smoke`, then `docker compose up`, `/healthz` and the main page, with the container logs printed on failure. Reproduced and verified locally with the same image running as `node`.
- **Checks:** `tests/repo-rules.test.js` asserts the guarded start-up copy.

## 35. Real time, automatic call-backs, the patient's own phone and streaming dictation
- **Context:** Owner test on 12 Dec: a patient saved as a smartphone showed a keypad phone, the desk Dictate button stopped at the first pause and lost long sentences, the call-language Detect button was unreliable, "call me in 5 minutes" became 10 minutes, and the clock showed 8:30 pm when the laptop showed another time, so a call-back could not be waited for.
- **Decision:** The clock is the time now in IST by default (`CLOCK_MODE=real`); `CLOCK_MODE=simulated` brings back the 8:55 am demo clock that only moves with the calls, and the tests run on it. On real time, Next slot rings the next dose at once without moving the clock, and a call-back the patient asked for rings by itself when it falls due: any open Care Taker page asks `POST /api/callbacks/run` every 5 seconds (the hosted app has no long-running process). Only an asked-for call-back rings by itself, never a dose time, and never after "stop calls" or during another call. A call-back of a real phone call rings the real phone again when real calls are set up; otherwise the page phone rings, with a note. A refused call-back stays postponed and is not retried. "Call later" accepts 1 to 90 minutes. The patient phone shows the patient's saved phone type and the toggle beside it saves a new one (`PATCH /api/patients/:id`), instead of one browser-wide choice that applied to every patient. The desk drops the call-language Detect button, pre-fills a sample phone number (real calls ring only the one number verified in Twilio), and dictation keeps listening through pauses, writes the words into the box as they are spoken, stops 2.5 seconds after the last word (or on a second tap), then fills the form. A course preview shows the amount each time, the dose times, each day of the course and the last day it stops.
- **Checks:** `tests/real-time.test.js` (clock, call-back after 61 seconds, blocks, real and refused call-backs, migration, simulated mode); `tests/api.test.js` (phone type kept and changed); `tests/intents.acceptance.test.js` (1 minute kept, number words); `call-suite` checks the saved phone type survives a reload; `ui-check` picks the smartphone where it needs one.

## 36. The default phone number is a host setting, and every list updates by itself
- **Context:** The owner asked for their own number as the default for every patient, and for new patients to appear on every screen without a reload. The repository is public, so a real number in the code would be public for good. The nurse board and desk updated, but the patient dropdowns on the patient phone, family, doctor and health devices pages did not: they skipped updating while they had focus, and a dropdown keeps focus after a choice is made from it. The doctor's ranges dropdown was filled only once.
- **Decision:** `DESK_PHONE`, set in the host's settings, is the number the desk fills in and the patient app uses, and the sample patients get it on Reset; without it, sample numbers are used. `/api/config` passes it on only when it is a plain phone number. One helper (`fillSelect` in `lib.js`) keeps every patient dropdown in step on each 2-second refresh: options are rewritten only when the list changed, focus or not, and the chosen patient stays chosen.
- **Checks:** `tests/api.test.js` (DESK_PHONE passed on, junk refused, sample patients take it); a browser check with every screen open adds a patient at the desk and sees it on the nurse board, the patient phone, family, doctor (table and dropdown), health devices and the patient app, with focused dropdowns and earlier choices kept.

## 37. One ring, and the patient's record is the only source of language and phone type
- **Context:** The owner asked for one ring instead of three. A real phone call already rang once (no answer marks the dose missed at once); only the screen phone retried 3 times, 10 minutes apart. Separately, a browser check found four phone page glitches: every handset screen showed at once before the first data, the Smartphone/Keypad toggle flipped back when a slow poll landed after a click, the page kept its own per-patient language in the browser and pushed it back over the Hospital desk, and "two tablets vesukunna by mistake" was logged as taken.
- **Decision:** `MAX_RINGS = 1`: a decline or no answer misses the dose, flags it ("Declined, rang once") and logs nothing. Ring counters ("Ring 1 of 1") are hidden while `maxRings` is 1; raising it brings the retries and counters back. The phone stays hidden (`aria-busy`) until the patient is loaded; every save bumps a write counter so a poll begun before it is thrown away; the browser copy of the language is gone, so the patient's record decides. Added English and Telugu double dose, opt out, not taken and not eaten words; not "will answer", which would turn "the nurse will answer" into someone else speaking.
- **Trade-off:** One ring means a patient who misses the call by a minute is a missed dose and a nurse flag, and two in a row raise Not reachable sooner. "Two tablets" is a double dose even when two tablets is the prescribed dose: a false alarm to the nurse, never a false taken.
- **Checks:** `tests/flow.test.js` (one ring misses, flags, logs nothing), `tests/accuracy/phrases.js` (12 code-mixed phrases, 112/112), `scripts/call-suite.js` (decline is a missed call, a desk language change is followed).


## 38. A call can move to another language; the patient's record moves on the second reply
- **Context:** The owner asked whether a patient who starts in English and steps out can go on in Hindi on a real Twilio call. Twilio sets the recognizer language per `<Gather>`, before the patient speaks, so an English call heard Hindi with an English recognizer: Hinglish got through, plain Hindi often did not.
- **Decision:** English calls listen with Deepgram Nova-3 `language="multi"` (English and Hindi in one recognizer, Twilio's Gather 2.0). Hindi and Telugu keep Twilio's default recognizer, which works on live calls. When a reply is in another language the call moves at once (`call.lang`), and the TwiML, audio and phone page follow the call. The patient's own language changes only when they name it, or answer in it a second time. "Outside" phrases ("I am outside", "main bahar hoon") ask when to call back.
- **Trade-off:** English calls lose live grey captions (Twilio promises partial results only from its default recognizer). A switch back to English needs the patient to name it, since English words inside an Indian language are normal. Telugu, Tamil and the others are not in Nova-3's code-switching list, so English to Telugu still relies on words and script.
- **Checks:** `tests/phone-voice.test.js` (English call TwiML, Hindi reply moves the call and asks when, record saved on the second reply, naming saves at once), `tests/langdetect.test.js`, `tests/intents.{en,hi}.test.js`.


## 39. A time said in English inside another language is the time used
- **Context:** On a real Hindi call the patient said "after 2 minutes". Twilio's hi-IN recognizer wrote it in Devanagari ("आफ्टर 2 मिनिट्स"). No rule knew मिनिट्स, the reply was unclear twice, and the call fell back to the 30 minute example. A check across languages found the same gap for a small number with the language's own word ("2 মিনিট", "1 ঘণ্টা", "2 ನಿಮಿಷ") in eight languages: the reply was a later, but with no time heard.
- **Decision:** Minute and hour words now include each language's own word and the English word as each script writes it (मिनिट, ऑवर, మినిట్స్, மினிட்ஸ், ಮಿನಿಟ್ಸ್, ...). A number with a unit is a later even with no other keyword, unless it is a time past ("2 minutes ago", "पहले"). English number words in Devanagari and Telugu ("टू मिनिट्स") live in `unitNumbers` and count only right before a unit, so "अटेन्ड" is not ten. At "when are you free" the model may now give the minutes the words did not, and only that: never a yes, a no or a taken.
- **Trade-off:** A bare small number ("आफ्टर 2") with no unit is still not a time: the call asks again rather than guessing. Spellings outside the list still depend on the model.
- **Checks:** `tests/time-loanwords.test.js` (28 phrases in 11 languages, the real call replayed: 2 minutes, not 30; the model gives minutes only).


## 40. English said on an Indian-language call is read as English, and answered in English
- **Context:** On a real Hindi call the patient spoke English; Twilio's hi-IN recognizer wrote it in Devanagari ("नो आई एम योर ब्रदर अर्जुन वेंट आउटसाइड", "आफ्टर 2 मिनिट्स"). No rule knew those words, so the replies were unclear and the call went on in Hindi. The owner asked that English be answered in English, Hindi in Hindi, and mixed replies handled as said, for Telugu and Tamil too, with no extra prompts.
- **Decision:** Each language file lists English words as its recognizer writes them (`englishWords`: आफ्टर, మినిట్స్, ஓகே ...). Every reply is read twice, as said and with those words written back in English; the reading with the more important intent wins, so a problem said in either is never lost and "not taken" still beats "taken". A reply said in English (two English words or more, one of them grammar such as "I", "am", "after", and three in four words English) moves the call to English at once, with no announcement. Mixed replies ("बाद में कॉल करो इन 2 मिनिट्स", "nenu outside unnanu") keep the call's language, and "OK", "yes", "busy", "call" alone never move it. English is for this call only: the patient's record changes to English only when they ask for it by name. A caller moved into English is still heard with their own language's recognizer, which writes English in its script and still hears them if they move back; an English recognizer cannot hear Telugu or Tamil. A minute or hour word in a time past ("took it 10 minutes ago", "10 मिनट पहले") is no longer a "later".
- **Trade-off:** A word list misses spellings it does not have; the model still reads those at the questions where it is used. "I was outside" stays unclear on purpose: it is asked again, now in English, rather than guessed as busy. Kannada, Malayalam, Bengali, Gujarati, Punjabi and Odia have a shorter list than Hindi, Telugu and Tamil, whose recognizers are the ones that write English in script on live calls.
- **Checks:** `tests/english-mix.test.js` (the real call, 16 code-mixed readings, 15 English or not decisions, call language and recognizer per turn, nothing logged from a Devanagari "yes" alone), `tests/accuracy/phrases.js` (120/120).


## 41. A weekly tablet count, checked against the doses logged
- **Context:** A dose is "taken (self reported)": nobody sees it. The owner asked for a check that keeps trust: now and then ask how many tablets are left, and if the count does not fit, say so gently and ask when.
- **Decision:** About once a week (day 8 on, then 7 days after the last count; or on the next call when the nurse sets `countAsk: 'next'`), after a dose is confirmed and logged, the call asks "How many {medicine} tablets do you have left?". Tablets given are the full course (`days x slots x tablets`) unless `dispensed` is set. Doses not logged as taken may or may not have been taken, so the expected count is a range. More left than the range: "By our count, N doses may have been missed. Do you remember when?", and the answer goes to the nurse with the numbers. Fewer than the range (extra doses, lost or shared tablets): the nurse is told and the patient is not questioned. No number or "I don't know": left there, no flag. Never on a keypad call.
- **Trade-off:** "May have been missed", never "you missed": counts are often wrong (a spare strip, a dropped tablet, a slip in counting), and an accusation costs more trust than it gains. The count never changes a log: a hang-up, key 3 or key 9 after the dose keeps it logged, and the nurse decides. One more question makes those calls a few seconds longer. Numbers are read from digits in every script, number words 0 to 20 and the tens in all 11 languages, "forty five" style pairs, and English number words in script; other spoken forms (Malayalam "മുപ്പത്തഞ്ച്") rely on the recognizer writing digits.
- **Checks:** `tests/tablet-count.test.js` (fits, more, fewer, unsure, above what was given, Telugu, Tamil and English numbers, hang-up and key 3 keep the dose, not asked early or on the keypad, 24 count readings).


## 42. The nurse sets the tablets given and asks for a count; a count that does not fit is the nurse's to raise
- **Context:** The owner asked for nurse controls for the tablets given and for asking the count on the next call, and for the count flag to give the nurse words to use: "As per calculation, you missed one." They also said the Call button took about two seconds to show the phone.
- **Decision:** The nurse board has a Tablet counts card: Tablets given per prescription (1 to 1000, or back to the full course), the last count, and "Ask the count" on the next call (`PATCH /api/prescriptions/:id` with `tabletsGiven`, `countNext`). A count that does not fit is its own flag, Tablet count, just before Missed in the board's order, with the numbers and an "On the call back" line: "As per our calculation, you missed one dose. Can you tell me when?" (fewer left: "Did you take any extra?"; more than given: "Can you count them with me?"). The call keeps its own softer wording ("may have been missed"); only the nurse says "you missed", because only the nurse can hear the answer and judge it. The Call screen now draws the handset at once in the shape it had last time, loads the shared config, the patients and the last patient's call in one round trip instead of four in a row, and the shared config is warmed once the first screen is up. A failed config load is no longer kept, so the next screen tries again.
- **Trade-off:** "You missed" is the owner's wording and can be wrong (a spare strip, a counting slip); the nurse reads the numbers above it before saying it. A first ever visit to the Call screen still waits one round trip more for the patient's last call, since no patient is remembered yet. Each request to the live site takes about 0.6 s from the hosting region; moving the functions nearer India would help more, but only next to the database region, so it is left for a measured change.
- **Checks:** `tests/tablet-count-api.test.js` (defaults, set and reset, bad values and unknown prescription, ask on next call, flag label and order), `tests/tablet-count.test.js` (flag type, numbers, the patient's words for when, the nurse's line), Playwright on the nurse board at 360, 768, 1024 and 1280 (no overflow, values kept after reload, focus ring), Call screen with 0.6 s per request: about 0.75 s to data on a return visit, was about 2 s.


## 43. The nurse's count line says "may have been missed"; the functions move next to the store
- **Context:** The owner asked for the nurse's line to say "may have been missed" (it said "you missed", decision 42), and for less lag between a patient's reply and the call's answer on real calls. The Vercel logs of a live Telugu call showed about 0.3 s before a webhook even reached the call logic, and 0.5 s before the reply was worked out, before any voice was made. The cause: the functions ran in Mumbai (`bom1`, decision 27, set before the shared store existed) while the shared store (Upstash) is in Washington (`iad1`), and every request makes two or three store round trips of about 0.2 s each. Twilio's call servers are in the US (us1) too, so every webhook and every audio fetch also crossed the world twice.
- **Decision:** The nurse's line is "As per our calculation, one dose may have been missed. Can you tell me when?" The functions run in `iad1`, next to the store and Twilio. Each spoken line has its own address made from its words and voice (`/api/twilio/line/{key}.mp3`, signed), served without loading the call state and marked to be kept for a year, so Twilio and the CDN fetch a line once and play it at once after that. The model that reads unclear or long replies now has 2.5 s in total on a live call (`LLM_LIVE_BUDGET_MS`), not 4 s for each model in turn (up to 8 s of silence with two keys), and Gemini is asked with thinking off (`GEMINI_THINKING`), since picking one label needs none; a model that refuses that setting is asked again plainly.
- **Trade-off:** Pages opened in India now reach the US once per request (about 0.2 s), which is less than the two or three store round trips each request made before. A line never said before still waits for the voice service, a little longer from the US. A reply the model would have read after 2.5 s is decided by the keyword rules alone, so it may be asked again; the model never decides a "taken" either way. Moving the store to India instead would need a new database and would still leave Twilio in the US.
- **Checks:** `tests/phone-voice.test.js` (line addresses, same address on the next call, cache header, token per line), `tests/model-reading.test.js` (2.5 s budget, no second model when no time is left, thinking off and the plain retry), `tests/tablet-count.test.js` (the nurse's new line), `tests/repo-rules.test.js` (region).


## 44. A photographed sheet makes drafts; a nurse's tick starts the calls
- **Context:** The owner asked for the nurse to photograph the discharge sheet with a phone, for Sarvam OCR and then Gemini to read it, with ChatGPT as a backup, and for anything unclear to be shown to the nurse with what it means and a prompt to confirm.
- **Decision:** `server/adapters/vision.js` reads in steps: Sarvam Document AI for the text, then Gemini with the photo and that text, then ChatGPT. Each line gets the 13 schema fields, a plain-words meaning and the fields the reader was unsure of. `POST /api/prescriptions/scan` with `all: true` makes one `draft_unverified` prescription per medicine with set times; as-needed medicines stay on the scan and get no calls. `POST /api/verify/:id` refuses a draft with an unclear field, a high-risk medicine or a confidence under 0.85 unless the nurse sends `ack: true`, and logs each correction.
- **Trade-off:** A reader that is down costs the nurse some typing, never a wrong call: a real photo that could not be read is reported as unread, not replaced by a sample. Three calls in a row can take up to 20 seconds, so each has its own time limit.
- **Checks:** `tests/lens-vision.test.js` (drafts and no slots before the tick, refusal without `ack`, corrections kept, photo deleted after the last line, bad edits refused), `tests/vision-triage.test.js` (the 13 fields, unchanged).

## 44a. A photo is kept apart from the state
- **Context:** On the hosted demo the state is one document, loaded and saved whole on every request. A photo inside it would travel with every call reply and push the document toward the shared store's request limit.
- **Decision:** `store.setPhoto`, `getPhoto` and `delPhoto` keep each photo as its own entry under a random key (Redis in shared mode, `data/photos` in file mode). The state holds only the key. A handler never deletes a photo itself: it lists keys in `req.dropPhotos` and they are deleted after the change is saved, so a change that runs twice cannot lose a photo that is still needed. The browser makes a photo small before sending it (1100 pixels on the long side). Photos expire after seven days.
- **Trade-off:** One photo is one request of at most about 900,000 characters. A photo whose change failed is left until it expires.
- **Checks:** `tests/lens-shared.test.js` (two instances: one key per photo, not inside the state, read on the other instance, deleted when checked and when a flag closes, none kept for a match).

## 45. Flags sorted by severity, closed with what was done
- **Context:** Flags were sorted by kind and newest first, and one tap closed them as "Called back". An urgent flag about chest pain sat level with one about dizziness.
- **Decision:** Open flags sort by severity (critical, high, medium, low), then kind, then the longest wait. The patient's words can raise an urgent flag to critical. `POST /api/flags/:id/close` takes an outcome from a fixed list; "No action needed" needs a reason; each close is added to the flag's audit list.
- **Trade-off:** The old one-tap close still works through the API and is recorded as "Called the patient", so nothing that called it breaks. The Nurse board always asks.
- **Checks:** `tests/lens-vision.test.js` (order, outcome needed, reason needed, old close).

## 46. Emergency words win over a yes, in any script
- **Context:** Testing found that "I cannot breathe" was read as unclear, the Telugu for it as "no", and that no emergency word in an Indian script ever raised a flag to critical: the pattern used `\b`, which only knows Latin letters.
- **Decision:** `intents.parse` checks a short list of emergency phrases (chest pain, cannot breathe, fainted, and their Hindi, Telugu, Tamil and Kannada forms, in script and in Latin letters) after the keyword rules. A hit makes the reply `unwell` unless it is already urgent. The severity pattern is split into a Latin one with word edges and an Indian-script one without.
- **Trade-off:** "I do not have chest pain" also goes to the nurse. A needless call back is the safe mistake; a negation test set per language is needed before that changes.
- **Checks:** `tests/lens-vision.test.js` (eight phrases in five languages, and that a plain yes stays a yes), all eleven language suites unchanged.

## 47. The Lens: the phone stands in for the glasses, and a photo never decides
- **Context:** Vision Hack track 1 asks for an assistant for smart glasses that sees, hears and remembers and works with no network. There is no glasses unit or SDK to build on yet. The owner asked for the patient to show a medicine to the camera and for it to be recorded as self reported, with the nurse told of anything worrying.
- **Decision:** `/lens` uses the phone's camera and microphone. A dose check-in there is the dose call itself (`POST /api/lens/checkin`, then the same reply route), so the same rules decide and the read-back yes is still needed. A pack shown to the camera has only its printed words read and compared with the verified prescription (`POST /api/lens/strip`): a match is written down as self reported, anything else is a flag with the photo. Nothing is worked out from colour or shape, and no result tells the patient what to do.
- **Trade-off:** A photo shows what is in the patient's hand, not that it was swallowed, and the record says so. A pack under a brand name the short list does not know goes to the nurse.
- **Checks:** `tests/lens-vision.test.js` (check-in logs only after the read-back, five match results, photo kept only with a flag and deleted on close, showing a pack never logs a dose).

## 48. With no network the phone keeps the questions and the answers
- **Context:** The track says the assistant has to keep working through the phone with no network.
- **Decision:** The Lens keeps a pack per patient on the phone (medicines, today's doses, the four questions, the words that mean "get a nurse"). A check-in with no network asks from the pack and keeps the answers; emergency words are understood on the phone and show Call the nurse desk and Call 108. `POST /api/lens/sync` runs kept answers through the same call flow, once per event id. A small service worker (`public/sw.js`, network first) lets the screen reload with no network.
- **Trade-off:** A kept "yes" is not a logged dose until it arrives and the rules have read it, and the screen says so. Browser speech recognition needs a network, so offline answers are taps or typing.
- **Checks:** `tests/lens-vision.test.js` (kept answers read by the same rules, a symptom never logged, sent twice counted once), and a browser run with the network switched off.


## 49. The reader works the way a careful person reads, and two readers are compared
- **Context:** Real sheets and packs arrived: printed letterheads with handwriting under them, dose marks with one stroke missing, a dose written over another, strips used, cut and torn, a box, three strips in one photo. One model asked once got most of it and was confidently wrong on the rest.
- **Decision:** `server/vision/protocol.js` tells a model to work in a fixed order: say what the photo is and what is wrong with it, copy what is written before reading it, start with the print, read handwriting a line at a time, check each name against known medicines and give the other names it could be, and say how sure it is of each field. The keys of the answer are in that order, so the model writes what it sees before it decides. For a sheet, Gemini and ChatGPT are both asked when both keys are set and `consensus.js` compares them line by line; for a pack the second is asked only when the first is unsure; a report is read once. `score.js` turns it into one figure from 0 to 100 in three bands, with the reasons in plain words.
- **Trade-off:** Two model calls for every sheet, and up to 30 seconds. Agreement is strict on purpose: a name one letter or one suffix apart counts as a disagreement, which means more lines for the nurse to look at and fewer wrong ones passed.
- **Checks:** `tests/vision-reader.test.js`, `tests/vision-live.test.js` (the services stubbed: what is sent, who is asked when, what happens when one is slow, wrong or refuses a setting), `npm run analyze`.

## 50. The reader never invents: what is missing stays missing
- **Context:** The first version filled gaps so a draft always looked complete: `1-0-1` for a line with no times, `mg` for a number with no unit, 5 for a line with no days. On the board those looked exactly like values read off the sheet.
- **Decision:** From a photo, a dose is only what the reader gave or a number with its unit; a line with no time of day keeps no meal slots; a line with no days carries `daysNeeded`. The board shows the field empty with the reason under it, the line is never scored Clear, and `POST /api/verify/:id` refuses until the nurse has chosen the times and entered the days. Entering them is kept as a change from nothing.
- **Trade-off:** More typing for the nurse on sloppy sheets. Typed entry at the desk keeps its visible default of 5 days, because the nurse sees and owns that number.
- **Checks:** `tests/sheets-api.test.js` (no times, no days, confirm-all stopped the same way), `tests/vision-reader.test.js` (never Clear with something missing).

## 51. The hospital a call names is the hospital on the prescription
- **Context:** The owner asked for it directly: a patient whose sheet is from Viswasa Hospital should hear "from Viswasa Hospital", and the name should follow the prescription.
- **Decision:** The letterhead is read with the sheet (hospital as printed, the same name in English letters, the doctor, the date, who it is written for). Each medicine keeps the hospital of its own sheet and its calls use it (`M.hospitalFor`); the newest checked sheet's hospital becomes the patient's. A name printed in an Indian script is said as printed in languages of that script and in English letters elsewhere. The desk shows the greeting before saving, and the nurse can correct the name on the board (`PATCH /api/scans/:id`, kept with who and when).
- **Trade-off:** A patient with sheets from two hospitals hears two names, one per medicine. That is the truth of their prescriptions.
- **Checks:** `tests/sheets-api.test.js` (the greeting, the script rule, the correction).

## 52. A pack is the product on the sheet, or it goes to the nurse
- **Context:** The first match rule was "the name on the sheet is somewhere on the pack and the first number fits". Trying to break it found that Telma H 40/12.5 passed for Telma 40, a combination passed for the single medicine, and Inderal LA for Inderal. It also found the opposite fault: Amoxiclav 625 against a pack printing 500 mg + 125 mg was called a different strength.
- **Decision:** `sameProduct` in `server/vision/pack.js`: where the medicine lists know both, the contents must be the same, and neither name may have a word the other lacks; a slow-release word the sheet did not ask for counts. A close relative is `name_differs`: an urgent flag, or a nurse's look when the lists say the contents are the same (Omlek RD SR for Omlek RD). A combination written as one number on the sheet matches the sum the pack prints. Several packs in one photo are each checked and make one flag. A photo nobody can read is first the patient's to take again.
- **Trade-off:** Some right packs now reach the nurse as a look (a brand whose printed name has one more word than the doctor wrote). A needless look is the safe mistake.
- **Checks:** `tests/vision-reader.test.js` (eight answers, every real pack that was photographed), `tests/lens-packs.test.js`.

## 53. Reports are kept as given, copied as printed, and never interpreted
- **Context:** The owner asked that lab reports and other papers be kept with the prescription, so the next doctor sees both.
- **Decision:** `POST /api/documents` keeps the file as it was given (PDF or photo, up to about 3 MB, 20 per patient, the same file once), reads the result rows off it and marks a row only when the report marks it or the value is plainly outside the range printed beside it. The state keeps the header, the counts and the rows outside range; every row is kept beside the file and fetched when the report is opened. `GET /api/visit/:patientId` puts one patient on one page for the doctor: checked medicines with the sheet each came from, the week, the latest readings and the reports. Reports are not shown in the family view.
- **Trade-off:** The app says "Above range" and "Below range" against the printed range and nothing more. A range written in words ("Deficient below 20") is not worked out.
- **Checks:** `tests/documents.test.js`, `tests/lens-shared.test.js` (the shared store).

## 54. What a patient sends from home is always checked, and cannot bury the board
- **Context:** A sheet photographed at the desk is in the nurse's hand. A sheet photographed at home is not, and its reading comes back through the patient's own phone. Trying to break it also found that tapping Send again made a new flag every time.
- **Decision:** Every line of a patient-sent sheet needs the nurse's tick whatever its score. The same photo sent again while the first is waiting is the same sheet. A patient may have three sheets waiting. The same pack shown again, or the same words said again, within ten minutes joins the flag already open. A patient's own photo is never given a sample reading: with no reader it goes to the nurse as a photo.
- **Trade-off:** A fourth sheet is refused in plain words until the nurse has looked at one.
- **Checks:** `tests/sheets-api.test.js`, `tests/lens-packs.test.js`.

## 55. The footer, the notice and the imitation notifications leave the work screens
- **Context:** The owner asked for the footer card, the "Sample data" pill and the notice to be removed from every work screen (they are on the landing page), and for the phone-screen notification cards to go.
- **Decision:** The footer shows on the Overview page only. The Patient phone's lock screen is the time and the date; after a missed call or a call that needs a nurse, one plain line says so. `scripts/ui-check.js` now fails if a work screen repeats the footer, and `scripts/call-suite.js` if the lock screen shows a notification card.
- **Trade-off:** This changes rule 6 in `CLAUDE.md`. The notice stays on the landing page, the policy pages, the 404 page, the no-script notice and every printed page, and a sample reading still says "Sample reading" beside it.
- **Checks:** `npm run ui-check` (group 1), `npm run call-suite`.

## 56. A young child's phone is in a grown-up's hands
- **Context:** The owner asked for the child's point of view. A seven-year-old does not answer a dose call or hold up a strip alone.
- **Decision:** Under 13 (`M.carerAnswers`) the desk asks for the parent's or carer's phone and name, the Lens says at the top who holds the phone, and what the phone hears or sees is recorded as "Reported by a carer".
- **Trade-off:** The words of the call itself are the same for every patient: it still asks for the child by name, in eleven languages. A carer version of those lines needs writing and a native review per language, and is listed as open.
- **Checks:** `tests/lens-packs.test.js`.

## 57. Things that are put on get reminders only if the patient wants them
- **Context:** A real skin-clinic sheet was read live (thirteen lines). The face wash, the moisturiser and the body wash came back as tablets with doses, and round two gave creams no calls at all. The owner asked for both to change: "if they want reminders, you can ask them", acknowledged with one OK.
- **Decision:** A fourth kind of line, `applied`: something put on the skin or hair at times the sheet gives. It becomes a draft like any other line, shown by how often and when and never by a dose. The Nurse board asks once for the whole sheet, "Does the patient want reminders for these?", and one OK confirms every line. "No" lists them for the patient with no calls (`status: 'listed'`). The patient can switch each one on or off on their own phone.
- **Trade-off:** A reminder for a moisturiser is a phone call like any other. A lighter channel (a text, a notification) would suit it better and is not built.
- **Checks:** `tests/put-on-products.test.js`.

## 58. What a thing is comes from its own name
- **Context:** The reader's own word for the form was trusted. It said "tablet" for a face wash.
- **Decision:** `lexicon.formOf` reads the product name first. A word that says it is put on (wash, lotion, moisturiser, shampoo, serum, sunscreen, ointment, cream, gel, balm, dusting powder, hair oil) wins wherever it is found. A name that says it is not swallowed (mouthwash, gargle, drops, spray, inhaler, respules, patch, suppository) beats a reader that said tablet. A stomach gel is a liquid to swallow.
- **Trade-off:** A patch and a suppository are medicines with their own times, so they keep their calls and are only worded as "used". Syrups, sachets and powders still hear "tablet" in the call.
- **Checks:** `tests/put-on-products.test.js`.

## 59. One OK confirms a sheet, all of it or none of it
- **Context:** Confirming thirteen lines made thirteen requests, and the board repainted "needs verification" from a refresh that had started before the last one landed.
- **Decision:** `POST /api/verify-many` confirms every line of a sheet in one save. It runs first on a copy of the state, so a line that still needs its times stops the whole sheet before anything has changed. The board marks its own list as checked at once and drops any refresh that began before the action.
- **Trade-off:** The copy costs a few milliseconds per confirm. It is the price of never showing a sheet half confirmed.
- **Checks:** `tests/put-on-products.test.js`.

## 60. From the desk to the nurse to the phone without being told where to go
- **Context:** The owner presents the flow by hand and asked for each step to open the next.
- **Decision:** "Save and send for verification" opens the Nurse board at that patient (`#nurse?patient=...&then=phone`). When nothing of theirs is left to check, the board shows what was confirmed and opens the patient's phone with that patient chosen. "Stay on this board" stops it.
- **Trade-off:** The wait before the phone opens is 2.4 seconds, long enough to read the confirmation. A nurse working through several patients presses "Stay".
- **Checks:** `npm run ui-check` (group 8).

## 61. A greeting is answered, and a yes with a time in it is a yes
- **Context:** On the real test call "How can I help you?" got "I cannot advise on that", and "Yeah, I took it in the morning, after breakfast" was not understood twice.
- **Decision:** A greeting or "who is this?" at the start is its own intent: Care Taker says who is calling and asks again, twice at most. Words that say when or how a dose was taken (in the morning, after breakfast, with water, an hour ago) no longer stop a yes from being clear.
- **Trade-off:** "Yesterday" and "last night" are left out on purpose. A yes about another day is asked again, so a dose is never logged for the wrong day.
- **Checks:** `tests/natural-talk.test.js`.

## 62. "Is this the right one?" asks for a photo, and the photo joins the same flag
- **Context:** The owner asked for the call to answer a doubt about the medicine by asking for a photo of the pack, in every language, with the upload right there.
- **Decision:** A new intent, `checkMedicine`, heard before a question and after anything urgent. The call says "If you are comfortable, please send a photo of the box, bottle or strip", tells the nurse and ends. Nothing is logged as taken. The Patient phone screen then offers the photo. What is read from it is added to the flag the call raised, at the more serious of the two levels.
- **Trade-off:** The call ends there. Waiting on the line for a photo would need a second channel into a live call.
- **Checks:** `tests/natural-talk.test.js`, `tests/desk-to-call.test.js`.

## 63. A carer is asked about the child by name, and a cream is "used"
- **Context:** Open items 2 and 3 of the second round.
- **Decision:** Twenty-five new lines in eleven languages. Under 13, the call asks whoever answers whether they look after the child, then "Has Arjun taken it?". For something put on, "Have you used it?", with no tablet check and "your next reminder".
- **Trade-off:** Every new line waits for a native speaker's review, like the rest.
- **Checks:** `tests/lang-files.test.js`, `tests/natural-talk.test.js`.

## 64. A live call is followed three times a second, and heard words show before the reply
- **Context:** Captions lagged the real call. Each refresh made three requests in a row from India to a server in the United States, then waited 0.7 seconds.
- **Decision:** While a real call is live the Patient phone screen asks for that one call every 0.3 seconds and nothing else. What Twilio heard is stored as a caption before the model works out what it meant. Partial results are asked for on every spoken turn, with a speech model too.
- **Trade-off:** About three small requests a second for the length of a call. Twilio's page for Gather does not say whether every speech model sends partial results; `TWILIO_LIVE_CAPTIONS=plain` goes back to the old rule.
- **Checks:** `tests/live-captions.test.js`.

## 65. The second reader gets a short wait, not the whole budget
- **Context:** Live, ChatGPT gave no answer in 24 seconds and the read took 30.7 seconds with one reader.
- **Decision:** ChatGPT is asked for little reasoning (`OPENAI_VISION_EFFORT`, default low) and the quicker model first. Once one reader has answered, the other gets `VISION_GRACE_MS` (9 seconds). A line read by one reader alone is never scored Clear.
- **Trade-off:** A slow second reader is dropped, so some sheets are read once. Those lines all go to the nurse as "Check".
- **Checks:** `tests/vision-live.test.js`. The live timing is not verified until this build is deployed.

## 66. On the real clock, an old dose is not rung and a new course can start tonight
- **Context:** The test call at 11 pm asked about a dose from the day before, and a medicine confirmed at 11:20 pm could not be rung until morning.
- **Decision:** Dose times more than six hours old with no call made are marked missed, not known, with one flag. A dose time that passed in the last four hours is kept as the first of a new course. A read-back more than ninety minutes from the dose time leaves the clock time out.
- **Trade-off:** Six and four hours are judgements, not clinical rules.
- **Checks:** `tests/natural-talk.test.js`, `tests/real-time.test.js`.

## 67. The simulation runs by itself, reads for real and speaks
- **Context:** The owner could not tell whether to press "Next step", could not see the sheet being read, and heard no voice.
- **Decision:** No "Next step". Six named steps, each with one line saying what is happening. The sheet is read live when the readers are set up, with each reader shown as it answers and the text found on the page. Care Taker's lines are said out loud. On the dose call whoever is watching answers for the patient by voice or by a tap; with no answer the first choice is given after 7.5 seconds.
- **Trade-off:** A live reading that brings back nothing a call could be made from falls back to the sample's own reading, and says so. A line with no time of day is left for a real nurse.
- **Checks:** Run in a browser here, start to finish, with no errors.

## 68. Motion answers a question, and nothing is marked by a stripe
- **Context:** The owner called the tile's heavy bottom edge and the notice's red left stripe leftovers, and asked for motion design to be made practical.
- **Decision:** Every thick or one-sided border is gone: a state is an even border, a tint and words. `public/css/motion.css` holds all state motion under one rule: a movement must say whether something is working, whether it took, where it went or what comes next. The two buttons that wipe data need a hold, or two presses.
- **Trade-off:** No dark theme, no rubber-band scrolling and no swipe that changes a record. Each was looked at and left out: see `docs/DESIGN.md`.
- **Checks:** `npm run check`, `npm run ui-check`, `npm run call-suite`.

## 69. A new patient starts in the language the desk used last
- **Context:** The call language list is in alphabetical order, so every new patient started as Bengali. A desk in a hurry would save that, and the patient would be rung in a language they do not speak.
- **Decision:** The Hospital desk starts a new patient in the language of its last registration (kept in the browser), or else the newest patient's. A language picked by hand stays. Correcting an older patient's details does not move it. The consent line names the language either way.
- **Trade-off:** It is still a guess, and the nurse still has to look. A hospital-wide setting was left out: one more setting to get wrong the night before a demo.
- **Checks:** In Chrome on a local server: a fresh browser, a patient opened and closed, a language picked by hand through four refreshes, a registration, and a correction.
