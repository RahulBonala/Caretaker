# Marathi voice clips (`public/audio/mr/`)

Recorded clips for calls in Marathi. Each file is one exact sentence, so only lines that never change are recorded. This folder is expected to hold these 28 files, all mono MP3, each under 10 seconds:

- every call line with no placeholder (`<lineId>.mp3`)
- `askTaken`, `askAgain` and `unclear` once per meal slot (`<lineId>.<slot>.mp3`, slots: breakfast, lunch, dinner, night)
- `intro.mp3`, recorded for Sample City Hospital; it plays only when the hospital is Sample City Hospital

Every other line carries a value (a time, a day, minutes or a medicine) and is always spoken by Sarvam, if its key is set, or the browser voice. The rules are in `public/js/clip-policy.mjs`. The wording below comes from `server/lang/mr.json`; if a line changes there, record it again.

| File | Line (Marathi) | English |
|---|---|---|
| `askAgain.breakfast.mp3` | माफ करा. पुन्हा सांगा. तुमच्या नाश्त्यानंतरच्या गोळ्या घेतल्या का? | Sorry. Please tell me again. Have you taken your after-breakfast tablets? |
| `askAgain.dinner.mp3` | माफ करा. पुन्हा सांगा. तुमच्या रात्रीच्या जेवणानंतरच्या गोळ्या घेतल्या का? | Sorry. Please tell me again. Have you taken your after-dinner tablets? |
| `askAgain.lunch.mp3` | माफ करा. पुन्हा सांगा. तुमच्या दुपारच्या जेवणानंतरच्या गोळ्या घेतल्या का? | Sorry. Please tell me again. Have you taken your after-lunch tablets? |
| `askAgain.night.mp3` | माफ करा. पुन्हा सांगा. तुमच्या रात्रीच्या गोळ्या घेतल्या का? | Sorry. Please tell me again. Have you taken your bedtime tablets? |
| `askCallbackWhen.mp3` | मी पुन्हा कधी फोन करू? | When should I call back? |
| `askTaken.breakfast.mp3` | तुम्ही जेवलात का? तुमच्या नाश्त्यानंतरच्या गोळ्या घेतल्या का? | Have you eaten? Have you taken your after-breakfast tablets? |
| `askTaken.dinner.mp3` | तुम्ही जेवलात का? तुमच्या रात्रीच्या जेवणानंतरच्या गोळ्या घेतल्या का? | Have you eaten? Have you taken your after-dinner tablets? |
| `askTaken.lunch.mp3` | तुम्ही जेवलात का? तुमच्या दुपारच्या जेवणानंतरच्या गोळ्या घेतल्या का? | Have you eaten? Have you taken your after-lunch tablets? |
| `askTaken.night.mp3` | तुम्ही जेवलात का? तुमच्या रात्रीच्या गोळ्या घेतल्या का? | Have you eaten? Have you taken your bedtime tablets? |
| `askWhyStopped.mp3` | तुम्ही का थांबवले ते सांगाल का? | Can you tell me why you stopped? |
| `confirmAsk.mp3` | बरोबर आहे का? हो म्हणा किंवा 1 दाबा. | Is that right? Say yes or press 1. |
| `confirmed.mp3` | धन्यवाद. मी लिहून घेतले आहे. | Thank you. I have written it down. |
| `confirmedNeutral.mp3` | डोस नोंदवला आहे. | Dose recorded. |
| `goodbyeDone.mp3` | काळजी घ्या. हा तुमच्या कोर्सचा शेवटचा डोस होता. | Take care. This was the last dose of your course. |
| `goodbyeDoneNeutral.mp3` | हा कोर्सचा शेवटचा डोस होता. | That was the last dose of the course. |
| `intro.mp3` | नमस्कार, मी केअरटेकर, Sample City Hospital च्या वतीने फोन करणारा स्वयंचलित सहाय्यक आहे. | Hello, this is Caretaker, an automated assistant calling for Sample City Hospital. |
| `introInbound.mp3` | नमस्कार, मी केअरटेकर, एक स्वयंचलित सहाय्यक आहे. | Hello, this is Caretaker, an automated assistant. |
| `keypad.mp3` | कृपया कीपॅड वापरा. घेतल्या असतील तर 1. नंतर फोनसाठी 2. नर्ससाठी 3. | Please use the keypad. Press 1 if you have taken it. Press 2 to call later. Press 3 to talk to a nurse. |
| `noKey.mp3` | मला उत्तर मिळाले नाही. मी तुमच्या काळजी टीमला सांगत आहे. | I did not get an answer. I am telling your care team. |
| `notTakenOffer.mp3` | आता घ्याल का? मी 30 मिनिटांनी पुन्हा फोन करू शकतो. | Will you take it now? I can call back in 30 minutes. |
| `nurseShortly.mp3` | एक नर्स लवकरच तुम्हाला फोन करेल. | A nurse will call you shortly. |
| `optOut.mp3` | ठीक आहे. मी फोन बंद करतो. तुमच्या काळजी टीमला कळवले जाईल. | All right. I will stop the calls. Your care team will be told. |
| `postponeLimit.mp3` | हा डोस तीन वेळा पुढे ढकलला आहे. मी तुमच्या काळजी टीमला सांगत आहे. | We have moved this dose three times. I am telling your care team. |
| `tellingTeam.mp3` | धन्यवाद. मी तुमच्या काळजी टीमला सांगत आहे. | Thank you. I am telling your care team. |
| `unclear.breakfast.mp3` | माफ करा, नीट ऐकू आले नाही. तुमच्या नाश्त्यानंतरच्या गोळ्या घेतल्या का? | Sorry, I did not hear that clearly. Have you taken your after-breakfast tablets? |
| `unclear.dinner.mp3` | माफ करा, नीट ऐकू आले नाही. तुमच्या रात्रीच्या जेवणानंतरच्या गोळ्या घेतल्या का? | Sorry, I did not hear that clearly. Have you taken your after-dinner tablets? |
| `unclear.lunch.mp3` | माफ करा, नीट ऐकू आले नाही. तुमच्या दुपारच्या जेवणानंतरच्या गोळ्या घेतल्या का? | Sorry, I did not hear that clearly. Have you taken your after-lunch tablets? |
| `unclear.night.mp3` | माफ करा, नीट ऐकू आले नाही. तुमच्या रात्रीच्या गोळ्या घेतल्या का? | Sorry, I did not hear that clearly. Have you taken your bedtime tablets? |
