# Hindi voice clips (`public/audio/hi/`)

Recorded clips for calls in Hindi. Each file is one exact sentence, so only lines that never change are recorded. This folder is expected to hold these 28 files, all mono MP3, each under 10 seconds:

- every call line with no placeholder (`<lineId>.mp3`)
- `askTaken`, `askAgain` and `unclear` once per meal slot (`<lineId>.<slot>.mp3`, slots: breakfast, lunch, dinner, night)
- `intro.mp3`, recorded for Sample City Hospital; it plays only when the hospital is Sample City Hospital

Every other line carries a value (a time, a day, minutes or a medicine) and is always spoken by Sarvam, if its key is set, or the browser voice. The rules are in `public/js/clip-policy.mjs`. The wording below comes from `server/lang/hi.json`; if a line changes there, record it again.

| File | Line (Hindi) | English |
|---|---|---|
| `askAgain.breakfast.mp3` | माफ़ कीजिए. फिर से बताइए. क्या आपने अपनी नाश्ते के बाद की दवाई ले ली? | Sorry. Please tell me again. Have you taken your after-breakfast tablets? |
| `askAgain.dinner.mp3` | माफ़ कीजिए. फिर से बताइए. क्या आपने अपनी रात के खाने के बाद की दवाई ले ली? | Sorry. Please tell me again. Have you taken your after-dinner tablets? |
| `askAgain.lunch.mp3` | माफ़ कीजिए. फिर से बताइए. क्या आपने अपनी दोपहर के खाने के बाद की दवाई ले ली? | Sorry. Please tell me again. Have you taken your after-lunch tablets? |
| `askAgain.night.mp3` | माफ़ कीजिए. फिर से बताइए. क्या आपने अपनी रात की दवाई ले ली? | Sorry. Please tell me again. Have you taken your bedtime tablets? |
| `askCallbackWhen.mp3` | मैं कब फिर से कॉल करूँ? | When should I call back? |
| `askTaken.breakfast.mp3` | क्या आपने खाना खा लिया? क्या आपने अपनी नाश्ते के बाद की दवाई ले ली? | Have you eaten? Have you taken your after-breakfast tablets? |
| `askTaken.dinner.mp3` | क्या आपने खाना खा लिया? क्या आपने अपनी रात के खाने के बाद की दवाई ले ली? | Have you eaten? Have you taken your after-dinner tablets? |
| `askTaken.lunch.mp3` | क्या आपने खाना खा लिया? क्या आपने अपनी दोपहर के खाने के बाद की दवाई ले ली? | Have you eaten? Have you taken your after-lunch tablets? |
| `askTaken.night.mp3` | क्या आपने खाना खा लिया? क्या आपने अपनी रात की दवाई ले ली? | Have you eaten? Have you taken your bedtime tablets? |
| `askWhyStopped.mp3` | क्या आप बता सकते हैं कि आपने दवाई क्यों बंद की? | Can you tell me why you stopped? |
| `confirmAsk.mp3` | क्या यह सही है? हाँ बोलिए या 1 दबाइए. | Is that right? Say yes or press 1. |
| `confirmed.mp3` | धन्यवाद. मैंने लिख लिया है. | Thank you. I have written it down. |
| `confirmedNeutral.mp3` | खुराक दर्ज हो गई है. | Dose recorded. |
| `goodbyeDone.mp3` | अपना ध्यान रखिए. यह आपके कोर्स की आखिरी खुराक थी. | Take care. This was the last dose of your course. |
| `goodbyeDoneNeutral.mp3` | यह कोर्स की आखिरी खुराक थी. | That was the last dose of the course. |
| `intro.mp3` | नमस्ते, मैं केयरटेकर हूँ, Sample City Hospital का स्वचालित कॉल सहायक. | Hello, this is Caretaker, an automated assistant calling for Sample City Hospital. |
| `introInbound.mp3` | नमस्ते, मैं केयरटेकर हूँ, एक स्वचालित कॉल सहायक. | Hello, this is Caretaker, an automated assistant. |
| `keypad.mp3` | कृपया कीपैड का इस्तेमाल कीजिए. दवाई ले ली हो तो 1 दबाइए. बाद में कॉल के लिए 2 दबाइए. नर्स से बात करने के लिए 3 दबाइए. | Please use the keypad. Press 1 if you have taken it. Press 2 to call later. Press 3 to talk to a nurse. |
| `noKey.mp3` | मुझे जवाब नहीं मिला. मैं आपकी केयर टीम को बता रहा हूँ. | I did not get an answer. I am telling your care team. |
| `notTakenOffer.mp3` | क्या आप अभी ले लेंगे? मैं 30 मिनट बाद फिर से कॉल कर सकता हूँ. | Will you take it now? I can call back in 30 minutes. |
| `nurseShortly.mp3` | जल्द ही एक नर्स आपको कॉल करेंगी. | A nurse will call you shortly. |
| `optOut.mp3` | ठीक है. मैं कॉल बंद कर दूँगा. आपकी केयर टीम को बताया जाएगा. | All right. I will stop the calls. Your care team will be told. |
| `postponeLimit.mp3` | यह खुराक तीन बार आगे बढ़ चुकी है. मैं आपकी केयर टीम को बता रहा हूँ. | We have moved this dose three times. I am telling your care team. |
| `tellingTeam.mp3` | धन्यवाद. मैं आपकी केयर टीम को बता रहा हूँ. | Thank you. I am telling your care team. |
| `unclear.breakfast.mp3` | माफ़ कीजिए, मुझे ठीक से सुनाई नहीं दिया. क्या आपने अपनी नाश्ते के बाद की दवाई ले ली? | Sorry, I did not hear that clearly. Have you taken your after-breakfast tablets? |
| `unclear.dinner.mp3` | माफ़ कीजिए, मुझे ठीक से सुनाई नहीं दिया. क्या आपने अपनी रात के खाने के बाद की दवाई ले ली? | Sorry, I did not hear that clearly. Have you taken your after-dinner tablets? |
| `unclear.lunch.mp3` | माफ़ कीजिए, मुझे ठीक से सुनाई नहीं दिया. क्या आपने अपनी दोपहर के खाने के बाद की दवाई ले ली? | Sorry, I did not hear that clearly. Have you taken your after-lunch tablets? |
| `unclear.night.mp3` | माफ़ कीजिए, मुझे ठीक से सुनाई नहीं दिया. क्या आपने अपनी रात की दवाई ले ली? | Sorry, I did not hear that clearly. Have you taken your bedtime tablets? |
