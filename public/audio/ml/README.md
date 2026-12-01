# Malayalam voice clips (`public/audio/ml/`)

Recorded clips for calls in Malayalam. Each file is one exact sentence, so only lines that never change are recorded. This folder is expected to hold these 28 files, all mono MP3, each under 10 seconds:

- every call line with no placeholder (`<lineId>.mp3`)
- `askTaken`, `askAgain` and `unclear` once per meal slot (`<lineId>.<slot>.mp3`, slots: breakfast, lunch, dinner, night)
- `intro.mp3`, recorded for Sample City Hospital; it plays only when the hospital is Sample City Hospital

Every other line carries a value (a time, a day, minutes or a medicine) and is always spoken by Sarvam, if its key is set, or the browser voice. The rules are in `public/js/clip-policy.mjs`. The wording below comes from `server/lang/ml.json`; if a line changes there, record it again.

| File | Line (Malayalam) | English |
|---|---|---|
| `askAgain.breakfast.mp3` | ക്ഷമിക്കണം. ഒന്നുകൂടി പറയൂ. നിങ്ങളുടെ പ്രാതലിന് ശേഷമുള്ള ഗുളികകൾ കഴിച്ചോ? | Sorry. Please tell me again. Have you taken your after-breakfast tablets? |
| `askAgain.dinner.mp3` | ക്ഷമിക്കണം. ഒന്നുകൂടി പറയൂ. നിങ്ങളുടെ അത്താഴത്തിന് ശേഷമുള്ള ഗുളികകൾ കഴിച്ചോ? | Sorry. Please tell me again. Have you taken your after-dinner tablets? |
| `askAgain.lunch.mp3` | ക്ഷമിക്കണം. ഒന്നുകൂടി പറയൂ. നിങ്ങളുടെ ഉച്ചഭക്ഷണത്തിന് ശേഷമുള്ള ഗുളികകൾ കഴിച്ചോ? | Sorry. Please tell me again. Have you taken your after-lunch tablets? |
| `askAgain.night.mp3` | ക്ഷമിക്കണം. ഒന്നുകൂടി പറയൂ. നിങ്ങളുടെ രാത്രിയിലെ ഗുളികകൾ കഴിച്ചോ? | Sorry. Please tell me again. Have you taken your bedtime tablets? |
| `askCallbackWhen.mp3` | ഞാൻ എപ്പോൾ വീണ്ടും വിളിക്കണം? | When should I call back? |
| `askTaken.breakfast.mp3` | ഭക്ഷണം കഴിച്ചോ? നിങ്ങളുടെ പ്രാതലിന് ശേഷമുള്ള ഗുളികകൾ കഴിച്ചോ? | Have you eaten? Have you taken your after-breakfast tablets? |
| `askTaken.dinner.mp3` | ഭക്ഷണം കഴിച്ചോ? നിങ്ങളുടെ അത്താഴത്തിന് ശേഷമുള്ള ഗുളികകൾ കഴിച്ചോ? | Have you eaten? Have you taken your after-dinner tablets? |
| `askTaken.lunch.mp3` | ഭക്ഷണം കഴിച്ചോ? നിങ്ങളുടെ ഉച്ചഭക്ഷണത്തിന് ശേഷമുള്ള ഗുളികകൾ കഴിച്ചോ? | Have you eaten? Have you taken your after-lunch tablets? |
| `askTaken.night.mp3` | ഭക്ഷണം കഴിച്ചോ? നിങ്ങളുടെ രാത്രിയിലെ ഗുളികകൾ കഴിച്ചോ? | Have you eaten? Have you taken your bedtime tablets? |
| `askWhyStopped.mp3` | എന്തുകൊണ്ടാണ് നിർത്തിയതെന്ന് പറയാമോ? | Can you tell me why you stopped? |
| `confirmAsk.mp3` | ശരിയാണോ? അതെ എന്ന് പറയൂ, അല്ലെങ്കിൽ 1 അമർത്തൂ. | Is that right? Say yes or press 1. |
| `confirmed.mp3` | നന്ദി. ഞാൻ എഴുതിവെച്ചു. | Thank you. I have written it down. |
| `confirmedNeutral.mp3` | ഡോസ് രേഖപ്പെടുത്തി. | Dose recorded. |
| `goodbyeDone.mp3` | ശ്രദ്ധിക്കൂ. ഇത് നിങ്ങളുടെ കോഴ്സിലെ അവസാന ഡോസ് ആണ്. | Take care. This was the last dose of your course. |
| `goodbyeDoneNeutral.mp3` | ഇത് കോഴ്സിലെ അവസാന ഡോസ് ആയിരുന്നു. | That was the last dose of the course. |
| `intro.mp3` | നമസ്കാരം, ഞാൻ കെയർടേക്കർ, Sample City Hospital നു വേണ്ടി വിളിക്കുന്ന ഒരു ഓട്ടോമേറ്റഡ് സഹായി. | Hello, this is Caretaker, an automated assistant calling for Sample City Hospital. |
| `introInbound.mp3` | നമസ്കാരം, ഞാൻ കെയർടേക്കർ, ഒരു ഓട്ടോമേറ്റഡ് സഹായി. | Hello, this is Caretaker, an automated assistant. |
| `keypad.mp3` | ദയവായി കീപാഡ് ഉപയോഗിക്കൂ. കഴിച്ചെങ്കിൽ 1. പിന്നീട് വിളിക്കാൻ 2. നഴ്സിന് 3. | Please use the keypad. Press 1 if you have taken it. Press 2 to call later. Press 3 to talk to a nurse. |
| `noKey.mp3` | എനിക്ക് മറുപടി കിട്ടിയില്ല. നിങ്ങളുടെ പരിചരണ സംഘത്തെ അറിയിക്കുന്നു. | I did not get an answer. I am telling your care team. |
| `notTakenOffer.mp3` | ഇപ്പോൾ കഴിക്കുമോ? 30 മിനിറ്റിന് ശേഷം ഞാൻ വീണ്ടും വിളിക്കാം. | Will you take it now? I can call back in 30 minutes. |
| `nurseShortly.mp3` | ഉടൻ തന്നെ ഒരു നഴ്സ് നിങ്ങളെ വിളിക്കും. | A nurse will call you shortly. |
| `optOut.mp3` | ശരി. ഞാൻ വിളികൾ നിർത്തുന്നു. നിങ്ങളുടെ പരിചരണ സംഘത്തെ അറിയിക്കും. | All right. I will stop the calls. Your care team will be told. |
| `postponeLimit.mp3` | ഈ ഡോസ് മൂന്ന് തവണ മാറ്റിവെച്ചു. നിങ്ങളുടെ പരിചരണ സംഘത്തെ അറിയിക്കുന്നു. | We have moved this dose three times. I am telling your care team. |
| `tellingTeam.mp3` | നന്ദി. നിങ്ങളുടെ പരിചരണ സംഘത്തെ അറിയിക്കുന്നു. | Thank you. I am telling your care team. |
| `unclear.breakfast.mp3` | ക്ഷമിക്കണം, ശരിക്ക് കേട്ടില്ല. നിങ്ങളുടെ പ്രാതലിന് ശേഷമുള്ള ഗുളികകൾ കഴിച്ചോ? | Sorry, I did not hear that clearly. Have you taken your after-breakfast tablets? |
| `unclear.dinner.mp3` | ക്ഷമിക്കണം, ശരിക്ക് കേട്ടില്ല. നിങ്ങളുടെ അത്താഴത്തിന് ശേഷമുള്ള ഗുളികകൾ കഴിച്ചോ? | Sorry, I did not hear that clearly. Have you taken your after-dinner tablets? |
| `unclear.lunch.mp3` | ക്ഷമിക്കണം, ശരിക്ക് കേട്ടില്ല. നിങ്ങളുടെ ഉച്ചഭക്ഷണത്തിന് ശേഷമുള്ള ഗുളികകൾ കഴിച്ചോ? | Sorry, I did not hear that clearly. Have you taken your after-lunch tablets? |
| `unclear.night.mp3` | ക്ഷമിക്കണം, ശരിക്ക് കേട്ടില്ല. നിങ്ങളുടെ രാത്രിയിലെ ഗുളികകൾ കഴിച്ചോ? | Sorry, I did not hear that clearly. Have you taken your bedtime tablets? |
