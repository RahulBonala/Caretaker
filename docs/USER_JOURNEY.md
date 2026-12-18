# User journey and personas: prescription scan, nurse check, packs, reports and the phone lens

This is the journey the Vision Hack build supports, written from the people in it. One rule runs through every step: the software reads, asks and writes down; a person decides. Sample data throughout. Not medical advice.

## The people, and what each one needs from a screen

### Ramesh Kumar, 58, the patient
- Going home after a heart check-up with five medicines on a printed sheet. One dose was corrected by hand.
- Speaks Telugu at home. Has a smartphone and reading glasses. Lives with his wife; his daughter is in another city.
- Wants: to know he is taking the right tablet at the right time, without calling the hospital for every doubt.
- Worries: "Did I set this up right? Which strip is the after-lunch one? Did I already take it?"
- What good looks like: he answers one short call or lens check-in per dose in Telugu, and a nurse rings him when something is off.

### Lakshmi Devi, 67, the patient with a keypad phone
- No camera, no app. She is why the phone call stays the base of the product.
- Everything the nurse checks for Ramesh is checked for her too; she simply answers by voice or keys.
- When her son visits with a smartphone, the Lens works for her: five large tiles, one thing each, her own language under every line, and a person one tap away.

### Meera, 7, and her mother Sunita
- A child does not answer a dose call or hold up a strip. Her mother does.
- The desk asks for the mother's phone and name when a child's age is typed. The Lens says at the top that a parent or carer holds the phone, and what it hears is recorded as "Reported by a carer".
- Still open: the call itself asks for Meera by name. A carer version of the spoken lines, in eleven languages, needs writing and a native review.

### Asha, the ward nurse
- Looks after about thirty discharged patients beside her ward work.
- Wants: nobody starts a course from a misread sheet, and the patient who needs her now is at the top of her list.
- Worries: a model reading "10 ml" as "70 ml"; a number made up to fill a gap; a symptom buried under missed-call notices.
- What good looks like: she checks a sheet against its photo in under a minute. Each line tells her how sure the reading is and why. Anything the sheet did not say is an empty field she fills, never a guess she has to spot.

### Kavya, the daughter
- Sees the shared family view: doses confirmed, and that the care team is following up. She does not see private symptom words, and she does not see lab reports.

### The doctor at the next visit
- Has four minutes. Wants one page: what the patient is on and who prescribed it, whether it was taken, the latest readings, and the reports since last time with the results outside range at the top.
- The app copies and counts. It never tells the doctor, or anyone, what a result means.

## How the screens were shaped for them

| Who | What their situation asks for | What the screen does |
|---|---|---|
| An older patient | Poor sight, unsteady hands, worry about doing it wrong | Five tiles, each at least 44 px, one line of words that never breaks inside a word. One question at a time. Their language first, English under it. A wrong step is never punished: a photo that cannot be read is theirs to take again, with one line on how |
| Any patient | Fear when something is flagged | A flag is said in plain words with what happens next: "Your nurse has been told and has the photo". No medical judgement, no red wall of text. Emergency: call 108 is always on the screen |
| A patient with a doubt about the reading | The machine may be wrong | A name read with doubt is said with doubt: "It was hard to read, and seems to say". A sample reading always says it is a sample |
| The nurse | Many patients, little time, the cost of one wrong line | The photo stays beside the lines. The score is one figure with its reasons. What needs her is at the top; what is missing is empty and marked; what a patient sent from home always needs her tick. One open flag per thing, however often a patient taps |
| The doctor | One patient, one page | The visit pack: medicines with the sheet and doctor they came from, the week, readings, reports. Prints as that page alone |
| A parent or carer | Acting for someone else | The screens say who is answering, and the record says so too |

## The journey

| Step | Who acts | What the software does | The human check | What is written down |
|---|---|---|---|---|
| 1. Discharge desk | Nurse photographs the sheet, up to four pages, and any reports | Sarvam OCR reads the text. Gemini and ChatGPT each read the photo by the same steps, and the two readings are compared. Each line gets a score with reasons; the sheet is checked for the wrong name, an old date, a missing page. The letterhead gives the hospital and doctor, and the desk shows how the call will greet the patient | The nurse sees the photo beside the lines before saving. A sheet in another person's name is stopped until she ticks that it is right. Consent is ticked and named | Who scanned, when, which readers read it, the lines as written |
| 2. Nurse board | Nurse checks each line against the photo | Shows the photo beside editable fields, with the score and its reasons. Offers the other names a line could be. Things put on the skin or hair are one short list with one question, "Does the patient want reminders for these?", and one OK confirms the sheet. Medicines only when needed, and products with no times on the sheet, get no calls | An unclear or high-risk line, and every line a patient sent from home, starts calls only after her tick. A line with no time of day or no number of days cannot start until she fills it in. The server refuses otherwise | Every correction (field, from, to, who, when) and who checked which line |
| 3. Patient phone | Nobody: it arrives | The confirmed medicines appear on the patient's phone and on the Lens, with meal times in the patient's language. The Lens shows the doctor and hospital each one came from. The photo of the sheet is deleted | The list only ever holds what a nurse confirmed | Who confirmed each medicine |
| 4. Dose time | Patient answers the call, or the same check-in on the lens, hands-free | The greeting names the hospital on the prescription. Asks who is speaking, if it is a good time, and about the dose. Reads it back | The patient says yes, and yes again to the read-back. Nothing else logs a dose | "Taken (self reported)", the words said |
| 5. Which strip is it? | Patient holds a pack up to the camera | Reads only the printed words, off one pack or several. Compares each with the checked prescription: on it, another brand, a close name that is not the same, another strength, not on it, could not be read. Checks the expiry date against today | Anything that is not a plain match goes to the nurse with the photo. The app never tells the patient what to do with a medicine | What the pack read, the answer, the flag raised |
| 6. A new sheet or a report from home | Patient photographs it | A sheet is read and shown back in plain words, then waits for the nurse. A report is kept as a file, its results copied as printed and marked against the printed range | The nurse ticks every line of a sheet from home. The doctor reads the report | The file, the rows, who added it and when |
| 7. Something is off | Patient says it, shows it, or asks | Symptom words end the check-in without logging the dose and raise a flag. A question is never answered by the software | The nurse calls back. The patient hears that a nurse will call, and the 108 line when it sounds serious | The exact words, the photo, the severity, the medicines the patient is on |
| 8. No network | Patient uses the lens anyway | The phone keeps the medicines and the questions. Answers and photos wait on the phone. Words that mean "get a nurse" are understood on the phone | The same rules read every kept answer when it arrives. A kept "yes" is not a logged dose until then | That it was answered with no network, and when it arrived |
| 9. Closing the loop | Nurse works the flags | Flags are sorted Emergency, Urgent, Soon, Routine, then by the longest wait | A flag closes only with what was done. "No action needed" has to say why | Outcome, reason, who, when. The patient's photo is deleted on close |
| 10. The next visit | Doctor opens the visit pack | One page: checked medicines with their sheets, the last seven days, latest readings, reports with the rows outside range first | The doctor reads and decides | Nothing new |

## Where a person is always in the loop

| The software does this alone | Only a person does this |
|---|---|
| Reads a photo into draft lines, compares two readings and scores each line | Decides a draft is right and starts calls |
| Leaves a missing time of day or number of days empty | Chooses the times and enters the days |
| Flags high-risk medicines and risky pairs from a fixed list | Confirms a high-risk or unclear line, with a tick that is kept |
| Reads the hospital and doctor off the letterhead | Corrects them when the reading is wrong |
| Asks the dose questions and reads the answer back | Says the dose was taken |
| Compares the printed words on a pack with the prescription | Decides what a mismatch means and what the patient should do |
| Copies a lab report's rows and marks them against the printed range | Says what a result means |
| Sorts flags by severity from fixed rules | Calls the patient, refers to the doctor, closes the flag |
| Keeps answers on the phone with no network | Nothing is logged from them until the rules have read them |

## What is self reported, and how it is recorded

Everything a patient says or shows is self reported and labelled so on the Nurse board ("From the phone lens"), in the visit pack and on the Lens screen. For a child under 13 the label is "Reported by a carer".

- Dose check-in: the result, the dose slot and medicine, the words said, whether it was answered with no network.
- Pack shown to the camera: what each pack reads, the answer, and the flag it raised if any. A photo shows what is in the patient's hand, not that it was swallowed, and the record says so.
- Question for the nurse: the exact words and whether a photo came with it.

## What the software never does

1. Log a dose as taken without the patient's yes and a read-back yes.
2. Start calls from a scanned sheet before a nurse confirms it.
3. Invent a dose, a unit, a time of day or a number of days that the sheet does not give.
4. Work out a medicine from a tablet's colour, shape or size.
5. Pass a close relative of a medicine (another word in the name, other contents) as the medicine on the sheet.
6. Tell a patient to take, skip or change a medicine. Health questions go to the nurse.
7. Say what a lab result means.
8. Keep a photo after its job is done: a sheet photo goes when its last line is checked, a patient's photo when its flag is closed.
9. Swap a real photo it could not read for a sample reading.

## Edge cases the journey covers

- The sheet has a medicine "only when needed", or a shampoo, a cream, a sunscreen: kept for the nurse to see, listed for the patient once checked, never called.
- A blood thinner and a pain reliever are on one sheet: both are marked for the nurse.
- The reader is unsure of one field: only that field is highlighted, with a sentence on what it most likely says.
- The two readers read a name differently, even by one letter or a suffix: one line, both names, a score that cannot be above 55.
- The sheet is in another person's name, dated in the future, past its validity, or its numbering starts at 5: a warning on the whole sheet; the first is a stop a nurse must tick.
- No reader answers in time: the desk says the sheet could not be read and the nurse types it. A patient's own photo goes to the nurse as a photo.
- The patient shows the wrong pack, a torn corner, the plain side of a strip, three strips at once, an expired strip, or Telma H for Telma: each gets its own plain answer, none of them a logged dose.
- The patient taps Send five times, or holds the same wrong pack up again and again: one flag. A fourth sheet sent from home waits until the nurse has looked at one.
- A report carries another person's name: kept, and said plainly to the nurse and the patient.
- The patient says "yes, but I cannot breathe": the emergency words win over the yes, in English, Hindi, Telugu, Tamil and Kannada.
- The phone is offline at dose time: the check-in still happens and arrives later, once.
- Someone types a name sixty letters long, or pastes markup where a name goes: the page keeps its shape and shows it as text.
