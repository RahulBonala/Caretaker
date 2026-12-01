# Punjabi voice clips (`public/audio/pa/`)

Recorded clips for calls in Punjabi. Each file is one exact sentence, so only lines that never change are recorded. This folder is expected to hold these 28 files, all mono MP3, each under 10 seconds:

- every call line with no placeholder (`<lineId>.mp3`)
- `askTaken`, `askAgain` and `unclear` once per meal slot (`<lineId>.<slot>.mp3`, slots: breakfast, lunch, dinner, night)
- `intro.mp3`, recorded for Sample City Hospital; it plays only when the hospital is Sample City Hospital

Every other line carries a value (a time, a day, minutes or a medicine) and is always spoken by Sarvam, if its key is set, or the browser voice. The rules are in `public/js/clip-policy.mjs`. The wording below comes from `server/lang/pa.json`; if a line changes there, record it again.

| File | Line (Punjabi) | English |
|---|---|---|
| `askAgain.breakfast.mp3` | ਮਾਫ਼ ਕਰਨਾ। ਦੁਬਾਰਾ ਦੱਸੋ। ਕੀ ਤੁਸੀਂ ਆਪਣੀਆਂ ਨਾਸ਼ਤੇ ਤੋਂ ਬਾਅਦ ਦੀਆਂ ਗੋਲੀਆਂ ਲੈ ਲਈਆਂ? | Sorry. Please tell me again. Have you taken your after-breakfast tablets? |
| `askAgain.dinner.mp3` | ਮਾਫ਼ ਕਰਨਾ। ਦੁਬਾਰਾ ਦੱਸੋ। ਕੀ ਤੁਸੀਂ ਆਪਣੀਆਂ ਰਾਤ ਦੇ ਖਾਣੇ ਤੋਂ ਬਾਅਦ ਦੀਆਂ ਗੋਲੀਆਂ ਲੈ ਲਈਆਂ? | Sorry. Please tell me again. Have you taken your after-dinner tablets? |
| `askAgain.lunch.mp3` | ਮਾਫ਼ ਕਰਨਾ। ਦੁਬਾਰਾ ਦੱਸੋ। ਕੀ ਤੁਸੀਂ ਆਪਣੀਆਂ ਦੁਪਹਿਰ ਦੇ ਖਾਣੇ ਤੋਂ ਬਾਅਦ ਦੀਆਂ ਗੋਲੀਆਂ ਲੈ ਲਈਆਂ? | Sorry. Please tell me again. Have you taken your after-lunch tablets? |
| `askAgain.night.mp3` | ਮਾਫ਼ ਕਰਨਾ। ਦੁਬਾਰਾ ਦੱਸੋ। ਕੀ ਤੁਸੀਂ ਆਪਣੀਆਂ ਰਾਤ ਦੀਆਂ ਗੋਲੀਆਂ ਲੈ ਲਈਆਂ? | Sorry. Please tell me again. Have you taken your bedtime tablets? |
| `askCallbackWhen.mp3` | ਮੈਂ ਦੁਬਾਰਾ ਕਦੋਂ ਫ਼ੋਨ ਕਰਾਂ? | When should I call back? |
| `askTaken.breakfast.mp3` | ਕੀ ਤੁਸੀਂ ਖਾਣਾ ਖਾ ਲਿਆ? ਕੀ ਤੁਸੀਂ ਆਪਣੀਆਂ ਨਾਸ਼ਤੇ ਤੋਂ ਬਾਅਦ ਦੀਆਂ ਗੋਲੀਆਂ ਲੈ ਲਈਆਂ? | Have you eaten? Have you taken your after-breakfast tablets? |
| `askTaken.dinner.mp3` | ਕੀ ਤੁਸੀਂ ਖਾਣਾ ਖਾ ਲਿਆ? ਕੀ ਤੁਸੀਂ ਆਪਣੀਆਂ ਰਾਤ ਦੇ ਖਾਣੇ ਤੋਂ ਬਾਅਦ ਦੀਆਂ ਗੋਲੀਆਂ ਲੈ ਲਈਆਂ? | Have you eaten? Have you taken your after-dinner tablets? |
| `askTaken.lunch.mp3` | ਕੀ ਤੁਸੀਂ ਖਾਣਾ ਖਾ ਲਿਆ? ਕੀ ਤੁਸੀਂ ਆਪਣੀਆਂ ਦੁਪਹਿਰ ਦੇ ਖਾਣੇ ਤੋਂ ਬਾਅਦ ਦੀਆਂ ਗੋਲੀਆਂ ਲੈ ਲਈਆਂ? | Have you eaten? Have you taken your after-lunch tablets? |
| `askTaken.night.mp3` | ਕੀ ਤੁਸੀਂ ਖਾਣਾ ਖਾ ਲਿਆ? ਕੀ ਤੁਸੀਂ ਆਪਣੀਆਂ ਰਾਤ ਦੀਆਂ ਗੋਲੀਆਂ ਲੈ ਲਈਆਂ? | Have you eaten? Have you taken your bedtime tablets? |
| `askWhyStopped.mp3` | ਕੀ ਤੁਸੀਂ ਦੱਸ ਸਕਦੇ ਹੋ ਕਿ ਤੁਸੀਂ ਕਿਉਂ ਬੰਦ ਕੀਤੀ? | Can you tell me why you stopped? |
| `confirmAsk.mp3` | ਕੀ ਇਹ ਠੀਕ ਹੈ? ਹਾਂ ਕਹੋ ਜਾਂ 1 ਦਬਾਓ। | Is that right? Say yes or press 1. |
| `confirmed.mp3` | ਧੰਨਵਾਦ। ਮੈਂ ਲਿਖ ਲਿਆ ਹੈ। | Thank you. I have written it down. |
| `confirmedNeutral.mp3` | ਖੁਰਾਕ ਦਰਜ ਕੀਤੀ ਗਈ। | Dose recorded. |
| `goodbyeDone.mp3` | ਆਪਣਾ ਖ਼ਿਆਲ ਰੱਖਣਾ। ਇਹ ਤੁਹਾਡੇ ਕੋਰਸ ਦੀ ਆਖ਼ਰੀ ਖੁਰਾਕ ਸੀ। | Take care. This was the last dose of your course. |
| `goodbyeDoneNeutral.mp3` | ਇਹ ਕੋਰਸ ਦੀ ਆਖ਼ਰੀ ਖੁਰਾਕ ਸੀ। | That was the last dose of the course. |
| `intro.mp3` | ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਮੈਂ ਕੇਅਰਟੇਕਰ, Sample City Hospital ਵੱਲੋਂ ਫ਼ੋਨ ਕਰਨ ਵਾਲਾ ਸਵੈਚਾਲਿਤ ਸਹਾਇਕ ਹਾਂ। | Hello, this is Caretaker, an automated assistant calling for Sample City Hospital. |
| `introInbound.mp3` | ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਮੈਂ ਕੇਅਰਟੇਕਰ, ਇੱਕ ਸਵੈਚਾਲਿਤ ਸਹਾਇਕ ਹਾਂ। | Hello, this is Caretaker, an automated assistant. |
| `keypad.mp3` | ਕਿਰਪਾ ਕਰਕੇ ਕੀਪੈਡ ਵਰਤੋ। ਲੈ ਲਈ ਤਾਂ 1। ਬਾਅਦ ਵਿੱਚ ਫ਼ੋਨ ਲਈ 2। ਨਰਸ ਲਈ 3। | Please use the keypad. Press 1 if you have taken it. Press 2 to call later. Press 3 to talk to a nurse. |
| `noKey.mp3` | ਮੈਨੂੰ ਜਵਾਬ ਨਹੀਂ ਮਿਲਿਆ। ਮੈਂ ਤੁਹਾਡੀ ਦੇਖਭਾਲ ਟੀਮ ਨੂੰ ਦੱਸ ਰਿਹਾ ਹਾਂ। | I did not get an answer. I am telling your care team. |
| `notTakenOffer.mp3` | ਕੀ ਤੁਸੀਂ ਹੁਣ ਲਓਗੇ? ਮੈਂ 30 ਮਿੰਟ ਬਾਅਦ ਦੁਬਾਰਾ ਫ਼ੋਨ ਕਰ ਸਕਦਾ ਹਾਂ। | Will you take it now? I can call back in 30 minutes. |
| `nurseShortly.mp3` | ਇੱਕ ਨਰਸ ਜਲਦੀ ਹੀ ਤੁਹਾਨੂੰ ਫ਼ੋਨ ਕਰੇਗੀ। | A nurse will call you shortly. |
| `optOut.mp3` | ਠੀਕ ਹੈ। ਮੈਂ ਫ਼ੋਨ ਬੰਦ ਕਰ ਰਿਹਾ ਹਾਂ। ਤੁਹਾਡੀ ਦੇਖਭਾਲ ਟੀਮ ਨੂੰ ਦੱਸਿਆ ਜਾਵੇਗਾ। | All right. I will stop the calls. Your care team will be told. |
| `postponeLimit.mp3` | ਇਹ ਖੁਰਾਕ ਤਿੰਨ ਵਾਰ ਅੱਗੇ ਪਾਈ ਗਈ ਹੈ। ਮੈਂ ਤੁਹਾਡੀ ਦੇਖਭਾਲ ਟੀਮ ਨੂੰ ਦੱਸ ਰਿਹਾ ਹਾਂ। | We have moved this dose three times. I am telling your care team. |
| `tellingTeam.mp3` | ਧੰਨਵਾਦ। ਮੈਂ ਤੁਹਾਡੀ ਦੇਖਭਾਲ ਟੀਮ ਨੂੰ ਦੱਸ ਰਿਹਾ ਹਾਂ। | Thank you. I am telling your care team. |
| `unclear.breakfast.mp3` | ਮਾਫ਼ ਕਰਨਾ, ਠੀਕ ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ। ਕੀ ਤੁਸੀਂ ਆਪਣੀਆਂ ਨਾਸ਼ਤੇ ਤੋਂ ਬਾਅਦ ਦੀਆਂ ਗੋਲੀਆਂ ਲੈ ਲਈਆਂ? | Sorry, I did not hear that clearly. Have you taken your after-breakfast tablets? |
| `unclear.dinner.mp3` | ਮਾਫ਼ ਕਰਨਾ, ਠੀਕ ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ। ਕੀ ਤੁਸੀਂ ਆਪਣੀਆਂ ਰਾਤ ਦੇ ਖਾਣੇ ਤੋਂ ਬਾਅਦ ਦੀਆਂ ਗੋਲੀਆਂ ਲੈ ਲਈਆਂ? | Sorry, I did not hear that clearly. Have you taken your after-dinner tablets? |
| `unclear.lunch.mp3` | ਮਾਫ਼ ਕਰਨਾ, ਠੀਕ ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ। ਕੀ ਤੁਸੀਂ ਆਪਣੀਆਂ ਦੁਪਹਿਰ ਦੇ ਖਾਣੇ ਤੋਂ ਬਾਅਦ ਦੀਆਂ ਗੋਲੀਆਂ ਲੈ ਲਈਆਂ? | Sorry, I did not hear that clearly. Have you taken your after-lunch tablets? |
| `unclear.night.mp3` | ਮਾਫ਼ ਕਰਨਾ, ਠੀਕ ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ। ਕੀ ਤੁਸੀਂ ਆਪਣੀਆਂ ਰਾਤ ਦੀਆਂ ਗੋਲੀਆਂ ਲੈ ਲਈਆਂ? | Sorry, I did not hear that clearly. Have you taken your bedtime tablets? |
