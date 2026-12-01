# English voice clips (`public/audio/en/`)

Recorded clips for calls in English. Each file is one exact sentence, so only lines that never change are recorded. This folder is expected to hold these 28 files, all mono MP3, each under 10 seconds:

- every call line with no placeholder (`<lineId>.mp3`)
- `askTaken`, `askAgain` and `unclear` once per meal slot (`<lineId>.<slot>.mp3`, slots: breakfast, lunch, dinner, night)
- `intro.mp3`, recorded for Sample City Hospital; it plays only when the hospital is Sample City Hospital

Every other line carries a value (a time, a day, minutes or a medicine) and is always spoken by Sarvam, if its key is set, or the browser voice. The rules are in `public/js/clip-policy.mjs`. The wording below comes from `server/lang/en.json`; if a line changes there, record it again.

| File | Line |
|---|---|
| `askAgain.breakfast.mp3` | Sorry. Please tell me again. Have you taken your after-breakfast tablets? |
| `askAgain.dinner.mp3` | Sorry. Please tell me again. Have you taken your after-dinner tablets? |
| `askAgain.lunch.mp3` | Sorry. Please tell me again. Have you taken your after-lunch tablets? |
| `askAgain.night.mp3` | Sorry. Please tell me again. Have you taken your bedtime tablets? |
| `askCallbackWhen.mp3` | When should I call back? |
| `askTaken.breakfast.mp3` | Have you eaten? Have you taken your after-breakfast tablets? |
| `askTaken.dinner.mp3` | Have you eaten? Have you taken your after-dinner tablets? |
| `askTaken.lunch.mp3` | Have you eaten? Have you taken your after-lunch tablets? |
| `askTaken.night.mp3` | Have you eaten? Have you taken your bedtime tablets? |
| `askWhyStopped.mp3` | Can you tell me why you stopped? |
| `confirmAsk.mp3` | Is that right? Say yes or press 1. |
| `confirmed.mp3` | Thank you. I have written it down. |
| `confirmedNeutral.mp3` | Dose recorded. |
| `goodbyeDone.mp3` | Take care. This was the last dose of your course. |
| `goodbyeDoneNeutral.mp3` | That was the last dose of the course. |
| `intro.mp3` | Hello, this is Caretaker, an automated assistant calling for Sample City Hospital. |
| `introInbound.mp3` | Hello, this is Caretaker, an automated assistant. |
| `keypad.mp3` | Please use the keypad. Press 1 if you have taken it. Press 2 to call later. Press 3 to talk to a nurse. |
| `noKey.mp3` | I did not get an answer. I am telling your care team. |
| `notTakenOffer.mp3` | Will you take it now? I can call back in 30 minutes. |
| `nurseShortly.mp3` | A nurse will call you shortly. |
| `optOut.mp3` | All right. I will stop the calls. Your care team will be told. |
| `postponeLimit.mp3` | We have moved this dose three times. I am telling your care team. |
| `tellingTeam.mp3` | Thank you. I am telling your care team. |
| `unclear.breakfast.mp3` | Sorry, I did not hear that clearly. Have you taken your after-breakfast tablets? |
| `unclear.dinner.mp3` | Sorry, I did not hear that clearly. Have you taken your after-dinner tablets? |
| `unclear.lunch.mp3` | Sorry, I did not hear that clearly. Have you taken your after-lunch tablets? |
| `unclear.night.mp3` | Sorry, I did not hear that clearly. Have you taken your bedtime tablets? |
