# Care Taker voice lines and recorded clips

Every spoken line, in every language, lives in one file: `server/script/dose-call.js`. Edit wording there, then run `npm test` and `npm run review-sheet`.

## Clip policy

1. A recorded clip plays only for a **fixed line**: one with no name, time, medicine or number in it.
2. The clip must be an `.mp3` named after the line id, in `public/audio/<lang>/`, for example `public/audio/te/askTaken.mp3`.
3. Every other line is spoken fresh by the voice engine, so it always says the right name, time and tablet.
4. A clip that does not exist is simply skipped. Nothing breaks.

## Fixed lines (a clip can be recorded)

| Line id | English |
| --- | --- |
| `testCall` | This is a test call. |
| `wrongPerson` | Sorry to trouble you. Goodbye. |
| `askConsent` | Is this a good time to talk for a minute? |
| `askCallbackWhen` | No problem. When should I call back? For example, in 30 minutes. |
| `askTaken` | Have you taken it? |
| `postponeLimit` | We have moved this dose three times. I am telling your care team. |
| `unclear` | Sorry, I did not catch that. Did you take it, yes or no? |
| `justToBeSure` | Just to be sure. |
| `goodbye` | Take care. Goodbye. |
| `goodbyeDone` | That was the last dose of your course. Take care. Goodbye. |
| `nurseNow` | Thank you for telling me. I am letting your nurse know now. |
| `sorryUnwell` | I am sorry you are unwell. I am letting your nurse know now. |
| `call108` | If it feels serious, please call 108 or go to the hospital. |
| `nurseComing` | A nurse will call you in a few minutes. |
| `askNurse` | I cannot advise on that, but I will ask your nurse to call you. |
| `askWhyStopped` | Can you tell me why you stopped? |
| `tellingTeam` | Thank you. I am telling your care team. |
| `keypad` | You can also press 1 for yes, or 2 for no. |
| `key1` | You pressed 1. Thank you. |
| `key2` | You pressed 2. Call later. |
| `key3` | You pressed 3. Nurse. |
| `keyStopAsk` | You pressed 9. Press 9 again to stop all calls. |
| `optOut` | All right. I will stop the calls. Your care team will be told. |
| `noKey` | I did not get an answer. I am telling your care team. |
| `timeUp` | We are out of time. I am telling your care team. |

## Lines that change with the patient (always spoken fresh)

| Line id | English |
| --- | --- |
| `hello` | Hello. This is Care Taker, an automated assistant from {hospital} after-care. |
| `askIdentity` | Am I speaking with {name}? |
| `postponeOk` | Okay. I will call you again in {minutes} minutes. |
| `progress` | You are on day {n} of {total}. Your doctor asked you to complete the course. |
| `aboutDose` | I am calling about your {slot} {medicine} tablet. |
| `offerLater` | That is okay. Shall I call again in {minutes} minutes? |
| `checkStrip` | Could you check your strip? If the {slot} tablet is missing, you have taken it. |
| `askAgain` | Sorry. Please tell me again. Have you taken your {slot} tablet? |
| `tabletCheck` | Is it the {colour} {shape} tablet from the {strip} strip, {box} on the box? |
| `readback` | You took your {slot} tablet at {time}. Is that right? Say yes or press 1. |
| `confirmed` | Thank you, {name}. I have noted you took your {medicine}. |
| `nextDose` | Your next dose is {day} at {time}. I will call you then. |

Native speaker review of every language is pending. See `docs/LANGUAGE_REVIEW.md`.
