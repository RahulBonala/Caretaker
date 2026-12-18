# Care Taker

**Just answer the call. Every dose, confirmed.**

Voice-first hospital after-care prototype for India: patients sent home with medicines get a call at each dose time in their own language (ten Indian languages and English, picked or detected from their voice), answer by voice or keypad, and confirm a read-back before any dose is logged. It works on every device: keypad phones, smartphones, tablets, laptops and desktops.

- **Theme:** Healthcare access (Scaler x Wispr Flow Hackathon, Round 2)
- **Live demo:** https://caretaker-seven.vercel.app
- **Demo video (3 min):** https://youtu.be/WlWJSMk0QLU
- **Pitch deck (PDF):** [docs/Care_Taker_pitch_deck.pdf](docs/Care_Taker_pitch_deck.pdf) (12 slides; rebuild with `node scripts/build-deck.js`)
- **One-command run:** `docker compose up --build` -> open `http://localhost:3000` (needs no `.env` file and no API keys)

> Sample data. Not medical advice. Not a medical device or emergency service. In an emergency call 112.

## The problem

Patients leave Indian hospitals with multi-day prescriptions written in English, then go home to recover alone or in busy households where nobody tracks each dose.
Some miss doses when meals slip, some feel dizzy and stay quiet until their next visit, and many stop antibiotics or long courses early the day they feel fine.
App notifications fail on keypad phones and across language barriers, while nurses have no time to call every discharged patient after every meal.

## Screenshots

| Home | Hospital desk |
|---|---|
| ![Home: the hero call and live Care cards](docs/screenshots/home.jpg) | ![Hospital desk: register a patient and dictate the prescription](docs/screenshots/hospital-desk.jpg) |
| **Nurse board** | **Patient phone** |
| ![Nurse board: measures, flags and verification](docs/screenshots/nurse-board.jpg) | ![Patient phone: a dose call waiting for the read-back yes](docs/screenshots/patient-phone.jpg) |
| **Family** | **Doctor** |
| ![Family view: the week in the patient's own words](docs/screenshots/family.jpg) | ![Doctor: course completion, vitals and the patient's words](docs/screenshots/doctor.jpg) |

<img src="docs/screenshots/patient-phone-360.jpg" alt="Patient phone at 360px wide" width="240">

## Quick start

1. Run with Docker Compose (no `.env` file and no API keys required):

```bash
docker compose up --build
```

2. Open **http://localhost:3000** in **Google Chrome** and **allow microphone access** when prompted.
   - Chrome is recommended because live voice dictation and spoken patient replies use the browser Web Speech API (`webkitSpeechRecognition`).
   - Every call screen also has a typed reply box, tappable sample phrases in each language, and keypad buttons (`1`, `2`, `3`, `9`), so the full flow works even without a microphone.

### Local run without Docker (Node 20+)

```bash
npm ci
npm start        # http://localhost:3000
npm run dev      # watch mode
npm test         # unit, acceptance and HTTP API tests
npm run check    # syntax, pure-JS deps, env vars, secrets, dashes, design tokens, line count and tests
npm run analyze -- photo.jpg   # read one photo or PDF with the app's reader and print every step
```

## Product website, interactive tour, mobile app, and role screens

Open `http://localhost:3000` to explore both the public product website and the live clinical application (every screen shares the same live state and polls every 2 seconds):

### Product views (top bar)
- **Overview (`#home`):** Editorial product landing page with an interactive hero phone call demonstrating the pending-to-confirmed dose chip (`ct-dose-chip`), Care cards for Nurse, Doctor, and Family, a 4-step scroll story per role, an interactive 11-language circle, and FAQ.
- **Features menu:** Quick dropdown linking all five clinical role screens (**Hospital desk**, **Nurse board**, **Patient phone**, **Family**, **Doctor**) and **Health devices**.
- **Tour (`#tour`):** Three-track interactive walkthrough (**For patients and families**, **For doctors and nurses**, and **How it works overall**) with live spoken-phrase, read-back dose chip, and prescription-dictation testers.
- **Mobile app (`#mobile`):** Dual-persona mobile application prototype (**Patient & family app** and **Doctor & nurse app**) covering **1. Onboarding tour**, **2. Sample OTP / staff PIN login**, **3. First-time setup**, and **4. Live 4-tab mobile workspace** wired to `/api/*`.

### Five clinical role screens (under Features)

1. **Hospital desk (`#desk`):** Register a patient, pick call language and phone type, add family contact and sharing preference, dictate or type the prescription, and record the two required patient consent checks before sending for verification.
2. **Nurse board (`#nurse`):** Verify new prescriptions (unverified patients never get slots), work through open flags sorted `Urgent > Stopped early > Not reachable > Missed` with live waiting time (`Waiting X min/h`) and one-tap `tel:` call links, close flags with **Called back**, inspect live safety measures (including **Doses logged without a yes: Must be 0**), review misheard phrases, toggle family sharing, or **Reset sample data**.
3. **Patient phone (`#phone`):** Keypad-phone simulator with **Answer**, **Decline**, keys **1** (Taken), **2** (Later), **3** (Nurse), and **9** (Stop calls, also bound to physical keyboard keys `1`, `2`, `3`, `9`), mic level meter, live transcript, `"Heard: {words} -> {intent}"`, the read-back confirmation chip (`Waiting for your yes` -> `Taken` with drawn checkmark and soft chime), and **Next slot** to ring the next dose now. The clock is the time now in India (set `CLOCK_MODE=simulated` for the old 8:55 am demo clock); a patient who says "call me in 5 minutes" is called back by itself at that time while any Care Taker page is open.
4. **Family (`#family`):** Top-of-page today headline (`"{Name}'s doses today: {confirmed} of {due} confirmed, last at {h:mm am/pm} IST."`), **Print or save this week** button (`@media print`), read-only 7-day dose record, and weekly summary built from the patient's own spoken words, visible only when **Share with family** is enabled on the patient record.
5. **Doctor (`#doctor`):** Course completion table sorted by clinical need (stopped early first, then lowest confirmed share) with the patient's latest spoken quote inline, **Print or save this week** button, devices and vitals with customizable alert ranges, and flags with the patient's exact words quoted for the next clinical review.

## Prescription scan, medicine packs, reports and the Lens

Added for Vision Hack (Lenskart and GrowthX, 19 December 2026). The full account is in [docs/VISION_HACK_HANDOFF.md](docs/VISION_HACK_HANDOFF.md); what real sheets and packs taught the reader is in [docs/REAL_WORLD_CASES.md](docs/REAL_WORLD_CASES.md).

- **Reading a sheet**: photograph up to four pages. Sarvam OCR reads the text; Gemini and ChatGPT each read the photo by the same fixed steps, and their two readings are compared line by line. Every line gets a score from 0 to 100 (Clear, Check, Hard to read) with its reasons, and the whole sheet is checked: the wrong person's name, an old date, a missing page, a medicine twice. Nothing is invented: a line with no time of day or no number of days stays that way until a nurse fills it in.
- **The hospital on the prescription**: the letterhead is read with the sheet. Calls for those medicines say they are from that hospital.
- **Nurse board**: the photo beside editable drafts. Unclear and high-risk lines, and every line a patient sent from home, need a tick before calls start. Flags sort Emergency, Urgent, Soon, Routine and close only with what was done.
- **Medicine packs**: a strip, box or bottle held up to the camera, whole, used, cut or torn, one or several. Only the printed words are read. A close relative of a medicine on the sheet (Telma H for Telma) is never passed as a match. The expiry date is checked against today.
- **Reports and the visit pack**: a lab report (PDF or photo) is kept with the patient, its results copied as printed and marked only against the range the lab printed. The Doctor screen puts one patient on one page: checked medicines, the week, readings and reports.
- **Lens** (`/lens`): the phone camera and microphone stand in for smart glasses. A hands-free dose check-in, a medicine check, a new prescription, reports and a question for the nurse, all recorded as self reported. It keeps working with no network.
- **Simulation**: the button on the Lens screen plays the whole loop on a made-up patient.
- **Try the reader from a terminal**: `npm run analyze -- photo.jpg` reads one photo or PDF with the same reader and prints every step. `npm run analyze -- --sample neuro` needs no key.

## Health devices

Open **Devices** in the top bar.

- **Blood pressure monitors, glucose meters, heart rate straps:** press **Pair** in Chrome on a computer or Android phone. Any device that follows the standard Bluetooth health services works. Readings arrive when the device takes one.
- **Apple Watch, Android smartwatches, smart rings:** these share steps, calories, heart rate and sleep through Apple Health or Health Connect on the phone, which needs the Care Taker phone app. In this prototype, **Add sample** shows how the data looks.
- **Say or type a reading:** "BP 130 by 85", "sugar 145 after food", "fasting sugar 110".
- The doctor sets alert ranges on the **Doctor** screen. A reading outside them goes to the **Nurse board** as "Reading to review". Feedback states facts only, never advice.

## Demo steps (4 acceptance walkthroughs)

Hold **Hold to reset sample data** on the **Nurse board** (or press it twice) at any time to restore the three seeded patients (`Lakshmi Devi`, `Arjun`, `Meena`), with the clock at the time now in IST (or `8:55 am` with `CLOCK_MODE=simulated`).

### 1. Hospital desk dictation, consent and nurse verification
1. Open **Hospital desk**. Fill **Full name** (`Ramesh Kumar`), **Age** (`58`), **Call language** (`Hindi`), and **Phone type** (`Keypad phone`).
2. In **Prescription -> Dictate**, click **Dictate** (or type) `"Paracetamol 650, after breakfast and dinner, 5 days"` and click **Fill form**. Confirm Medicine (`Paracetamol`), Dose (`650 mg`), Meal slots (`After breakfast`, `After dinner`), and Days (`5`) fill by rules.
3. Tick both **Consent** checkboxes, enter **Recorded by** (`Nurse Priya`), and click **Save and send for verification**. Notice the patient cannot be called yet.
4. Switch to **Nurse board** and click **Verify** next to `Ramesh Kumar`. Ten dose slots are generated.

### 2. Telugu dose confirmation with read-back (Lakshmi Devi)
1. Open **Patient phone** and select **Lakshmi Devi** (67, Telugu `te-IN`, keypad phone, Amoxiclav 625 mg, day 3 of 14).
2. Click **Next slot** (`9:00 am`), then click **Answer**. Care Taker greets Lakshmi in Telugu and asks if she has eaten and taken her after-breakfast tablets.
3. Say or tap `వేసుకున్నాను` (`Taken`). Notice the dose is **not** logged yet: Care Taker reads back `"You took your after-breakfast tablets at 9 am. Is that right? Say yes or press 1."`
4. Say or tap `అవును` (or press key `1`). Only now is the dose logged. Check **Family** (`Lakshmi Devi`) to see today's slot marked `Taken 9:00 am` and her exact Telugu words in the weekly record.

### 3. Postpone, unwell urgent flag, and stopped-early course check (Arjun)
1. On **Patient phone**, select **Arjun** (24, Hindi-English mix `hi-IN`, Isotretinoin 20 mg nightly, day 15 of 60).
2. Click **Next slot** (`10:00 pm`) and **Answer**. Say or tap `khana nahi khaya, aadha ghanta baad` (or type `aadha ghanta`). Care Taker reschedules the slot by 30 minutes (`10:30 pm`).
3. Click **Next slot** (`10:30 pm`) and **Answer**. Say or tap `haan le li, lekin chakkar aa raha hai`. Even though `"le li"` is present, `unwell` wins priority: nothing is logged as taken, Care Taker says a nurse will call in a few minutes, and an **Urgent** flag with Arjun's exact words appears at the top of **Nurse board**.
4. Switch to **Family** and select **Arjun**: confirm his record is hidden because **Share with family** is off. Switch to **Doctor** to see course completion and quoted flags.
5. (Optional stopped-early check) Select **Meena** (day 5 of 10, halfway reminder plays on answer), click **Next slot** and **Answer**, then type `I feel fine, I have stopped`. Care Taker asks why she stopped, records her reason verbatim, and raises a **Stopped early** flag.

### 4. Unclear reply, keypad fallback, opt-out, and nurse callback
1. On **Patient phone**, start the next call for **Meena** and **Answer**.
2. Send two unclear replies (for example type `hmm` twice, or stay silent for 8 seconds). Both unclear replies are saved to **Misheard replies** on the Nurse board, and Care Taker switches to keypad mode (`1` taken, `2` later, `3` nurse, `9` stop calls, with a 10-second countdown).
3. Press `1` (Care Taker still reads back the dose and waits for a second `1` to confirm) or press `3` to request a nurse callback.
4. Open **Nurse board**, verify **Doses logged without a yes** is still `0`, review **Misheard replies**, and click **Called back** to close an open flag.

## Architecture and data chain

```text
Patient -> Prescription -> DoseSlot -> Call -> DoseLog -> Flags / Reports
```

- **Patient:** demographics, language code, phone type (`keypad` or `smart`), family contact, `shareWithFamily`, recorded consent, `verified`, `callsStopped`.
- **Prescription:** medicine, dose, meal slots (`breakfast`, `lunch`, `dinner`, `night`), `days`, `verified`.
- **DoseSlot:** generated only when a nurse verifies a prescription; tracks `due`, `status` (`pending`, `calling`, `postponed`, `taken`, `missed`, `flagged`, `stopped`, `cancelled`), and `postpones` (max 3).
- **Call:** server-owned state machine (`ask -> confirm | takeNow | callbackWhen | reason | keypad -> ended`) with 3 ring attempts (10 simulated minutes apart) and full bilingual transcript. Two missed slots in a row raise a `notReachable` flag with family contact details.
- **DoseLog:** created only after a spoken `yes` or pressed `1` at the `confirm` read-back stage.
- **Flags & Reports:** sorted `urgent > stoppedEarly > notReachable > missed`; powers Nurse board measures, Family 7-day summary, and Doctor completion table.

### Key endpoints

| Method & path | Purpose |
|---|---|
| `GET /healthz` | Health check (`{"ok":true}`) |
| `GET /api/patients`, `POST /api/patients`, `PATCH /api/patients/:id` | List, register (with consent) and update family sharing |
| `GET /api/prescriptions`, `POST /api/prescriptions`, `POST /api/parse-rx` | Prescriptions and rule-based dictation parser |
| `POST /api/verify/:id` | Nurse verification and `DoseSlot` generation |
| `GET /api/slots`, `POST /api/slots/next` | Dose slots, and ring the next dose now |
| `GET /api/calls`, `POST /api/calls/:id/answer`, `decline`, `reply`, `key` | Call state machine turns |
| `GET /api/flags`, `POST /api/flags/:id/close` | Sorted care-team flags and nurse callback closure |
| `GET /api/report/:patientId`, `GET /api/measures`, `GET /api/misheard` | Family/Doctor reports, KPI tiles, and unclear reply log |
| `POST /api/prescriptions/scan/preview`, `POST /api/prescriptions/scan` | Read a photographed sheet (nothing saved), then save it as `draft_unverified` prescriptions, one per medicine with set times |
| `POST /api/prescriptions/:id/cancel`, `POST /api/prescriptions/:id/convert` | Stop a course, or copy it to a new draft for the nurse |
| `GET /api/scans/:id`, `PATCH /api/scans/:id`, `POST /api/scans/:id/check` | The photo of a sheet and what was read from it, until the last line is checked; correct the hospital or doctor read off it; check a sheet that has no line with set times |
| `POST /api/documents`, `GET /api/documents/:id`, `GET /api/documents/:id/file`, `DELETE /api/documents/:id` | Keep a report with a patient, open what was read from it, open the file itself, remove it |
| `GET /api/visit/:patientId` | One patient on one page for the doctor: checked medicines, the week, readings and reports |
| `GET /api/flags/outcomes`, `GET /api/selfreports` | What a flag can be closed with, and what patients reported on the Lens |
| `GET /api/lens/pack/:patientId` | What the phone keeps for a patient: medicines, today's doses, the questions, emergency words |
| `POST /api/lens/checkin`, `POST /api/lens/strip`, `POST /api/lens/sync` | A dose check-in on the Lens, a pack compared with the prescription, and answers kept with no network |
| `POST /api/lens/sim/start`, `POST /api/lens/sim/clear` | The made-up patient for the Lens simulation |
| `POST /api/reset` | Restore seeded sample data in `data/db.json` |

## Languages and review status

Languages live as plain JSON files in `server/lang/*.json`: call lines, reply keywords, number words and the patient app's wording. Adding a language requires only adding a config file and test file (see `.claude/skills/add-language/SKILL.md`).

**Choose or just speak.** The hospital desk and the patient app list every language, and both have a **Detect** button. `server/langdetect.js` finds the language from a named language ("Tamil please"), from the script of the reply, or from romanised reply words. If a patient answers a call in another language, Care Taker switches the rest of the call to it and remembers it. English mixed into an Indian language is normal and never switches a call. With `SARVAM_API_KEY` set, the audio itself is sent for language detection. Without it, the browser listens for the language's name.

| Code | Language | Speech code | Intents covered | Native speaker review |
|---|---|---|---|---|
| `bn` | Bengali (বাংলা) | `bn-IN` | All 11 intents, native script, romanised and English mixing | `false` |
| `en` | English (English) | `en-IN` | All 11 intents, native script, romanised and English mixing | `false` |
| `gu` | Gujarati (ગુજરાતી) | `gu-IN` | All 11 intents, native script, romanised and English mixing | `false` |
| `hi` | Hindi (हिन्दी) | `hi-IN` | All 11 intents, native script, romanised and English mixing | `false` |
| `kn` | Kannada (ಕನ್ನಡ) | `kn-IN` | All 11 intents, native script, romanised and English mixing | `false` |
| `ml` | Malayalam (മലയാളം) | `ml-IN` | All 11 intents, native script, romanised and English mixing | `false` |
| `mr` | Marathi (मराठी) | `mr-IN` | All 11 intents, native script, romanised and English mixing | `false` |
| `or` | Odia (ଓଡ଼ିଆ) | `or-IN` | All 11 intents, native script, romanised and English mixing | `false` |
| `pa` | Punjabi (ਪੰਜਾਬੀ) | `pa-IN` | All 11 intents, native script, romanised and English mixing | `false` |
| `ta` | Tamil (தமிழ்) | `ta-IN` | All 11 intents, native script, romanised and English mixing | `false` |
| `te` | Telugu (తెలుగు) | `te-IN` | All 11 intents, native script, romanised and English mixing | `false` |

Intent priority order (first match wins, low confidence `< 0.5` or 8s silence is always `unclear`, never `taken`):
`unwell > optOut > wantPerson > someoneElse > stopped > notEaten > later > notTaken > taken > no > yes`.

## Environment variables (all optional)

Care Taker starts and runs the full demo flow with **no `.env` file and no API keys**. Copy `.env.example` to `.env` only if you want to test an optional adapter; without keys, optional actions return `"key not set"`.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP server port |
| `DATA_DIR` | `./data` (`/app/data` in Docker) | Directory for `db.json` |
| `SARVAM_API_KEY` | unset | Optional Sarvam AI Indian-language TTS/STT. `Sarvamapi` is read as the same key when this is empty |
| `SARVAM_TTS_MODEL` | `bulbul:v3` | Sarvam TTS model when `SARVAM_API_KEY` is set |
| `SARVAM_STT_MODEL` | `saarika:v2` | Sarvam STT model when `SARVAM_API_KEY` is set |
| `SARVAM_SPEAKER` | model default | Sarvam TTS voice name for the chosen model, for example `kavya` |
| `SARVAM_PACE` | `1.0` | Sarvam speaking pace, 0.5 to 2.0 |
| `VOICE_MODE` | `simulated` | `simulated` (on-screen phone as before), `browser` (live voice in Chrome, opened with `?voice=browser`) or `phone` (real calls through Twilio, plus live voice in the browser) |
| `TWILIO_ACCOUNT_SID` | unset | Optional Twilio account SID for placing a real phone call |
| `TWILIO_AUTH_TOKEN` | unset | Optional Twilio auth token |
| `TWILIO_FROM` | unset | Optional Twilio caller number |
| `DEMO_CALL_TO` | unset | The phone a real call rings, for example your own verified number. Sample patients are never dialled |
| `DESK_PHONE` | unset | Phone number every patient gets by default (the desk fills it in; Reset gives it to the sample patients). Set it in the host's settings, never in the code |
| `GOOGLE_SITE_VERIFICATION` | unset | Google Search Console HTML tag token. When set, the pages carry the verification meta tag |
| `PUBLIC_URL` | unset | Public HTTPS URL of this server for Twilio speech/DTMF webhooks |
| `GEMINI_API_KEY`, `OPENAI_API_KEY` | unset | Optional. Read a photographed sheet, pack or report, and long replies on a call. With both set, a sheet is read by both and the readings compared. `Gemini_api_key` and `Chatgpt_api_key` are read as the same keys |
| `GEMINI_VISION_MODEL`, `OPENAI_VISION_MODEL` | unset | The model each reader asks first for photos. Unset, a short list of names known to read images is tried in turn (then `GEMINI_MODEL` or `OPENAI_MODEL`), and the one that answers is remembered |
| `GEMINI_VISION_THINKING` | `low` | How long Gemini thinks before answering a photo: `minimal`, `low`, `medium`, `high`, or `default` to leave it to the model |
| `VISION_FIRST` | `gemini` | Which reader is asked first: `gemini` or `chatgpt` |
| `VISION_SECOND_OPINION` | unset | `always` or `never` asks the second reader for every kind of photo; unset follows the table in `server/vision/models.js` (always for a sheet, when unsure for a pack, never for a report) |
| `VISION_OCR_MS`, `VISION_TIMEOUT_MS`, `VISION_TOTAL_MS`, `VISION_REPORT_MS` | `4000`, `12000`, `30000`, `55000` | Time limits: the Sarvam OCR step, each model for one pack (twice that for a sheet, four times for a report), all steps for a sheet or pack, and all steps for a report |
| `VISION_GRACE_MS` | `9000` | When both readers are asked: how long the slower one gets after the first has answered |
| `OPENAI_VISION_EFFORT` | `low` | How hard ChatGPT reasons over a photo: `minimal`, `low`, `medium`, `high`, or `default` to leave it to the model |
| `DOCUMENT_DAYS` | `180` | How long a kept report stays in the shared store |
| `LLM_API_KEY` | unset | Optional API key to suggest an intent label on the Nurse board Misheard list |
| `LLM_MODEL` | `claude-haiku-5-5` | Model name used by the optional misheard-intent helper |
| `LLM_API_URL` | `https://api.anthropic.com/v1/messages` | Endpoint for the optional misheard-intent helper |

## Limits

- **Prototype on sample data only:** Do not enter real patient data. All state lives in local `data/db.json` and resets from the Nurse board.
- **No medical advice or emergency monitoring:** Care Taker never diagnoses, recommends, or alters doses. Health concerns raise a nurse flag; in an emergency call `112`.
- **Browser speech support:** Live microphone recognition uses `webkitSpeechRecognition` in Google Chrome over `localhost` or `HTTPS`. Other browsers fall back to typed replies, sample chips, and keypad keys (or Sarvam STT if `SARVAM_API_KEY` is configured).
- **Voice output fallback:** Uses browser `speechSynthesis` when a matching voice is installed on the OS, then Sarvam TTS (if keyed), then `public/audio/{lang}/{lineId}.mp3` (if recorded), and always displays the spoken line on screen.
- **Real phone calls:** Require `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`, `DEMO_CALL_TO`, and a reachable `PUBLIC_URL`.

## Documentation

- Design system: `docs/DESIGN.md`
- 3-minute demo script: `docs/DEMO_SCRIPT.md`
- Pitch deck text: `docs/PITCH_DECK.md`, PDF: `docs/Care_Taker_pitch_deck.pdf`, slide source: `docs/deck/pitch-deck.html`
- Submission checklist: `docs/SUBMISSION_CHECKLIST.md`
- Legal open questions: `docs/LEGAL_NOTES.md`
- Implementation decisions: `docs/DECISIONS.md`
- Vision Hack build, what changed and what is open: `docs/VISION_HACK_HANDOFF.md`; the people and the journey: `docs/USER_JOURNEY.md`; real sheets, packs and reports: `docs/REAL_WORLD_CASES.md`
- Prototype notices (also linked in the app footer): `/terms.html`, `/privacy.html`, `/disclaimer.html`, `/voice-data.html`

## License

MIT. See [LICENSE](./LICENSE).
