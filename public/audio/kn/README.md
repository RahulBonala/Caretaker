# Kannada voice clips (`public/audio/kn/`)

Recorded clips for calls in Kannada. Each file is one exact sentence, so only lines that never change are recorded. This folder is expected to hold these 28 files, all mono MP3, each under 10 seconds:

- every call line with no placeholder (`<lineId>.mp3`)
- `askTaken`, `askAgain` and `unclear` once per meal slot (`<lineId>.<slot>.mp3`, slots: breakfast, lunch, dinner, night)
- `intro.mp3`, recorded for Sample City Hospital; it plays only when the hospital is Sample City Hospital

Every other line carries a value (a time, a day, minutes or a medicine) and is always spoken by Sarvam, if its key is set, or the browser voice. The rules are in `public/js/clip-policy.mjs`. The wording below comes from `server/lang/kn.json`; if a line changes there, record it again.

| File | Line (Kannada) | English |
|---|---|---|
| `askAgain.breakfast.mp3` | ಕ್ಷಮಿಸಿ. ಮತ್ತೊಮ್ಮೆ ಹೇಳಿ. ನಿಮ್ಮ ಬೆಳಗಿನ ತಿಂಡಿಯ ನಂತರದ ಮಾತ್ರೆಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿರಾ? | Sorry. Please tell me again. Have you taken your after-breakfast tablets? |
| `askAgain.dinner.mp3` | ಕ್ಷಮಿಸಿ. ಮತ್ತೊಮ್ಮೆ ಹೇಳಿ. ನಿಮ್ಮ ರಾತ್ರಿ ಊಟದ ನಂತರದ ಮಾತ್ರೆಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿರಾ? | Sorry. Please tell me again. Have you taken your after-dinner tablets? |
| `askAgain.lunch.mp3` | ಕ್ಷಮಿಸಿ. ಮತ್ತೊಮ್ಮೆ ಹೇಳಿ. ನಿಮ್ಮ ಮಧ್ಯಾಹ್ನದ ಊಟದ ನಂತರದ ಮಾತ್ರೆಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿರಾ? | Sorry. Please tell me again. Have you taken your after-lunch tablets? |
| `askAgain.night.mp3` | ಕ್ಷಮಿಸಿ. ಮತ್ತೊಮ್ಮೆ ಹೇಳಿ. ನಿಮ್ಮ ರಾತ್ರಿಯ ಮಾತ್ರೆಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿರಾ? | Sorry. Please tell me again. Have you taken your bedtime tablets? |
| `askCallbackWhen.mp3` | ನಾನು ಯಾವಾಗ ಮತ್ತೆ ಕರೆ ಮಾಡಲಿ? | When should I call back? |
| `askTaken.breakfast.mp3` | ನೀವು ಊಟ ಮಾಡಿದಿರಾ? ನಿಮ್ಮ ಬೆಳಗಿನ ತಿಂಡಿಯ ನಂತರದ ಮಾತ್ರೆಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿರಾ? | Have you eaten? Have you taken your after-breakfast tablets? |
| `askTaken.dinner.mp3` | ನೀವು ಊಟ ಮಾಡಿದಿರಾ? ನಿಮ್ಮ ರಾತ್ರಿ ಊಟದ ನಂತರದ ಮಾತ್ರೆಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿರಾ? | Have you eaten? Have you taken your after-dinner tablets? |
| `askTaken.lunch.mp3` | ನೀವು ಊಟ ಮಾಡಿದಿರಾ? ನಿಮ್ಮ ಮಧ್ಯಾಹ್ನದ ಊಟದ ನಂತರದ ಮಾತ್ರೆಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿರಾ? | Have you eaten? Have you taken your after-lunch tablets? |
| `askTaken.night.mp3` | ನೀವು ಊಟ ಮಾಡಿದಿರಾ? ನಿಮ್ಮ ರಾತ್ರಿಯ ಮಾತ್ರೆಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿರಾ? | Have you eaten? Have you taken your bedtime tablets? |
| `askWhyStopped.mp3` | ನೀವು ಯಾಕೆ ನಿಲ್ಲಿಸಿದಿರಿ ಎಂದು ಹೇಳಬಹುದೇ? | Can you tell me why you stopped? |
| `confirmAsk.mp3` | ಸರಿಯೇ? ಹೌದು ಎನ್ನಿ ಅಥವಾ 1 ಒತ್ತಿ. | Is that right? Say yes or press 1. |
| `confirmed.mp3` | ಧನ್ಯವಾದಗಳು. ನಾನು ಬರೆದುಕೊಂಡಿದ್ದೇನೆ. | Thank you. I have written it down. |
| `confirmedNeutral.mp3` | ಡೋಸ್ ದಾಖಲಾಗಿದೆ. | Dose recorded. |
| `goodbyeDone.mp3` | ಆರೋಗ್ಯದಿಂದಿರಿ. ಇದು ನಿಮ್ಮ ಕೋರ್ಸ್‌ನ ಕೊನೆಯ ಡೋಸ್. | Take care. This was the last dose of your course. |
| `goodbyeDoneNeutral.mp3` | ಇದು ಕೋರ್ಸ್‌ನ ಕೊನೆಯ ಡೋಸ್. | That was the last dose of the course. |
| `intro.mp3` | ನಮಸ್ಕಾರ, ನಾನು ಕೇರ್ಟೇಕರ್, Sample City Hospital ಪರವಾಗಿ ಕರೆ ಮಾಡುತ್ತಿರುವ ಸ್ವಯಂಚಾಲಿತ ಸಹಾಯಕ. | Hello, this is Caretaker, an automated assistant calling for Sample City Hospital. |
| `introInbound.mp3` | ನಮಸ್ಕಾರ, ನಾನು ಕೇರ್ಟೇಕರ್, ಒಂದು ಸ್ವಯಂಚಾಲಿತ ಸಹಾಯಕ. | Hello, this is Caretaker, an automated assistant. |
| `keypad.mp3` | ದಯವಿಟ್ಟು ಕೀಪ್ಯಾಡ್ ಬಳಸಿ. ತೆಗೆದುಕೊಂಡಿದ್ದರೆ 1. ನಂತರ ಕರೆಗೆ 2. ನರ್ಸ್‌ಗೆ 3. | Please use the keypad. Press 1 if you have taken it. Press 2 to call later. Press 3 to talk to a nurse. |
| `noKey.mp3` | ನನಗೆ ಉತ್ತರ ಸಿಗಲಿಲ್ಲ. ನಿಮ್ಮ ಆರೈಕೆ ತಂಡಕ್ಕೆ ತಿಳಿಸುತ್ತಿದ್ದೇನೆ. | I did not get an answer. I am telling your care team. |
| `notTakenOffer.mp3` | ಈಗ ತೆಗೆದುಕೊಳ್ಳುತ್ತೀರಾ? ನಾನು 30 ನಿಮಿಷಗಳ ನಂತರ ಮತ್ತೆ ಕರೆ ಮಾಡಬಹುದು. | Will you take it now? I can call back in 30 minutes. |
| `nurseShortly.mp3` | ಶೀಘ್ರದಲ್ಲೇ ಒಬ್ಬ ನರ್ಸ್ ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತಾರೆ. | A nurse will call you shortly. |
| `optOut.mp3` | ಸರಿ. ನಾನು ಕರೆಗಳನ್ನು ನಿಲ್ಲಿಸುತ್ತೇನೆ. ನಿಮ್ಮ ಆರೈಕೆ ತಂಡಕ್ಕೆ ತಿಳಿಸಲಾಗುವುದು. | All right. I will stop the calls. Your care team will be told. |
| `postponeLimit.mp3` | ಈ ಡೋಸ್ ಮೂರು ಬಾರಿ ಮುಂದೂಡಲಾಗಿದೆ. ನಿಮ್ಮ ಆರೈಕೆ ತಂಡಕ್ಕೆ ತಿಳಿಸುತ್ತಿದ್ದೇನೆ. | We have moved this dose three times. I am telling your care team. |
| `tellingTeam.mp3` | ಧನ್ಯವಾದಗಳು. ನಿಮ್ಮ ಆರೈಕೆ ತಂಡಕ್ಕೆ ತಿಳಿಸುತ್ತಿದ್ದೇನೆ. | Thank you. I am telling your care team. |
| `unclear.breakfast.mp3` | ಕ್ಷಮಿಸಿ, ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ನಿಮ್ಮ ಬೆಳಗಿನ ತಿಂಡಿಯ ನಂತರದ ಮಾತ್ರೆಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿರಾ? | Sorry, I did not hear that clearly. Have you taken your after-breakfast tablets? |
| `unclear.dinner.mp3` | ಕ್ಷಮಿಸಿ, ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ನಿಮ್ಮ ರಾತ್ರಿ ಊಟದ ನಂತರದ ಮಾತ್ರೆಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿರಾ? | Sorry, I did not hear that clearly. Have you taken your after-dinner tablets? |
| `unclear.lunch.mp3` | ಕ್ಷಮಿಸಿ, ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ನಿಮ್ಮ ಮಧ್ಯಾಹ್ನದ ಊಟದ ನಂತರದ ಮಾತ್ರೆಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿರಾ? | Sorry, I did not hear that clearly. Have you taken your after-lunch tablets? |
| `unclear.night.mp3` | ಕ್ಷಮಿಸಿ, ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ನಿಮ್ಮ ರಾತ್ರಿಯ ಮಾತ್ರೆಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿರಾ? | Sorry, I did not hear that clearly. Have you taken your bedtime tablets? |
