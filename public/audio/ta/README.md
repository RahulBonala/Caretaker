# Tamil voice clips (`public/audio/ta/`)

Recorded clips for calls in Tamil. Each file is one exact sentence, so only lines that never change are recorded. This folder is expected to hold these 28 files, all mono MP3, each under 10 seconds:

- every call line with no placeholder (`<lineId>.mp3`)
- `askTaken`, `askAgain` and `unclear` once per meal slot (`<lineId>.<slot>.mp3`, slots: breakfast, lunch, dinner, night)
- `intro.mp3`, recorded for Sample City Hospital; it plays only when the hospital is Sample City Hospital

Every other line carries a value (a time, a day, minutes or a medicine) and is always spoken by Sarvam, if its key is set, or the browser voice. The rules are in `public/js/clip-policy.mjs`. The wording below comes from `server/lang/ta.json`; if a line changes there, record it again.

| File | Line (Tamil) | English |
|---|---|---|
| `askAgain.breakfast.mp3` | மன்னிக்கவும். மீண்டும் சொல்லுங்கள். உங்கள் காலை உணவுக்குப் பிறகான மாத்திரைகளை எடுத்துக்கொண்டீர்களா? | Sorry. Please tell me again. Have you taken your after-breakfast tablets? |
| `askAgain.dinner.mp3` | மன்னிக்கவும். மீண்டும் சொல்லுங்கள். உங்கள் இரவு உணவுக்குப் பிறகான மாத்திரைகளை எடுத்துக்கொண்டீர்களா? | Sorry. Please tell me again. Have you taken your after-dinner tablets? |
| `askAgain.lunch.mp3` | மன்னிக்கவும். மீண்டும் சொல்லுங்கள். உங்கள் மதிய உணவுக்குப் பிறகான மாத்திரைகளை எடுத்துக்கொண்டீர்களா? | Sorry. Please tell me again. Have you taken your after-lunch tablets? |
| `askAgain.night.mp3` | மன்னிக்கவும். மீண்டும் சொல்லுங்கள். உங்கள் இரவு மாத்திரைகளை எடுத்துக்கொண்டீர்களா? | Sorry. Please tell me again. Have you taken your bedtime tablets? |
| `askCallbackWhen.mp3` | நான் எப்போது மீண்டும் அழைக்கட்டும்? | When should I call back? |
| `askTaken.breakfast.mp3` | சாப்பிட்டீர்களா? உங்கள் காலை உணவுக்குப் பிறகான மாத்திரைகளை எடுத்துக்கொண்டீர்களா? | Have you eaten? Have you taken your after-breakfast tablets? |
| `askTaken.dinner.mp3` | சாப்பிட்டீர்களா? உங்கள் இரவு உணவுக்குப் பிறகான மாத்திரைகளை எடுத்துக்கொண்டீர்களா? | Have you eaten? Have you taken your after-dinner tablets? |
| `askTaken.lunch.mp3` | சாப்பிட்டீர்களா? உங்கள் மதிய உணவுக்குப் பிறகான மாத்திரைகளை எடுத்துக்கொண்டீர்களா? | Have you eaten? Have you taken your after-lunch tablets? |
| `askTaken.night.mp3` | சாப்பிட்டீர்களா? உங்கள் இரவு மாத்திரைகளை எடுத்துக்கொண்டீர்களா? | Have you eaten? Have you taken your bedtime tablets? |
| `askWhyStopped.mp3` | ஏன் நிறுத்தினீர்கள் என்று சொல்ல முடியுமா? | Can you tell me why you stopped? |
| `confirmAsk.mp3` | சரியா? ஆமாம் என்று சொல்லுங்கள் அல்லது 1 அழுத்துங்கள். | Is that right? Say yes or press 1. |
| `confirmed.mp3` | நன்றி. நான் குறித்துக்கொண்டேன். | Thank you. I have written it down. |
| `confirmedNeutral.mp3` | மாத்திரை பதிவு செய்யப்பட்டது. | Dose recorded. |
| `goodbyeDone.mp3` | உடம்பைப் பார்த்துக்கொள்ளுங்கள். இது உங்கள் கோர்ஸின் கடைசி மாத்திரை. | Take care. This was the last dose of your course. |
| `goodbyeDoneNeutral.mp3` | இது கோர்ஸின் கடைசி மாத்திரை. | That was the last dose of the course. |
| `intro.mp3` | வணக்கம், நான் கேர்டேக்கர், Sample City Hospital சார்பாக அழைக்கும் தானியங்கி உதவியாளர். | Hello, this is Caretaker, an automated assistant calling for Sample City Hospital. |
| `introInbound.mp3` | வணக்கம், நான் கேர்டேக்கர், ஒரு தானியங்கி உதவியாளர். | Hello, this is Caretaker, an automated assistant. |
| `keypad.mp3` | தயவுசெய்து கீபேடைப் பயன்படுத்துங்கள். எடுத்திருந்தால் 1 அழுத்துங்கள். பிறகு அழைக்க 2 அழுத்துங்கள். நர்ஸிடம் பேச 3 அழுத்துங்கள். | Please use the keypad. Press 1 if you have taken it. Press 2 to call later. Press 3 to talk to a nurse. |
| `noKey.mp3` | எனக்குப் பதில் கிடைக்கவில்லை. உங்கள் பராமரிப்புக் குழுவிடம் சொல்கிறேன். | I did not get an answer. I am telling your care team. |
| `notTakenOffer.mp3` | இப்போது எடுத்துக்கொள்வீர்களா? நான் 30 நிமிடத்தில் மீண்டும் அழைக்கலாம். | Will you take it now? I can call back in 30 minutes. |
| `nurseShortly.mp3` | விரைவில் ஒரு நர்ஸ் உங்களை அழைப்பார். | A nurse will call you shortly. |
| `optOut.mp3` | சரி. அழைப்புகளை நிறுத்துகிறேன். உங்கள் பராமரிப்புக் குழுவுக்குத் தெரிவிக்கப்படும். | All right. I will stop the calls. Your care team will be told. |
| `postponeLimit.mp3` | இந்த மாத்திரையை மூன்று முறை தள்ளிவைத்துவிட்டோம். உங்கள் பராமரிப்புக் குழுவிடம் சொல்கிறேன். | We have moved this dose three times. I am telling your care team. |
| `tellingTeam.mp3` | நன்றி. உங்கள் பராமரிப்புக் குழுவிடம் சொல்கிறேன். | Thank you. I am telling your care team. |
| `unclear.breakfast.mp3` | மன்னிக்கவும், எனக்குச் சரியாகக் கேட்கவில்லை. உங்கள் காலை உணவுக்குப் பிறகான மாத்திரைகளை எடுத்துக்கொண்டீர்களா? | Sorry, I did not hear that clearly. Have you taken your after-breakfast tablets? |
| `unclear.dinner.mp3` | மன்னிக்கவும், எனக்குச் சரியாகக் கேட்கவில்லை. உங்கள் இரவு உணவுக்குப் பிறகான மாத்திரைகளை எடுத்துக்கொண்டீர்களா? | Sorry, I did not hear that clearly. Have you taken your after-dinner tablets? |
| `unclear.lunch.mp3` | மன்னிக்கவும், எனக்குச் சரியாகக் கேட்கவில்லை. உங்கள் மதிய உணவுக்குப் பிறகான மாத்திரைகளை எடுத்துக்கொண்டீர்களா? | Sorry, I did not hear that clearly. Have you taken your after-lunch tablets? |
| `unclear.night.mp3` | மன்னிக்கவும், எனக்குச் சரியாகக் கேட்கவில்லை. உங்கள் இரவு மாத்திரைகளை எடுத்துக்கொண்டீர்களா? | Sorry, I did not hear that clearly. Have you taken your bedtime tablets? |
