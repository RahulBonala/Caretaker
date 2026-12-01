# Telugu voice clips (`public/audio/te/`)

Recorded clips for calls in Telugu. Each file is one exact sentence, so only lines that never change are recorded. This folder is expected to hold these 28 files, all mono MP3, each under 10 seconds:

- every call line with no placeholder (`<lineId>.mp3`)
- `askTaken`, `askAgain` and `unclear` once per meal slot (`<lineId>.<slot>.mp3`, slots: breakfast, lunch, dinner, night)
- `intro.mp3`, recorded for Sample City Hospital; it plays only when the hospital is Sample City Hospital

Every other line carries a value (a time, a day, minutes or a medicine) and is always spoken by Sarvam, if its key is set, or the browser voice. The rules are in `public/js/clip-policy.mjs`. The wording below comes from `server/lang/te.json`; if a line changes there, record it again.

| File | Line (Telugu) | English |
|---|---|---|
| `askAgain.breakfast.mp3` | క్షమించండి. మళ్ళీ చెప్పండి. మీ ఉదయం టిఫిన్ తర్వాతి మాత్రలు వేసుకున్నారా? | Sorry. Please tell me again. Have you taken your after-breakfast tablets? |
| `askAgain.dinner.mp3` | క్షమించండి. మళ్ళీ చెప్పండి. మీ రాత్రి భోజనం తర్వాతి మాత్రలు వేసుకున్నారా? | Sorry. Please tell me again. Have you taken your after-dinner tablets? |
| `askAgain.lunch.mp3` | క్షమించండి. మళ్ళీ చెప్పండి. మీ మధ్యాహ్నం భోజనం తర్వాతి మాత్రలు వేసుకున్నారా? | Sorry. Please tell me again. Have you taken your after-lunch tablets? |
| `askAgain.night.mp3` | క్షమించండి. మళ్ళీ చెప్పండి. మీ నిద్రకు ముందు మాత్రలు వేసుకున్నారా? | Sorry. Please tell me again. Have you taken your bedtime tablets? |
| `askCallbackWhen.mp3` | నేను ఎప్పుడు మళ్ళీ కాల్ చేయాలి? | When should I call back? |
| `askTaken.breakfast.mp3` | మీరు భోజనం చేశారా? మీ ఉదయం టిఫిన్ తర్వాతి మాత్రలు వేసుకున్నారా? | Have you eaten? Have you taken your after-breakfast tablets? |
| `askTaken.dinner.mp3` | మీరు భోజనం చేశారా? మీ రాత్రి భోజనం తర్వాతి మాత్రలు వేసుకున్నారా? | Have you eaten? Have you taken your after-dinner tablets? |
| `askTaken.lunch.mp3` | మీరు భోజనం చేశారా? మీ మధ్యాహ్నం భోజనం తర్వాతి మాత్రలు వేసుకున్నారా? | Have you eaten? Have you taken your after-lunch tablets? |
| `askTaken.night.mp3` | మీరు భోజనం చేశారా? మీ నిద్రకు ముందు మాత్రలు వేసుకున్నారా? | Have you eaten? Have you taken your bedtime tablets? |
| `askWhyStopped.mp3` | మీరు ఎందుకు ఆపేశారో చెప్పగలరా? | Can you tell me why you stopped? |
| `confirmAsk.mp3` | సరేనా? అవును అని చెప్పండి లేదా 1 నొక్కండి. | Is that right? Say yes or press 1. |
| `confirmed.mp3` | ధన్యవాదాలు. నేను రాసుకున్నాను. | Thank you. I have written it down. |
| `confirmedNeutral.mp3` | మోతాదు నమోదు చేయబడింది. | Dose recorded. |
| `goodbyeDone.mp3` | జాగ్రత్తగా ఉండండి. ఇది మీ కోర్సులో చివరి మోతాదు. | Take care. This was the last dose of your course. |
| `goodbyeDoneNeutral.mp3` | ఇది కోర్సులో చివరి మోతాదు. | That was the last dose of the course. |
| `intro.mp3` | నమస్కారం, నేను కేర్టేకర్, Sample City Hospital తరఫున కాల్ చేస్తున్న ఆటోమేటెడ్ సహాయకుడిని. | Hello, this is Caretaker, an automated assistant calling for Sample City Hospital. |
| `introInbound.mp3` | నమస్కారం, నేను కేర్టేకర్, ఒక ఆటోమేటెడ్ సహాయకుడిని. | Hello, this is Caretaker, an automated assistant. |
| `keypad.mp3` | దయచేసి కీప్యాడ్ వాడండి. వేసుకుంటే 1 నొక్కండి. తర్వాత కాల్ కోసం 2 నొక్కండి. నర్సుతో మాట్లాడటానికి 3 నొక్కండి. | Please use the keypad. Press 1 if you have taken it. Press 2 to call later. Press 3 to talk to a nurse. |
| `noKey.mp3` | నాకు సమాధానం రాలేదు. మీ సంరక్షణ బృందానికి చెబుతున్నాను. | I did not get an answer. I am telling your care team. |
| `notTakenOffer.mp3` | ఇప్పుడు వేసుకుంటారా? నేను 30 నిమిషాల తర్వాత మళ్ళీ కాల్ చేయగలను. | Will you take it now? I can call back in 30 minutes. |
| `nurseShortly.mp3` | త్వరలో ఒక నర్సు మీకు కాల్ చేస్తారు. | A nurse will call you shortly. |
| `optOut.mp3` | సరే. నేను కాల్స్ ఆపేస్తాను. మీ సంరక్షణ బృందానికి చెబుతాను. | All right. I will stop the calls. Your care team will be told. |
| `postponeLimit.mp3` | ఈ మోతాదును మూడు సార్లు వాయిదా వేశాము. మీ సంరక్షణ బృందానికి చెబుతున్నాను. | We have moved this dose three times. I am telling your care team. |
| `tellingTeam.mp3` | ధన్యవాదాలు. మీ సంరక్షణ బృందానికి చెబుతున్నాను. | Thank you. I am telling your care team. |
| `unclear.breakfast.mp3` | క్షమించండి, నాకు సరిగ్గా వినపడలేదు. మీ ఉదయం టిఫిన్ తర్వాతి మాత్రలు వేసుకున్నారా? | Sorry, I did not hear that clearly. Have you taken your after-breakfast tablets? |
| `unclear.dinner.mp3` | క్షమించండి, నాకు సరిగ్గా వినపడలేదు. మీ రాత్రి భోజనం తర్వాతి మాత్రలు వేసుకున్నారా? | Sorry, I did not hear that clearly. Have you taken your after-dinner tablets? |
| `unclear.lunch.mp3` | క్షమించండి, నాకు సరిగ్గా వినపడలేదు. మీ మధ్యాహ్నం భోజనం తర్వాతి మాత్రలు వేసుకున్నారా? | Sorry, I did not hear that clearly. Have you taken your after-lunch tablets? |
| `unclear.night.mp3` | క్షమించండి, నాకు సరిగ్గా వినపడలేదు. మీ నిద్రకు ముందు మాత్రలు వేసుకున్నారా? | Sorry, I did not hear that clearly. Have you taken your bedtime tablets? |
