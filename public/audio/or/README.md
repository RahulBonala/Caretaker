# Odia voice clips (`public/audio/or/`)

Recorded clips for calls in Odia. Each file is one exact sentence, so only lines that never change are recorded. This folder is expected to hold these 28 files, all mono MP3, each under 10 seconds:

- every call line with no placeholder (`<lineId>.mp3`)
- `askTaken`, `askAgain` and `unclear` once per meal slot (`<lineId>.<slot>.mp3`, slots: breakfast, lunch, dinner, night)
- `intro.mp3`, recorded for Sample City Hospital; it plays only when the hospital is Sample City Hospital

Every other line carries a value (a time, a day, minutes or a medicine) and is always spoken by Sarvam, if its key is set, or the browser voice. The rules are in `public/js/clip-policy.mjs`. The wording below comes from `server/lang/or.json`; if a line changes there, record it again.

| File | Line (Odia) | English |
|---|---|---|
| `askAgain.breakfast.mp3` | କ୍ଷମା କରିବେ। ପୁଣି କୁହନ୍ତୁ। ଆପଣଙ୍କ ଜଳଖିଆ ପରର ଔଷଧ ଖାଇଲେଣି କି? | Sorry. Please tell me again. Have you taken your after-breakfast tablets? |
| `askAgain.dinner.mp3` | କ୍ଷମା କରିବେ। ପୁଣି କୁହନ୍ତୁ। ଆପଣଙ୍କ ରାତ୍ରି ଭୋଜନ ପରର ଔଷଧ ଖାଇଲେଣି କି? | Sorry. Please tell me again. Have you taken your after-dinner tablets? |
| `askAgain.lunch.mp3` | କ୍ଷମା କରିବେ। ପୁଣି କୁହନ୍ତୁ। ଆପଣଙ୍କ ମଧ୍ୟାହ୍ନ ଭୋଜନ ପରର ଔଷଧ ଖାଇଲେଣି କି? | Sorry. Please tell me again. Have you taken your after-lunch tablets? |
| `askAgain.night.mp3` | କ୍ଷମା କରିବେ। ପୁଣି କୁହନ୍ତୁ। ଆପଣଙ୍କ ରାତିର ଔଷଧ ଖାଇଲେଣି କି? | Sorry. Please tell me again. Have you taken your bedtime tablets? |
| `askCallbackWhen.mp3` | ମୁଁ ପୁଣି କେବେ ଫୋନ କରିବି? | When should I call back? |
| `askTaken.breakfast.mp3` | ଆପଣ ଖାଇଲେଣି କି? ଆପଣଙ୍କ ଜଳଖିଆ ପରର ଔଷଧ ଖାଇଲେଣି କି? | Have you eaten? Have you taken your after-breakfast tablets? |
| `askTaken.dinner.mp3` | ଆପଣ ଖାଇଲେଣି କି? ଆପଣଙ୍କ ରାତ୍ରି ଭୋଜନ ପରର ଔଷଧ ଖାଇଲେଣି କି? | Have you eaten? Have you taken your after-dinner tablets? |
| `askTaken.lunch.mp3` | ଆପଣ ଖାଇଲେଣି କି? ଆପଣଙ୍କ ମଧ୍ୟାହ୍ନ ଭୋଜନ ପରର ଔଷଧ ଖାଇଲେଣି କି? | Have you eaten? Have you taken your after-lunch tablets? |
| `askTaken.night.mp3` | ଆପଣ ଖାଇଲେଣି କି? ଆପଣଙ୍କ ରାତିର ଔଷଧ ଖାଇଲେଣି କି? | Have you eaten? Have you taken your bedtime tablets? |
| `askWhyStopped.mp3` | ଆପଣ କାହିଁକି ବନ୍ଦ କଲେ କହିବେ କି? | Can you tell me why you stopped? |
| `confirmAsk.mp3` | ଠିକ୍ ତ? ହଁ କୁହନ୍ତୁ କିମ୍ବା 1 ଦବାନ୍ତୁ। | Is that right? Say yes or press 1. |
| `confirmed.mp3` | ଧନ୍ୟବାଦ। ମୁଁ ଲେଖି ରଖିଲି। | Thank you. I have written it down. |
| `confirmedNeutral.mp3` | ଡୋଜ ଲେଖାଗଲା। | Dose recorded. |
| `goodbyeDone.mp3` | ଭଲରେ ରୁହନ୍ତୁ। ଏହା ଆପଣଙ୍କ କୋର୍ସର ଶେଷ ଡୋଜ। | Take care. This was the last dose of your course. |
| `goodbyeDoneNeutral.mp3` | ଏହା କୋର୍ସର ଶେଷ ଡୋଜ ଥିଲା। | That was the last dose of the course. |
| `intro.mp3` | ନମସ୍କାର, ମୁଁ କେୟାରଟେକର, Sample City Hospital ପକ୍ଷରୁ ଫୋନ କରୁଥିବା ଏକ ସ୍ୱୟଂଚାଳିତ ସହାୟକ। | Hello, this is Caretaker, an automated assistant calling for Sample City Hospital. |
| `introInbound.mp3` | ନମସ୍କାର, ମୁଁ କେୟାରଟେକର, ଏକ ସ୍ୱୟଂଚାଳିତ ସହାୟକ। | Hello, this is Caretaker, an automated assistant. |
| `keypad.mp3` | ଦୟାକରି କୀପ୍ୟାଡ ବ୍ୟବହାର କରନ୍ତୁ। ଖାଇଥିଲେ 1। ପରେ ଫୋନ ପାଇଁ 2। ନର୍ସ ପାଇଁ 3। | Please use the keypad. Press 1 if you have taken it. Press 2 to call later. Press 3 to talk to a nurse. |
| `noKey.mp3` | ମୁଁ ଉତ୍ତର ପାଇଲି ନାହିଁ। ମୁଁ ଆପଣଙ୍କ ଯତ୍ନ ଦଳକୁ ଜଣାଉଛି। | I did not get an answer. I am telling your care team. |
| `notTakenOffer.mp3` | ଏବେ ଖାଇବେ କି? ମୁଁ 30 ମିନିଟ ପରେ ପୁଣି ଫୋନ କରିପାରିବି। | Will you take it now? I can call back in 30 minutes. |
| `nurseShortly.mp3` | ଜଣେ ନର୍ସ ଶୀଘ୍ର ଆପଣଙ୍କୁ ଫୋନ କରିବେ। | A nurse will call you shortly. |
| `optOut.mp3` | ଠିକ ଅଛି। ମୁଁ ଫୋନ ବନ୍ଦ କରୁଛି। ଆପଣଙ୍କ ଯତ୍ନ ଦଳକୁ ଜଣାଯିବ। | All right. I will stop the calls. Your care team will be told. |
| `postponeLimit.mp3` | ଏହି ଡୋଜ ତିନି ଥର ଘୁଞ୍ଚିଲାଣି। ମୁଁ ଆପଣଙ୍କ ଯତ୍ନ ଦଳକୁ ଜଣାଉଛି। | We have moved this dose three times. I am telling your care team. |
| `tellingTeam.mp3` | ଧନ୍ୟବାଦ। ମୁଁ ଆପଣଙ୍କ ଯତ୍ନ ଦଳକୁ ଜଣାଉଛି। | Thank you. I am telling your care team. |
| `unclear.breakfast.mp3` | କ୍ଷମା କରିବେ, ଠିକ ଶୁଣିପାରିଲି ନାହିଁ। ଆପଣଙ୍କ ଜଳଖିଆ ପରର ଔଷଧ ଖାଇଲେଣି କି? | Sorry, I did not hear that clearly. Have you taken your after-breakfast tablets? |
| `unclear.dinner.mp3` | କ୍ଷମା କରିବେ, ଠିକ ଶୁଣିପାରିଲି ନାହିଁ। ଆପଣଙ୍କ ରାତ୍ରି ଭୋଜନ ପରର ଔଷଧ ଖାଇଲେଣି କି? | Sorry, I did not hear that clearly. Have you taken your after-dinner tablets? |
| `unclear.lunch.mp3` | କ୍ଷମା କରିବେ, ଠିକ ଶୁଣିପାରିଲି ନାହିଁ। ଆପଣଙ୍କ ମଧ୍ୟାହ୍ନ ଭୋଜନ ପରର ଔଷଧ ଖାଇଲେଣି କି? | Sorry, I did not hear that clearly. Have you taken your after-lunch tablets? |
| `unclear.night.mp3` | କ୍ଷମା କରିବେ, ଠିକ ଶୁଣିପାରିଲି ନାହିଁ। ଆପଣଙ୍କ ରାତିର ଔଷଧ ଖାଇଲେଣି କି? | Sorry, I did not hear that clearly. Have you taken your bedtime tablets? |
