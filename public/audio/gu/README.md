# Gujarati voice clips (`public/audio/gu/`)

Recorded clips for calls in Gujarati. Each file is one exact sentence, so only lines that never change are recorded. This folder is expected to hold these 28 files, all mono MP3, each under 10 seconds:

- every call line with no placeholder (`<lineId>.mp3`)
- `askTaken`, `askAgain` and `unclear` once per meal slot (`<lineId>.<slot>.mp3`, slots: breakfast, lunch, dinner, night)
- `intro.mp3`, recorded for Sample City Hospital; it plays only when the hospital is Sample City Hospital

Every other line carries a value (a time, a day, minutes or a medicine) and is always spoken by Sarvam, if its key is set, or the browser voice. The rules are in `public/js/clip-policy.mjs`. The wording below comes from `server/lang/gu.json`; if a line changes there, record it again.

| File | Line (Gujarati) | English |
|---|---|---|
| `askAgain.breakfast.mp3` | માફ કરશો. ફરી કહો. તમારી નાસ્તા પછીની ગોળીઓ લીધી? | Sorry. Please tell me again. Have you taken your after-breakfast tablets? |
| `askAgain.dinner.mp3` | માફ કરશો. ફરી કહો. તમારી રાતના જમણ પછીની ગોળીઓ લીધી? | Sorry. Please tell me again. Have you taken your after-dinner tablets? |
| `askAgain.lunch.mp3` | માફ કરશો. ફરી કહો. તમારી બપોરના જમણ પછીની ગોળીઓ લીધી? | Sorry. Please tell me again. Have you taken your after-lunch tablets? |
| `askAgain.night.mp3` | માફ કરશો. ફરી કહો. તમારી રાતની ગોળીઓ લીધી? | Sorry. Please tell me again. Have you taken your bedtime tablets? |
| `askCallbackWhen.mp3` | હું ફરી ક્યારે ફોન કરું? | When should I call back? |
| `askTaken.breakfast.mp3` | તમે જમ્યા? તમારી નાસ્તા પછીની ગોળીઓ લીધી? | Have you eaten? Have you taken your after-breakfast tablets? |
| `askTaken.dinner.mp3` | તમે જમ્યા? તમારી રાતના જમણ પછીની ગોળીઓ લીધી? | Have you eaten? Have you taken your after-dinner tablets? |
| `askTaken.lunch.mp3` | તમે જમ્યા? તમારી બપોરના જમણ પછીની ગોળીઓ લીધી? | Have you eaten? Have you taken your after-lunch tablets? |
| `askTaken.night.mp3` | તમે જમ્યા? તમારી રાતની ગોળીઓ લીધી? | Have you eaten? Have you taken your bedtime tablets? |
| `askWhyStopped.mp3` | તમે કેમ બંધ કર્યું તે કહેશો? | Can you tell me why you stopped? |
| `confirmAsk.mp3` | બરાબર છે? હા કહો અથવા 1 દબાવો. | Is that right? Say yes or press 1. |
| `confirmed.mp3` | આભાર. મેં લખી લીધું છે. | Thank you. I have written it down. |
| `confirmedNeutral.mp3` | ડોઝ નોંધાઈ ગયો છે. | Dose recorded. |
| `goodbyeDone.mp3` | ધ્યાન રાખજો. આ તમારા કોર્સનો છેલ્લો ડોઝ હતો. | Take care. This was the last dose of your course. |
| `goodbyeDoneNeutral.mp3` | આ કોર્સનો છેલ્લો ડોઝ હતો. | That was the last dose of the course. |
| `intro.mp3` | નમસ્તે, હું કેરટેકર છું, Sample City Hospital તરફથી ફોન કરતો સ્વચાલિત સહાયક. | Hello, this is Caretaker, an automated assistant calling for Sample City Hospital. |
| `introInbound.mp3` | નમસ્તે, હું કેરટેકર છું, એક સ્વચાલિત સહાયક. | Hello, this is Caretaker, an automated assistant. |
| `keypad.mp3` | કૃપા કરીને કીપેડ વાપરો. લીધી હોય તો 1. પછી ફોન માટે 2. નર્સ માટે 3. | Please use the keypad. Press 1 if you have taken it. Press 2 to call later. Press 3 to talk to a nurse. |
| `noKey.mp3` | મને જવાબ મળ્યો નહીં. હું તમારી સંભાળ ટીમને જણાવું છું. | I did not get an answer. I am telling your care team. |
| `notTakenOffer.mp3` | હમણાં લેશો? હું 30 મિનિટ પછી ફરી ફોન કરી શકું. | Will you take it now? I can call back in 30 minutes. |
| `nurseShortly.mp3` | થોડી વારમાં એક નર્સ તમને ફોન કરશે. | A nurse will call you shortly. |
| `optOut.mp3` | સારું. હું ફોન બંધ કરું છું. તમારી સંભાળ ટીમને જણાવવામાં આવશે. | All right. I will stop the calls. Your care team will be told. |
| `postponeLimit.mp3` | આ ડોઝ ત્રણ વાર પાછળ ગયો છે. હું તમારી સંભાળ ટીમને જણાવું છું. | We have moved this dose three times. I am telling your care team. |
| `tellingTeam.mp3` | આભાર. હું તમારી સંભાળ ટીમને જણાવું છું. | Thank you. I am telling your care team. |
| `unclear.breakfast.mp3` | માફ કરશો, બરાબર સંભળાયું નહીં. તમારી નાસ્તા પછીની ગોળીઓ લીધી? | Sorry, I did not hear that clearly. Have you taken your after-breakfast tablets? |
| `unclear.dinner.mp3` | માફ કરશો, બરાબર સંભળાયું નહીં. તમારી રાતના જમણ પછીની ગોળીઓ લીધી? | Sorry, I did not hear that clearly. Have you taken your after-dinner tablets? |
| `unclear.lunch.mp3` | માફ કરશો, બરાબર સંભળાયું નહીં. તમારી બપોરના જમણ પછીની ગોળીઓ લીધી? | Sorry, I did not hear that clearly. Have you taken your after-lunch tablets? |
| `unclear.night.mp3` | માફ કરશો, બરાબર સંભળાયું નહીં. તમારી રાતની ગોળીઓ લીધી? | Sorry, I did not hear that clearly. Have you taken your bedtime tablets? |
