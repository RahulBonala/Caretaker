# Care Taker design system

## Personality

Calm, trustworthy, warm. Clinical without being cold. It should feel like the after-care desk of a good Indian hospital, not a startup dashboard.

- Clean paper background, white cards, thin warm borders.
- One deep teal for every action. Marigold only as a warm highlight (the banner, quote rules, progress accents).
- Clear status colors, always paired with an icon and a text label.
- No gradients, no glassmorphism, no stock illustrations. One exception: on home, each white section fades in from the cream page and back out to it (a soft vertical blend), so sections never meet at a hard edge. Emoji appear only as the role mark on Care cards (decision 25); nowhere else.
- Plain words. Short, second person, sentence case.

## Files

| File | Purpose |
|---|---|
| `public/css/tokens.css` | Every color, size, space, radius and shadow. The only file with raw values. |
| `public/css/fonts.css` | Self-hosted Noto Sans faces (Latin, Telugu, Devanagari, Tamil), copied from `@fontsource` by `scripts/copy-assets.js`. |
| `public/css/base.css` | Reset, type scale, focus ring, page layout and the 12-column grid. |
| `public/css/components.css` | Every `ct-` component listed below. |

## Tokens

### Color

| Token | Value | Use |
|---|---|---|
| `--color-bg` | warm paper | Page background |
| `--color-surface` | white | Cards, inputs, app bar |
| `--color-surface-sunken` | light sand | Metric tiles, table row hover, segmented control track |
| `--color-border` | sand | Card and row borders |
| `--color-border-strong` | darker sand | Input borders, dashed chips |
| `--color-ink` | near black | Body text, phone body |
| `--color-ink-muted` | slate | Help text, metadata |
| `--color-ink-inverse` | white | Text on teal and on the phone body |
| `--color-primary` | deep teal | Buttons, links, active tab, brand mark |
| `--color-primary-hover` | darker teal | Hover on primary |
| `--color-primary-soft` | pale teal | Selected choice, bot lines on the phone |
| `--color-accent` | marigold | Fills and highlights only. Never text on white. |
| `--color-accent-soft` | pale marigold | Banner, patient lines on the phone |
| `--color-focus` | deep teal | Focus ring |

### Status

| Status | Text token | Background token | Icon | Label |
|---|---|---|---|---|
| Taken | `--status-taken` | `--status-taken-bg` | check circle | Taken |
| Later | `--status-later` | `--status-later-bg` | clock | Later |
| Urgent | `--status-urgent` | `--status-urgent-bg` | alert triangle | Urgent |
| Stopped early | `--status-stopped` | `--status-stopped-bg` | stop square | Stopped early |
| Missed | `--status-missed` | `--status-missed-bg` | phone off | Missed |
| Unclear | `--status-unclear` | `--status-unclear-bg` | question circle | Unclear |
| Pending | `--color-ink-muted` | `--color-surface-sunken` | empty circle | Pending |

### Contrast table

| Pair | Ratio | Passes |
|---|---|---|
| `--color-ink` on `--color-bg` | 15.2:1 | AA, AAA |
| `--color-ink-muted` on `--color-bg` | 6.1:1 | AA |
| White on `--color-primary` | 7.8:1 | AA, AAA |
| Each `--status-*` on its `--status-*-bg` | 5.7:1 or better | AA |
| `--color-ink` on `--color-accent-soft` (banner) | above 14:1 | AA, AAA |

### Type

`--font-sans` is Noto Sans with the Telugu, Devanagari and Tamil faces after it, so every script in a mixed line renders in one family. Scale: `--text-xs` 12, `--text-sm` 14, `--text-md` 16, `--text-lg` 18, `--text-xl` 22, `--text-2xl` 28, `--text-3xl` 36 (in rem). Body uses `--leading-body` (1.6) because Indic scripts need the extra height. Times, counts and day progress use `font-variant-numeric: tabular-nums`.

Patient screens never go below `--text-md`. `--text-sm` and `--text-xs` are for metadata only.

### Space, shape, layout

- Spacing: `--space-1` to `--space-8` on a 4px scale (4, 8, 12, 16, 24, 32, 48, 64).
- Radius: `--radius-sm` (6), `--radius-md` (10), `--radius-lg` (16), `--radius-pill`.
- Shadow: `--shadow-1` for resting, `--shadow-2` for raised cards, the phone and toasts.
- `--focus-ring`: a white gap then a teal ring, visible on any background.
- `--content-max` 1120px. 12-column grid at desktop, one column under 720px.
- `--tap-min` 48px: the minimum height of every button, key, chip and checkbox row.

## Motion

150ms ease-out on hover and toasts. One gentle pulse on the incoming call avatar. All animation is switched off under `prefers-reduced-motion`.

### Motion that says what just happened (`public/css/motion.css`, `public/js/feedback.js`)

A movement is on a work screen only when it answers one of four questions. Nothing loops for decoration, and nothing carries meaning by movement alone: every state is also said in words.

| The question | What moves | Where |
|---|---|---|
| Is it working? | `ct-progress-steps` fills by the steps done (`data-p`, 0 to 4). `ct-rxread--reading` and `ct-scanning` run a soft band down a photo being read. `ct-steps` shows a real call, or the simulation, as named steps. `ct-hold` fills while a button is held | Hospital desk and Lens while a sheet or pack is read; Patient phone on a real call; the two reset buttons |
| Did it take? | Buttons, pills and tiles scale to 0.97 while pressed. A refused field nudges once (`ct-nudge`). `ct-tick` draws its ring, then its mark. `ct-burst` sends about ten dots out of the tick, once | Everywhere; the Nurse board's confirmation; a dose logged; a reminder switched on |
| Where did it go? | `ct-arrive` brings rows in one after another. `ct-pile` shows several photos as one stack, and `ct-sheets--opened` opens it into pages. `ct-done` and the empty states arrive instead of snapping in | Lines of a sheet just read; pages picked together; a list that has just emptied |
| What comes next? | `ct-actionbar` keeps a sheet's one button at the bottom of the window. `goNext()` slides a step of the flow in from the right, with the top bar held still | The Nurse board's confirm bar, the desk's save bar; desk to nurse to phone |

Rules that go with it:
- **Hold to confirm** (`holdToConfirm`) is for a button that wipes data, and nowhere else. A hold of 1.4 seconds runs it. A plain press never does: it arms the button for four seconds, and a second press at least half a second later runs it. So a stray click and a double click do nothing, and a screen reader or a switch still has a way through.
- **A choice chip changes colour only.** Its label sits under the real checkbox; a label that moved while pressed came out from under it and took the release of the press.
- **A pop-up message never takes a press** (`pointer-events: none`), and sits above a floating bar.
- **A swipe never changes a record.** On a phone the recent patients and the pages of a sheet are swiped through with scroll snap. Anything that changes a record has a labelled button.
- **No rubber band of our own.** Inner lists use `overscroll-behavior: contain`, so reaching their end does not drag the page.
- **No dark theme.** Where a control changes how something looks (keypad phone or smartphone), `morph()` fades from one to the other.
- Under `prefers-reduced-motion` the bursts and bands are not drawn, and a hold shows as a fade instead of a fill.

### No stripes

Nothing is marked by a thick edge on one side, or by a heavy bottom line. A state is an even 1px border in its colour, a tint behind it where it is serious, and a pill with an icon and words. A selected tile or pill has an even border and the soft primary tint. This replaced the left stripes on flags, sheet lines, drafts and the lock-screen line, the bottom edge on the Lens tiles, and the rail on the tour's step list.
Duration and stagger tokens in `tokens.css`: `--dur-1` (150ms, quick exits and text swaps), `--dur-2` (240ms, chip and tooltip entrances), `--dur-3` (400ms, skeleton reveals, row highlights, and check stroke draw), `--stagger` (60ms, per-item stagger). Enter with `--ease-out`; exits run faster than entrances.

## Icons

One outline style, 1.5 stroke, round caps, inline SVG symbols in each page (`<svg class="ct-icon"><use href="#i-check"/></svg>`). No icon fonts.

## Components

### `ct-app-bar` with the role switcher
```html
<header class="ct-app-bar"><div class="ct-app-bar__inner">
  <a class="ct-brand" href="/"><svg class="ct-icon"><use href="#i-mark"/></svg>Care Taker</a>
  <nav class="ct-segmented" aria-label="Role">
    <a class="ct-segmented__item" href="#desk" aria-current="page">Hospital desk</a>
    <a class="ct-segmented__item" href="#nurse">Nurse board</a>
  </nav>
</div></header>
```

### `ct-btn`
```html
<button class="ct-btn ct-btn--primary">Verify</button>
<button class="ct-btn ct-btn--secondary">Next slot</button>
<button class="ct-btn ct-btn--ghost">Cancel</button>
<button class="ct-btn ct-btn--danger">Reset data</button>
<button class="ct-btn ct-btn--primary ct-btn--loading" aria-busy="true">Saving</button>
```

### `ct-card`
```html
<section class="ct-card ct-card--raised">
  <div class="ct-card__head"><h2>Flags</h2><p>Most urgent first</p></div>
  ...
</section>
```

### `ct-status`
```html
<span class="ct-status ct-status--urgent"><svg class="ct-icon"><use href="#i-alert"/></svg>Urgent</span>
```

### `ct-field`
```html
<label class="ct-field">
  <span class="ct-field__label">Medicine</span>
  <input class="ct-input" aria-describedby="med-help med-err">
  <span class="ct-field__help" id="med-help">As written on the discharge sheet</span>
  <span class="ct-field__error" id="med-err"><svg class="ct-icon"><use href="#i-alert"/></svg>Medicine is required</span>
</label>
```
Related: `ct-check` (checkbox row), `ct-choices` and `ct-choice` (pill toggles for meal slots), `ct-chip` (tap a sample reply), `ct-form-grid`.
`ct-input--num` is a short number field (7rem) for a count inside a table cell, such as Tablets given on the nurse board's Tablet counts card. It keeps its own label (`aria-label`), help text under it, and `aria-invalid` when the value is out of range.

### `ct-table`
```html
<div class="ct-table-wrap"><table class="ct-table">
  <thead><tr><th>Patient</th><th>Course</th></tr></thead>
  <tbody><tr><td data-label="Patient">Meena</td><td data-label="Course">Day 5 of 10</td></tr></tbody>
</table></div>
```
Under 720px rows become stacked cards and each cell shows its `data-label`.

### `ct-progress`
```html
<div class="ct-progress">
  <div class="ct-progress__label"><strong>Day 15 of 60</strong><span>24% complete</span></div>
  <progress max="60" value="15">Day 15 of 60</progress>
</div>
```

### `ct-hs` (handset) and `ct-phone`
One realistic phone for the Patient phone screen and the tour (`js/handset.js`, `css/handset.css`). Two bodies with the same keys: `ct-hs--keypad` is a candybar keypad phone (small screen, green and red call keys, 12 hard keys); `ct-hs--touch` is a smartphone in a call (9:19 glass, island, on-screen dial pad, round answer and decline). The body matches the patient's own phone (`phoneType`). Every key is there: 1 to 9, * , 0 and #; 1, 2, 3 and 9 carry their meaning under the digit in the patient's language, the rest show their letters and only say "Key N does nothing here". The body has a fixed size and fits the viewport: the transcript scrolls inside the screen, so the phone never grows with the call. States on `.ct-hs`: `is-ringing` (green key pulses), `is-oncall` (caller shrinks to one row), `is-keys` and `is-lit` (1, 2, 3, 9 light up). The call's own pieces keep the `ct-phone__*` names (status, caller, transcript, lines, live, state). What Care Taker heard and the dose chip sit in the `ct-understood` card beside the phone, not on it, because the patient does not see them.

### Phone screens: `ct-lock`, `ct-phone__ctl`, `ct-phone__now`, `ct-phone__summary`
On the Patient phone screen the handset shows one screen at a time, set by `data-screen` on `.ct-hs`: `idle` is the lock screen (`ct-lock`: time, date and soft wallpaper, no keys. Nothing on it imitates a phone's own notifications: while all is well it is only the time. After a missed call, or a call that needs a nurse, one plain line under the date says so, `ct-lock__line`), `incoming` shows the caller ("Care Taker, Hospital after-care", ring N of 3) with Answer and Decline only, `call` shows the caller in one row with a timer, the line being said now (`ct-phone__now`, English below in grey) and the controls Mute, Keypad, Speaker, End (`ct-phone__ctl`, 48 px rounds, `aria-pressed` on toggles), and `ended` shows the `ct-phone__summary` card for five seconds. The smartphone keypad is hidden until Keypad is tapped (`is-padopen`) or a key is asked for. Nothing scrolls inside the phone, so no line is ever clipped under the status bar.

### `ct-course` (Course preview, hospital desk)
Under the prescription fields: how much to take each time (dose and medicine), the meal times and how many doses in all, then one `ct-course__day` chip per day (dots for each meal time), with `--last` marked in marigold and a line naming the last dose's date. It restates the prescription only, never advice. The chips appear one after another (`--stagger`); reduced motion shows them at once. Courses longer than ten days show the first seven, a gap and the last day.

### `ct-listen` (Listening bars)
Four small bars inside a dictation button, shown only while it listens (`.is-listening`, `aria-pressed="true"`, label "Stop"). Hidden from screen readers; the button label and the note under it say what is happening.

### `ct-captions` (Live captions with English translation)
A list beside the phone, one `ct-caption` bubble per turn: `--bot` (Care Taker, left, teal soft) and `--patient` (right, marigold soft), each with a small `ct-caption__who` label, the original words and a smaller grey `ct-caption__en` line. For the patient that line says what Care Taker understood, with Twilio's confidence on a real call: "Care Taker understood: Taken (confidence 0.86)". System notes are `--note`. On a real call, `--partial` (right, grey, italic, labelled "Patient, speaking") shows the patient's words while they are still speaking and is replaced by the final `--patient` bubble; it is hidden from screen readers, which read the final line. It follows the newest bubble unless the reader scrolled up, and jumps instead of gliding under reduced motion.

### `ct-flag-item`
```html
<li class="ct-flag-item ct-flag-item--urgent">
  <div class="ct-flag-item__head"><span class="ct-status ct-status--urgent">...Urgent</span><span class="ct-flag-item__name">Arjun</span><time>21:30</time></div>
  <div class="ct-flag-item__body"><p>Says they feel unwell</p><blockquote class="ct-quote">haan le li, lekin chakkar aa raha hai</blockquote></div>
  <div class="ct-flag-item__action"><button class="ct-btn ct-btn--secondary">Called back</button></div>
</li>
```

A Tablet count flag (`tabletCount`, marigold "later" status) adds a `ct-dl` with the numbers (said left, expected range, what it was worked out from, when the patient says they missed) and a `ct-notice` headed "On the call back:" with a line the nurse can say ("As per our calculation, one dose may have been missed. Can you tell me when?"). Neither the call nor the line says "you missed".

### `ct-metric`
```html
<div class="ct-metric ct-metric--ok">
  <span class="ct-metric__value">0</span>
  <span class="ct-metric__label">Doses logged without a yes</span>
  <span class="ct-metric__target">Must be 0</span>
</div>
```

### `ct-empty`
```html
<div class="ct-empty"><svg class="ct-icon"><use href="#i-check"/></svg><p>No open flags.</p><button class="ct-btn ct-btn--secondary">Show closed</button></div>
```

### `ct-toast`
```html
<div class="ct-toasts" aria-live="polite"><div class="ct-toast"><svg class="ct-icon"><use href="#i-check"/></svg>Dose logged</div></div>
```

### Smaller pieces
`ct-tag` (for "Language under review"), `ct-quote` (patient's exact words, marigold rule), `ct-notice` (inline information, `--warn`, `--urgent`), `ct-list`, `ct-dl`, `ct-week` (seven-day strip), `ct-footer`, `ct-legal` (legal page column).

### Product website, guided tour, and mobile app shell
- `ct-band`, `ct-band--surface`: landing page sections alternating warm paper (`--color-bg`) and white (`--color-surface`). There are no borders between sections: on home (`#view.ct-home`) each white section fades in from the paper and back out, and every section keeps the same 48px above and below its content (32px on phones), with no forced height, so sections follow each other without empty bands.
- `ct-eyebrow`: the small section label above a title. Uppercase, `--text-xs`, bold, wide tracking, in `--color-primary` (marigold on the dark stories). Never a pill: no background, border or dot.
- `ct-page-head`: the head of a role screen. Title on the left; the patient picker (`ct-field--picker`) and page actions on the right, on the title's baseline; under the title, full width, on phones.
- `ct-persona`: the two persona cards on home. Label, title, text, list, then the actions pinned to the bottom so both cards' buttons share one line.
- `ct-device`: the mobile app prototype's phone. A 9:19.5 body sized to the viewport with island, side buttons, status bar (time, signal, battery), tab bar and home indicator; the app scrolls inside. Under 480px the bezel goes and the app is the page.
- `ct-walk`: the guided product tour (see "Components added on 28 Nov, second round").
- `ct-compare`: side-by-side comparison grid that collapses into stacked cards under 800px.
- `ct-faq`: accessible `<details>` / `<summary>` accordion with 48px minimum tap rows.
- `ct-device`, `ct-otp-row`, `ct-stage-pills`, `ct-dots`: mobile application prototype shell showing onboarding tour, sample OTP sign-in, first-time setup, and bottom-tab navigation for both patient/family and doctor/nurse personas.
- `ct-signature`: full-width inline SVG footer lockup using brand tokens only.

### Scan, nurse check and the Lens (Vision Hack build)
- `ct-scan`, `ct-sample`: take or choose a photo, or pick a sample sheet. One primary button; samples are quiet tiles with a thumbnail.
- `ct-sheet`: a photo of a sheet or pack with a caption and a zoom control. On wide screens it stays in view (`ct-rxread`) while the lines beside it are checked.
- `ct-rxrow`: one line read from a sheet. Name, pills, the meaning in plain words, the reader's note, the line as written. A border in the later colour means "look twice"; in the urgent colour, with a tint, "high risk"; dashed, "hard to read". Colour is never the only sign: each has a pill with an icon and words. A line that is put on the skin or hair is tagged "reminders if wanted".
- `ct-verify`: a draft being checked. Fields the reader was unsure of use `ct-input--low`. Its head is one row: who the sheet is for, the consent as a pill beside the name, and where the sheet came from on a line of its own under them.
- `ct-puton`: the things on a sheet that are put on the skin or hair, as one short list (name, how often and when, the score) with one question for all of them: does the patient want reminders?
- `ct-done`: what a nurse has just confirmed, with its tick, shown above the sheets still waiting.
- `ct-actionbar`: the bar that acts on a whole sheet. It stays at the bottom of the window while the sheet is on screen.
- `ct-recent` and `ct-pill`: the recent patients at the top of the Hospital desk. One tap opens a patient to correct.
- `ct-fold`: a card that opens (Family contact, Reports to keep). Closed, it is one line.
- `ct-reading`: a read in progress: the title with a spinner, the progress bar, each reader as it answers.
- `ct-dialog` with `ct-checklist`: one question that must be answered before going on. Used when unclear or high-risk lines need the nurse's tick. The confirm button stays off until every line is ticked.
- `ct-outcome`: the "What was done" row that opens inside a flag when Close is pressed.
- `ct-status--solid`: the Emergency pill. Used for nothing else.
- `ct-lensview`: the Lens viewport. Dark, with the words said laid under the picture like subtitles: the patient's language first, English under it. With the camera off it is only as tall as its words.
- `ct-simbar`: where the simulation is (seven segments), what is happening now, and Pause, Next step, Stop.
- `ct-talk`: a conversation in the simulation: Care Taker left, the patient right, notes in the middle.
- `ct-notice--ok`, `ct-notice--urgent`: how something ended. Always starts with the outcome in bold.
- The footer, with the sample-data notice and the policies, shows on the Overview page only (`body[data-screen]`). Work screens do not repeat it; a printed page always carries the notice (`print.css`).

## Components added for sheets, packs and reports (18 Dec)

- `ct-letterhead`: what was read off the top of a sheet (hospital, doctor, date, who it is for), with the two names editable. Under it `ct-greeting` shows how the call will greet the patient, so the nurse sees what a wrong hospital name would do.
- `ct-rxrow`: one line read from a sheet. Its number, the name, a score chip (`Clear`, `Check`, `Hard to read`, always with the figure), the line in plain words, the reasons for the score as a short list (`ct-rxrow__why`), the reader's note, and the line as written. `--hard` for a line that is hard to read. With `plain` (the patient's view) it says only what the nurse will do.
- `ct-warnings`: what is wrong with the whole sheet. A `stop` warning (another person's name, not a prescription) carries a tick box that must be ticked by a person.
- `ct-sheetscore`: the score for the sheet, with how many lines are clear, to check and hard to read.
- `ct-verify__slots--needed` and the red note under a days field: the sheet gave no time of day, or no number of days. The field is empty, never pre-filled, and the line cannot be confirmed until it is chosen.
- `ct-tile` in `ct-lens__tiles`: the five things a patient can do on the Lens. Large, one line of words each, two to a row on a phone. A label never breaks inside a word.
- `ct-packfacts`: what was read off one pack: name, contents, expiry date with its chip, batch, and the reasons for its score.
- `ct-doclist`, `ct-doc`: a report kept with a patient: its title, where and when, how many results were read and how many are outside the printed range.
- `ct-results` inside `ct-results-wrap`: results as printed. Four columns where there is room. In a narrow box (a phone, a flag, the Lens panel) each result is two lines: the test and how it sits against the range, then the result and the range. The table measures its own box with a container query, so it is right wherever it is put. Rows outside the range are tinted and say "Above range" or "Below range" with an arrow: never colour alone.
- `ct-visit`: the visit pack for the doctor: checked medicines with the sheet they came from, the last seven days, latest readings, reports. `body[data-print="visit"]` prints the pack alone.
- `ct-flag-item__wide`: a list or table inside a flag takes the full width of the card, under the words and the buttons. A flag measures its own list (container query): in a narrow column the buttons go under the words.

Rules that came out of testing with hostile and very long content:
- Words from outside can be longer than the screen. `#view` breaks them where it must (`overflow-wrap: anywhere`); buttons, chips, tiles and the handset keep their words whole; a table column never breaks an ordinary word.
- A table that scrolls sideways takes the keyboard focus for as long as it scrolls (`lib.js`, `fitTable`).

## Do and don't

| Do | Don't |
|---|---|
| Pair status color with an icon and a label | Show status by color alone |
| Use marigold as a fill or a rule | Put marigold text on white (fails contrast) |
| Use tokens for every color, size and space | Write hex values or px font sizes outside `tokens.css` |
| Keep buttons at least `--tap-min` tall | Make small icon-only buttons without a label |
| Quote the patient's exact words | Paraphrase what a patient said in a flag |
| Say "A nurse will call you" | Give any health advice in UI or voice lines |
| Use a comma, colon or full stop | Use em or en dashes |

## Components added on 27 Nov

### `ct-pill-navbar`
The floating top bar. A grid with areas `brand toggle roles clock cta`: one row from 1360px, two rows from 900px, three rows on phones. Every label keeps `white-space: nowrap`; the role links become a swipe row on phones instead of wrapping. A 2px scroll progress line runs along the bottom edge (CSS scroll timeline, no script).

### `ct-index`
Numbered rows (01, 02 ...) in two ruled columns, one on narrow screens. Put `data-reveal-group` on the list so rows rise in one after another.

### `ct-feedback`
A list of plain facts from devices. `--ok` (check icon), default (info icon), `--flag` (alert icon, later colors) for anything a nurse will look at. Never advice.

### `ct-dv-week`
Seven vertical `<progress>` bars for steps. Bars that reached the doctor's goal use `is-met` (teal); the rest use the strong border color. The number sits under each bar.

### Motion
`data-reveal` (up, left, right) and `data-reveal-group` from `public/js/motion.js`. Blocks rise 24px over 0.4s, group children 18px over 0.35s, 60ms apart, when they reach 85% of the viewport. Off under reduced motion.

## Components added on 28 Nov

### Logo (`ct-logo`)
Phone outline and heart in `--color-primary`, voice waves in `--color-accent`. Use the `logo()` helper in `public/js/logo.js` or the inline SVG in `index.html`. Never recolour it outside the tokens.

### `ct-pill-navbar` (updated)
Brand, links (Overview, Features menu `ct-nav-dd`, Tour, Mobile app, Devices) and Call. `ct-nav-dd__panel` is a two-column menu, one line of explanation per role. Under 900px a `ct-nav-menu` button opens the links as a panel. No clock and no progress line.

### `ct-hcall` (hero call)
A line-art doctor writes a prescription on an Rx pad; the handwriting lifts off as words that travel along a dotted stream to the phone, which rings. The phone shows the dose call: chat bubbles (`--bot`, `--patient`) with an English gloss, and a voice-wave overlay that rises over the lower screen while the patient speaks. Three Care cards (Nurse, Doctor, Family) to the right change state during the call: Lakshmi's taken dose goes received then logged; Arjun's "dizzy" goes urgent, with the family card private. `data-state` drives it: ringing, speaking, listening, processing, done, urgent. Under 960px it stacks, and the travelling words are hidden (only the stream moves). Reduced motion shows the finished call. Styles in `hero.css`.

### `ct-people` (people strip)
"Made for the people who need it most": four figures in our own line art (a grandmother on a keypad phone, a grandfather on his dose call, grandchildren setting up the phone, a daughter seeing the Family card), each with a caption and alt text. A photo listed in `public/img/photos/manifest.json` replaces its drawing; `public/img/README.md` lists the photo for each slot and the license rule.
### `ct-story` (pinned scroll story)
Dark band. `ct-story--4` and `ct-story--6` set the scroll length. Left: `ct-story__tab` list with the active step as a white pill. Right: `ct-story__panel` with copy and a `ct-ui` card whose `ct-ui__step` rows arrive in turn when the panel becomes active.

### `ct-ui` pieces
Small product pieces used inside the story screens: `ct-ui__row` (a labelled line), `ct-ui__bubble` (a line of the call, bot or patient) and `ct-ui__week` (the seven-day strip).

### `ct-langpick`, `ct-every`, `ct-simclock`
The patient app language picker (`aria-pressed` marks the current one), the four-device row, and the clock chip on role screens ("Time now", or "Simulated time" with CLOCK_MODE=simulated).

### `ct-sig` (footer signature loop)
A dotted line loops without stop on the left, carrying "I took my tablet at 1:00 pm" in several languages. Each loop (9.6 s): the "Care Taker" letters shrink into dots, fly left past the phone and fill the gap after "1:00 pm"; the dots ride the line into the phone; the phone shows a tick, then the heart, then a check-in badge, while "Checked in" replaces the wordmark; then the wordmark returns. The moving line is the clock. Styles in `sig.css`. Only transform, opacity, clip-path and SVG stroke animate, with `--ease-out` and `--ease-in-out`. Paused off screen and in hidden tabs; reduced motion shows the static logo and wordmark. Brand files and rules: `docs/BRAND.md`.

## Components added on 28 Nov, second round

### Care cards (`ct-care-card`)
The one widget concept. A Care card shows what a call produced for one role. Naming: each card carries the name of the screen it lands on: Nurse board, Doctor review, Family view, Patient (the same names as the navigation). Each card has the role emoji (gently animated), the role name, one state chip, one line of what happened and a time. States are a fixed list: received, reviewing, urgent, logged, shared, private, scheduled; each maps to a `ct-status` kind, so colours stay consistent. Built only through `careCard()` in `public/js/care-card.js`; styles in `care-card.css`. Urgent shakes once; reduced motion keeps them still. Cards have no border and no shadow: the emoji tile, the role name and the state chip (icon plus word, for example the people icon with "Shared") carry the structure.

### `ct-story` role screens and `ct-stepline`
How it works has four steps (Call, Confirm, Understand and flag, Adapt and update), each with one screen for one role in a frame that fits it: patient phone, nurse board on a laptop, doctor on a tablet, family on a phone. Rows arrive in turn when a step becomes active. While the section is on screen, `ct-stepline` slides into the navbar pill: four icons with labels joined by a line that fills to the active step (`aria-current="step"`); clicking a step scrolls to it. Hidden under 900px, where the steps stack as "n of 4" sections. In the pinned layout, phone and tablet frames take their height from the space left under the step line (`calc(100vh - 17rem)`, phone capped at 32rem) instead of a fixed device shape, so a frame never runs past the dark band; on screens 720px tall or less the phone screen is scaled to 0.94 so step 4 still shows all three Care cards. Styles in `story.css`.

### `ct-lring` (languages ring)
Each language is a pill (native name, English name small) evenly spaced around a circle with the phone logo in the centre and "One call, every language" under it. A count class (`ct-lring--n4` to `--n16`) and `nth-child` rules set every angle, so no inline styles. Two staggered rings when crowded. Pills settle once on scroll in, then stay still. Styles in `langs.css`.

### `ct-walk` (guided product tour)
Left: eyebrow, headline, "Start the tour", step count and time, a thin progress bar and four numbered chapters (Patients, Families, Nurses, Doctors) with step counts. Right: a browser-style frame labelled "Live preview . sample data" showing real-looking product screens. The tour moves through 15 steps with a highlight ring and a tooltip card (Back, Next, close); arrow keys step, Escape closes. The preview keeps one height on every step (long screens scroll inside it). The card floats over the preview beside the highlighted element (right, else left, below, above, else the corner that covers it least) and glides between steps; starting the tour brings the whole frame under the navbar. On phones the card is a sheet fixed to the bottom of the screen and the preview fits the room above it. Call steps use the same handset as the Patient phone screen. Styles in `tour.css`.

### `ct-skeleton` and `ct-error-box` (Round 2 polish)
`ct-skeleton` renders rows of soft bars (`ct-skeleton__bar`) in `--color-surface-sunken` inside async regions (`[aria-busy="true"]`) of Nurse, Family, Doctor, Hospital desk and Health devices until the first data arrives, reserving height so content fades in (`.ct-loaded-fade`, `--dur-3`) with no layout shift. A slow pulse runs only under `prefers-reduced-motion: no-preference`. If the initial load fails, `ct-error-box` shows "Could not load. Check your connection." with a `Retry` button (`data-retry="1"`).

### `ct-refreshed` (live data)
Screens ask the server for new data every 2 seconds. While a real call is live the Patient phone also asks for that one call every 0.3 seconds, so a caption shows within a moment of being spoken. Every polled region is drawn through `paint()` in `public/js/lib.js`: when the markup is the same, nothing is touched, so lists never flash, hover and keyboard focus stay, and the page does not jump. When the data did change, the region is redrawn, focus returns to the same control, and the region fades in from 55% opacity over `--dur-2` with `--ease-out` (`ct-refreshed`). Lists that already mark the one changed item (new flags, a changed patient row) skip the region fade. Off under reduced motion.

### `ct-dose-chip` (read-back confirmation chip)
Rendered below `#ph-heard` on the patient phone (and in the mobile app, guided tour and hero call). Driven by `doseChipState(call)` (`none`, `pending`, `taken`, `later`, `urgent`, `stopped`, `missed`, `optOut`). Shows the meal slot, time, status icon and label at `--text-md`: "Waiting for your yes" in `confirm`, "Waiting for key 1" in `keypad`, and "Dose confirmed" with a drawn checkmark (`--dur-3`) and time pop-in on `taken`. Marked `aria-hidden="true"` so `#ph-state` announces "Dose confirmed and logged" once without duplicate live-region speech.



