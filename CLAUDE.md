# Care Taker

Voice-first hospital after-care prototype for India (Scaler x Wispr Flow hackathon, Round 2, theme: Healthcare access). The hospital verifies a prescription, the patient gets a call at each dose time in their own language, answers by voice or keypad, and every dose is read back and confirmed before it is logged.

## Commands
- `docker compose up --build`  run the app at http://localhost:3000
- `npm test`                   intent and API tests (must pass before every commit)
- `npm run dev`                local run without Docker
- `npm run check`              lint, tests, line count, banned-character check
- `npm run smoke`              starts the app and checks pages, assets, modules, keys and one dose call (pass or fail)
- `npm run analyze -- <file>`  reads one photo or PDF with the app's own reader and prints every step (see `scripts/analyze.js`)
- `npm run ui-check`, `npm run call-suite`  browser checks; they need Playwright (`npm i -g playwright`)

## Hard rules (a submission fails if any break)
1. `docker compose up` on a fresh clone shows the main screen on port 3000. No default server page.
2. The app starts with no `.env` and no API keys. A feature that needs a key shows "key not set". Never commit real keys. `.env.example` lists every variable with placeholders.
3. No native npm modules (no better-sqlite3, bcrypt, sharp, node-gyp). Pure JS only.
4. Nothing is logged as "taken" without a spoken or pressed yes. Never guess "taken".
5. No medical advice anywhere in UI, voice lines or docs. Health questions go to the nurse.
6. "Sample data. Not medical advice." is on the landing page (under the hero buttons and in its footer), on every policy page, on the 404 page, in the no-script notice, and on every printed page. The work screens (desk, nurse, phone, family, doctor, devices, lens) do not repeat the footer or the notice: removed on request, 18 Dec 2026. A reading that is a sample still says "Sample reading" beside it (rule 14).
7. Use only design tokens from `public/css/tokens.css`. No hex values, raw pixel font sizes or inline styles anywhere else.
8. No em dash or en dash characters anywhere in code, UI text, voice lines or docs. Use a comma, colon or full stop.
9. Works at 360px wide, keyboard accessible, WCAG AA contrast.
10. All code is written during the hackathon (27 to 30 Nov 2026). No copied starter templates.

## Structure
- `server/`         Express app, `intents.js`, `lang/*.json` (keywords and app wording), `script/dose-call.js` (every spoken line, all languages: edit wording here), `store.js` (JSON file store), `adapters/` (optional keyed services)
- `server/vision/`  the reader for photos and PDFs. Start at `index.js`. `protocol.js` is what a model is told, `models.js` who is asked, `consensus.js` how two readings are compared, `score.js` the 0 to 100 score, `sheet.js`, `pack.js` and `labreport.js` the rules for each kind, `lexicon.js` the medicine lists, `fixtures.js` the named samples
- `server/routes/`  `sheets.js` (prescription sheets), `lens.js` (the phone lens), `documents.js` (reports and the visit pack). `server/scans.js` and `server/lensflow.js` hold what they share
- `public/`         HTML, `css/tokens.css`, `css/base.css`, `css/components.css`, `css/motion.css` (all state motion), `js/` (`feedback.js`: hold to confirm, tick, burst), `audio/{lang}/`
- `data/db.json`    created and seeded on first start, git-ignored
- `docs/`           DESIGN, DECISIONS, DEMO_SCRIPT, PITCH_DECK, SUBMISSION_CHECKLIST, legal sources
- `tests/`          node:test files

## How to work (always)
1. **Plan first.** Sessions start in plan mode (`.claude/settings.json`). Write the plan, get it approved, then edit. A wrong turn is cheaper to catch in a plan than in code.
2. **Subagents for independent jobs.** Split work that does not depend on each other (for example a language file and a UI fix) across subagents so they run side by side.
3. **Use the project agents** in `.claude/agents/`: `ui-verifier` (browser check at 360, 768, 1024, 1280), `intent-tester` (reply understanding, test first), `language-builder` (add or fix a language), `submission-checker` (ready or not ready). Claude picks them automatically from their descriptions.
4. **Finish on pass or fail.** A task is done only when `npm test`, `npm run check` and `npm run smoke` all pass. If one fails, fix it and run again; do not hand failures back to the user.

## Conventions
- Commit messages: `feat:`, `fix:`, `style:`, `docs:`, `test:`, `chore:`. Small commits, push to main.
- Adding a language: use the `add-language` skill. Adding reply phrases: use the `intent-rules` skill. Any UI work: use the `design-system` skill. Before saying a phase is done: use the `submission-check` skill.
- UI copy: short, plain, second person, sentence case. Voice lines: under 15 words each.


## Vision Hack build (added after the November hackathon)
Prescription scan with two readers and a score, medicine packs, lab reports and the visit pack, nurse check, severity triage and the Lens screen. Read `docs/VISION_HACK_HANDOFF.md` first, then `docs/USER_JOURNEY.md`, then `docs/REAL_WORLD_CASES.md`.

More hard rules for this work:
11. A scanned sheet only ever makes `draft_unverified` prescriptions. Calls start when a nurse confirms, and a hard-to-read or high-risk line needs her tick (`ack`) on the server, not only in the UI.
12. A photo never decides anything. Only printed words are read from a pack; nothing is worked out from colour, shape or size; no result tells a patient what to do with a medicine.
13. What a patient shows or says on the Lens is self reported and is recorded as such. A dose is still logged only after the spoken or pressed yes and the read-back yes.
14. A real photo that could not be read is reported as unread. Sample readings are for the named sample sheets and for running with no key, and the UI says "Sample reading".
15. Photos are deleted when their job is done: a sheet when its last line is checked, a patient's photo when its flag is closed.
16. The reader never invents. From a photo, a missing dose, unit, time of day or number of days stays missing: the draft says so, the line is never scored Clear, and the verify route refuses until a nurse has chosen the times and entered the days.
17. The hospital and doctor come from the prescription. A call names the hospital on the sheet its medicine came from (`M.hospitalFor`), and a nurse can correct it on the board.
18. Two readers agree on a medicine name only when it is the same name. One letter or one suffix apart (Telma and Telma H) is a disagreement the nurse sees, with both readings.
19. A pack is a match only when it is the product on the sheet. A close relative (another word in the name, other contents, a slow-release form) is `name_differs` and goes to the nurse. Never loosen `sameProduct` in `server/vision/pack.js` to make a demo pass.
20. Every line of a sheet a patient photographed at home needs the nurse's tick, whatever its score: nobody at the hospital has seen that paper.
21. A lab report is copied, never interpreted. A row is marked only when the report marks it or the value is plainly outside the range printed beside it. The app never says what a result means.
22. Text from outside (a model, a photo, a browser) is kept as text: lookup tables are built with `table()`, names are cleaned on the way in, and every screen escapes what it shows. New screens must pass the hostile-content sweep described in `docs/VISION_HACK_HANDOFF.md`.


Rules added in the third round (19 December 2026):
23. What a product is comes from its own name (`lexicon.formOf`). Something put on the skin or hair is never given a dose, never called a tablet, and its reminders are the patient's choice: a draft marked `optional`, one question at the Nurse board, a switch on the Lens. A patch, a suppository, drops, a spray, an inhaler or a mouthwash is a medicine with its own times and is only worded as "used".
24. A sheet is confirmed all of it or none of it (`POST /api/verify-many` runs on a copy first). Never confirm lines one request at a time from a screen.
25. A doubt about the medicine ("is this the right one?") asks for a photo, tells the nurse and logs nothing. The photo's reading joins that same flag; it never closes it.
26. A yes about another day ("yesterday", "last night") is not a clear yes. Do not add those words to `WHEN_AND_WHO` in `server/intents.js`.
27. No stripe borders and no heavy single edges: a state is an even border, a tint and words. Motion lives in `public/css/motion.css` and must answer one of its four questions; see "Motion" in `docs/DESIGN.md`.
28. A button that wipes data uses `holdToConfirm`. A screen never calls `window.confirm`, `alert` or `prompt`.
29. `npm run smoke` and `npm run ui-check` run on the simulated clock, like the unit tests, so they pass at any hour.
