# Real sheets, packs and reports: what they taught the reader

On 18 December 2026 the owner sent photographs of real prescriptions, real medicine packs and two real lab reports, and asked that the app read things like them correctly, score what is unclear and warn when something is wrong. This file records what those photographs showed and what the reader does about each. Sample data. Not medical advice.

## What is and is not in the repository

- **Real prescriptions: not included.** They carry people's names, ages, phone numbers and hospital numbers, and this repository is public. They were used to write the rules and the test cases. The sample sheets on the screens (`public/img/rx/sample-*.jpg`) are made-up clinics and patients, drawn to show the same difficulties.
- **Real lab reports: not included.** The two sample reports (`public/img/docs/sample-*.pdf`) are rebuilt from the real result rows, with every name, number, address and lab removed and a made-up header. The rows, units and printed ranges are as the labs printed them.
- **Real packs: nine included, cropped.** `public/img/rx/pack-*.jpg` are photographs of real strips and boxes, shown in the Lens sample tray. A pack carries no patient's name. One photograph shows a hand holding a box. They show real brand packaging; remove the folder's `pack-*.jpg` files and the `real: true` entries in `public/js/lib.js` if that is not wanted. The other real packs in the table below were used as test cases: what they read as is in `server/vision/fixtures.js`, their photographs are not in the repository.

## Prescription sheets

| What the real sheets showed | What goes wrong if it is ignored | What the reader does |
|---|---|---|
| A printed letterhead (hospital, several doctors, registration numbers) above handwriting | The hospital and doctor are guessed, or left out | Reads the print first: hospital as printed, the same name in English letters, every doctor named, and the one who wrote the sheet only when that is clear. More than one doctor and none clear: the nurse is asked to choose |
| A letterhead in an Indian script and in English | The call says a name the patient does not recognise | Keeps both. The call says the name as printed in languages of that script, and the English-letter name elsewhere |
| A printed patient block (name, age, sex, date) and "valid for 15 days" in the footer | A sheet for another person, or an old one, becomes this patient's medicines | Compares the name with the patient (a stop the nurse must tick), and the date with today (ahead, past its validity, or older than 30 days) |
| Numbered lines, with the numbering starting at 5 on a second page | Lines 1 to 4 are never read | Up to four pages are read as one sheet. Numbering that starts above 1, or skips, is a warning: a page or a line is missing |
| Dose marks with two strokes, "1 - 0" | Read as three marks, with one invented | Two marks are morning and night. The note says how it was read |
| A bracket beside two lines with "x 10 days" | Only one line gets the days | The reader is told to apply a bracket to the lines it spans, and says so in its note |
| A dose written over an earlier one | The crossed-out figure is used | `struck_out` marks the line; its score cannot be above 75; the nurse sees "something on this line is crossed out or written over" |
| A line with a name and no dose (a brand that is one fixed strength) | A dose is made up, or "1 mg" from the dose mark | The dose stays empty and the line says "No dose is written on this line". The nurse may confirm it empty |
| A line with no time of day ("x 3 days, stop") | "1-0-1" is assumed | No meal slots. The line cannot start calls until the nurse chooses the times |
| A line with no number of days | 5 is assumed | The days field is empty on the board, and the line cannot start calls until the nurse enters them |
| A skin clinic sheet: lotion, shampoo, face wash, sunscreen, ointment "at night" | Eight dose calls a day asking "have you taken your shampoo", or no reminder at all for the patient who wants one | See "Things that are not swallowed" below: named from their own name, shown by how often, with reminders only if the patient wants them |
| A real sheet read live: "Face wash", "Moisturising lotion" and "Body wash" came back from the reader as tablets | A moisturiser gets a dose and a dose call | What a thing is comes from its own name, whatever form a reader gave it |
| A letterhead that reads "Viswasa DERMATOLOGY, TRICHOLOGY & COSMETIC DERMATOLOGY" | The call says the whole line as the hospital's name | The line of specialties after the name is left out: the call says "Viswasa". Words that are part of a name ("Meadow Skin and Hair Clinic") stay |
| "SOS" medicines | Called at meal times | Only when needed: never called |
| Complaints, blood pressure, "Adv: CT brain", "review after 1 month" among the lines | Read as medicines | Kept apart as notes: complaints, diagnosis, vital signs, tests advised, follow-up |
| A name that could be two brands | The wrong one is confirmed with a high score | The other names are offered to the nurse as one-tap choices. When the two readers disagree, both readings are shown and the score cannot be above 55 |
| Glare, a folded corner, part of the page outside the photo | A confident reading of half a sheet | The reader names what is wrong with the photo; each problem takes 10 off the sheet's score and gives advice on taking it again |
| A photo of a medicine pack or a lab report sent as a prescription | Saved as an empty prescription | The reader says what the photo is. The person is offered the right place for it, with no second photo |

## Things that are not swallowed

A sheet from a skin, eye, ear, chest or dental clinic is mostly things that are not tablets. Each kind below is told from the words in the product's own name; the reader's word for the form is used only when the name says nothing.

| What the sheet names | How it is told | What the nurse and the patient see | Calls |
|---|---|---|---|
| Cream, ointment, gel, balm, paste, nail lacquer | "cream", "oint", "gel", "balm" in the name | "Once a day, at night, for 10 days". No dose field | Reminders only if the patient wants them |
| Lotion, moisturiser, emollient, toner, face mask, hair or body oil | "lotion", "moisturiser", "hair oil" | How often and when | Reminders only if wanted |
| Face wash, body wash, cleanser, soap, scrub | "face wash", "cleanser" | How often and when | Reminders only if wanted |
| Shampoo, conditioner, hair wash | "shampoo" | How often and when, or "as the doctor told you" | Reminders only if wanted, and only when the sheet gives times |
| Serum, sunscreen, skin spray, dusting powder | "serum", "SPF", "body spray", "dusting powder" | How often and when | Reminders only if wanted |
| Eye, ear or nose drops; nasal spray; inhaler, rotacaps, respules | "drops", "spray", "inhaler", "respules" | Its times, worded as "used" | Called like any medicine |
| Mouthwash, gargle | "mouth wash", "gargle" | Its times, worded as "used" | Called like any medicine |
| Patch, suppository, pessary, enema | "patch", "suppository" | Its times, worded as "used" | Called like any medicine: these carry real doses |
| A gel for the stomach (an antacid) | "oral gel" and the common brand names | A liquid that is swallowed | Called like any medicine |
| Anything put on with no times on the sheet ("apply as directed") | No time of day could be read | Listed for the patient as "as the doctor told you" | None: there is nothing to remind about |

At the Nurse board the things that are put on are one list with one question for all of them: "Does the patient want reminders for these?". The nurse asks the patient. "Yes" starts reminders at the times on the sheet; "No" lists them with no calls. The patient can switch each one on or off later on the Lens. The call for one of them asks "Have you used it?", never mentions a tablet, and says "your next reminder".

Not handled yet: syrups, sachets, powders and injections are called at their times but still hear the word "tablet".

## Medicine packs

| The real pack | What it reads | What it taught |
|---|---|---|
| A strip on holographic foil | Telvas H 40/12.5, with both contents and the dates | Foil shimmers and the print runs sideways. The batch block at the edge is the clearest part: batch, made and expiry dates are also read from plain OCR text and compared with the model's reading. Two different expiry dates are reported as unsure, never as fine |
| A full strip, back side | Omlek RD SR, contents, batch, dates | The brand on the strip has one more word than a doctor would write. Against a sheet that says "Omlek RD" this is a nurse's look, not a match and not an alarm |
| A strip with pockets pushed out and the foil torn over the brand | Ferrous ascorbate and folic acid: the contents line is whole | A pack is named by its contents when the brand is gone |
| A strip cut in half | Flupistor-P: the brand is whole, the contents end in "...amol" | A fragment of a word is not a name. What remains must fit exactly one medicine on the list to count, and then it is "looks like", for the nurse |
| A narrow strip cut from the sheet | Inderal 10; the batch block is cut through | A number in the brand name can confirm a strength. With no date read the expiry is "not read", never "in date" |
| A box | Ginkoren-D with both contents | The dates are on another side: the patient is asked to show it |
| A used strip with a pen mark | Metital | Writing added by hand is kept apart from the print |
| A nearly empty strip | Redotil, one capsule left | Pockets are counted only when the front is in view |
| Half a strip torn away | Easywin-DSR, with contents and dates on the half that is left | A torn pack can still be read in full |
| A torn corner | "...and Aspirin Capsules" | The first medicine is torn off. Hard to read (58): it is said with doubt, and goes to the nurse |
| The plain side of a strip | Nothing | "Turn it over so the printed name faces the camera". The first unread photo is the patient's to take again; the second goes to the nurse |
| A box of a skin spray | Acnelude body acne spray | Not a tablet. Read by its printed name like anything else |
| Three strips in one photo | Each of the three | Every pack is checked on its own. The patient gets one answer listing all three, the nurse one flag |

Rules that came out of trying to break the pack check:

1. The name on the sheet being somewhere on the pack is not enough. Telma H is not Telma; a combination is not the single medicine; a slow-release form is not the plain one.
2. Amoxiclav 625 is the pack that prints 500 mg and 125 mg. One number on a sheet can be the sum of two on a pack, when both are in the same unit.
3. Nothing is ever worked out from the colour, shape or size of a tablet.
4. A pack never logs a dose. It shows what was in the patient's hand.

## Lab reports

| What the real reports showed | What the reader does |
|---|---|
| Sixty to seventy rows across panels (blood count, lipids, liver, kidney, thyroid, vitamins) | Copies every row as printed: test, value, unit, range, and the panel it sits under. Keeps the rows of one panel together |
| Values marked H or L, or printed in bold | Marks the row from the report's own mark |
| Values outside the printed range with no mark | Marks the row when the range is one plain range ("13.0 - 17.0", "< 200") and the value is outside it |
| Ranges written in words ("Deficient: below 20, Sufficient: 30 to 100") | Not worked out. The row is shown with its range and no mark |
| Method names, interpretation tables, explanatory paragraphs | Left out |
| The patient's name on the report | Compared with the patient. A different name is said plainly to the nurse and the patient: "check it is this patient's" |
| A report the reader cannot read | Kept as a file all the same, and marked as not read. One a patient sent still reaches the nurse's board |

The app says "Above range" or "Below range" against the range the lab printed. It never says what a result means, in any screen or flag.

## How to try a real photo yourself

```
npm run analyze -- sheet.jpg
npm run analyze -- page1.jpg page2.jpg --kind sheet --patient "Name on our record"
npm run analyze -- strip.jpg --kind pack --reader both
npm run analyze -- report.pdf --kind report
npm run analyze -- --prompt sheet
```

It uses the same reader as the app and prints who was asked, what was copied off the page, the reading, the score with its reasons and the warnings. Nothing is saved. It needs `GEMINI_API_KEY` or `OPENAI_API_KEY` (and `SARVAM_API_KEY` for the OCR step) in the environment or in a `.env` file. With no key, `npm run analyze -- --sample neuro` shows a named sample.
