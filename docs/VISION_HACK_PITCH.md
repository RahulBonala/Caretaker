# Vision Hack pitch pack: Care Taker Lens

Vision Hack, presented by Lenskart and powered by GrowthX, Saturday 19 December 2026, Bengaluru. Sample data. Not medical advice.

## Track

Track 1, AI + Hardware: an assistant for B by Lenskart smart glasses that sees, hears and remembers, and keeps working through the phone with no network.

| The track asks for | What Care Taker Lens shows |
|---|---|
| Sees | Reads a photographed prescription, up to four pages, into a regimen with a score and reasons for every line. Reads the printed words on a medicine pack (whole, used, cut or torn, one or several) and compares them with that regimen. Copies a lab report's results as printed |
| Hears | The dose check-in by voice, in the patient's own language, with a read-back before anything is logged |
| Remembers | The nurse-confirmed medicines with the doctor and hospital each came from, today's doses, what was said, and the patient's reports for the next doctor visit |
| Works with no network | The phone keeps the medicines and the questions, understands the words that mean "get a nurse", keeps the answers and sends them once the network is back |

Be exact about this on stage: today the phone's camera and microphone stand in for the glasses. Nothing runs on B glasses yet.

## One line

The glasses an older person already needs can also be the thing that checks they took the right medicine, with a nurse behind every decision.

## Why this is Lenskart's problem

- B by Lenskart ships with a 12 MP camera, a Gemini-powered assistant and support for more than 40 languages, at an early access price of Rs 22,000. Source: https://gadgets.beebom.com/news/b-by-lenskart-ai-smart-glasses-launched-in-india
- Lenskart has said it is opening the B platform to developers. Source: https://www.digit.in/news/wearable-devices/lenskart-announces-b-by-lenskart-ai-smartglasses-with-gemini-2-5-live-assistant-to-launch-next-month.html
- Near-vision need is large and unmet. In the Andhra Pradesh Eye Disease Study, 55.3% of adults aged 30 and over had presbyopia, and only 30% of them were using spectacles. Source: https://dspace.uohyd.ac.in/handle/1/6714
- Medicines are often not taken as prescribed. A secondary analysis of WHO SAGE Wave 2 data found an average adherence rate of 51% across 2,840 Indian patients with one or more chronic conditions. Source: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10603298/

Say the eyewear number as it is: many older Indians need near-vision glasses and most do not have them yet. Do not say most older adults already wear glasses. That claim came from an earlier chat and its source did not hold up.

Not checked by me, so do not quote them as fact: the per-minute Twilio and Sarvam prices and the "Rs 372 per course" cost in the earlier Gemini chat. Check the current price pages before putting a number on a slide.

## The story in three beats

1. Ramesh goes home with five medicines. One dose was corrected by pen. Today a nurse retypes that sheet, or nobody does.
2. One photo. Two readers read the sheet by the same steps and are compared line by line. The pen correction is marked, every line has a score with its reasons, and nothing starts until Nurse Asha has checked each line against the photo. The call then greets Ramesh from the hospital printed on his own prescription.
3. At dose time Ramesh answers in Telugu, hands-free, and shows the pack. The next day he says he has chest pain. The dose is not logged, and Asha sees an Emergency flag with his exact words.

## Demo script, about three minutes

Before you start: open Nurse board and hold "Hold to reset sample data" (it removes every patient added since the samples). Keep two tabs open: Lens and Nurse board. The simulation runs by itself and speaks: turn the sound on.

1. Overview page. Scroll to the Lens strip under the role tiles. Press "Run the simulation". Say: "Every step you are about to see runs on the real screens and rules, on a made-up patient."
2. Steps 1 to 3 play: the photo, what was read, the drafts. Point at the line marked "Check the dose". Say: "The printed 50 was struck through and 25 written by hand. It is marked, and it cannot start calls until a nurse ticks it."
3. Steps 4 and 5: the nurse confirms, the medicines land on the patient's phone. Say: "The photo is deleted the moment the last line is checked."
4. Step 6: the check-in in Telugu, the pack held up, logged as taken. Say: "Only the printed words are read. We never work out a tablet from its colour or shape. And it is logged as self reported."
5. Step 7: chest pain. Say: "He said yes first. The emergency words win. Nothing is logged as taken."
6. Press "Open the Nurse board". Show the Emergency flag at the top, his words in Telugu, and the medicines he is on. Press Close: show that it asks what was done.
7. If there is time, the offline proof: on Lens tick "Work with no network", start a check-in, answer yes, yes, then type "I took it but I feel dizzy". Show the Call 108 button and "Kept on this phone". Untick it: show the toast as it is sent.
8. If there is time, the pack check: Lens, "Check a medicine", "Try a sample photo". Pick "Three strips at once", then "The plain side". Say: "These are photographs of real strips. Each pack is read on its own, a name read with doubt is said with doubt, and the nurse gets one flag, not three. The plain side has no name to read, so the patient is asked to turn it over. Nothing is guessed from the look of a tablet."
9. If there is time, the hospital on the prescription: Hospital desk, "Try a sample sheet", "Out-patient slip". Point at "Each call about these medicines begins" and the hospital name in it. Change the name in the box and show the greeting follow.
10. If there is time, the visit pack: Doctor, "Visit pack", Arjun. Say: "One patient on one page for the next visit. Results are copied as the lab printed them. We mark what is outside the printed range and never say what it means."
11. If there is time, the live read: Hospital desk, "Take or choose a photo", a real sheet. Say which readers read it from the line under the button. Or from a terminal: `npm run analyze -- sheet.jpg`.

If the network is poor, the simulation still runs from a sample reading. If it stops, the bar says why.

## Questions you will get

- "Does it run on the glasses?" No. The phone camera and microphone stand in. The Lens screen is the surface we would move to B, and everything behind it is an API.
- "Is the reading accurate enough?" It does not have to be perfect, because a draft never starts calls. Two readers are compared and every line is scored from 0 to 100 with reasons. Unclear fields, high-risk medicines and anything a patient sent from home need a nurse's tick, and the server refuses without it. What the sheet does not say is left empty, never filled in.
- "What about names that look alike?" Two readers agree on a name only when it is the same name. Telma and Telma H, one suffix apart, are shown to the nurse as two readings. The same rule guards the pack check: a pack of Telma H is never passed as the Telma on the sheet.
- "What if the model is down?" Sarvam OCR reads the text; Gemini and ChatGPT both read the photo. If one is down the other's reading is used and marked as one reader only. If none answers, the desk says so and the nurse types the sheet. A real photo is never swapped for a sample.
- "Can it tell me which tablet to take?" No, on purpose. It compares printed words with the prescription and sends anything else to the nurse.
- "What works offline?" The medicines, the questions, the emergency words and the queue. Speech recognition in the browser needs a network, so offline answers are taps or typing.
- "Who pays?" The hospital, per ward. Anchor on a nurse's follow-up time and avoided readmissions. Give no price until a pilot has measured the flag rate.
- "Is this a medical device?" It is a prototype on sample data. Triage-like software may fall under medical device rules, and real patients need ethics review and clinician sign-off first.

## Ask the hosts at kickoff

1. May a team build on a prototype it already has, or must all code be written in the eight hours?
2. Is there a B glasses unit or SDK to build against?
3. Team size, judging criteria, what to submit (demo, repository or deck), and when demos start.
4. Who owns the code and ideas built on the day.

## The honest gaps to say out loud if asked

- The reading pipeline is written to the published Sarvam, Gemini and OpenAI APIs and tested with those services stubbed. It has not been run against live keys from where it was built. Run it tonight on the deployed site with the sample sheets, one real sheet and one real strip, and from a terminal with `npm run analyze`.
- For a child, the call now asks the parent or carer about the child by name. Those lines, like every line added since November, wait for a native speaker's review in eleven languages.
- Creams, washes and shampoos get reminders only if the patient wants them, and a reminder is still a phone call. A product with no times on the sheet is listed for the patient.
- One medicine per check-in: a patient with four medicines at breakfast gets four. Merging them into one is next.
- New on-screen labels on the Lens are in English. Care Taker's spoken lines reuse the lines already written in eleven languages.
- "I do not have chest pain" still goes to the nurse. A needless call back is the safe mistake.
