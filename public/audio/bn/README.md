# Bengali voice clips (`public/audio/bn/`)

Recorded clips for calls in Bengali. Each file is one exact sentence, so only lines that never change are recorded. This folder is expected to hold these 28 files, all mono MP3, each under 10 seconds:

- every call line with no placeholder (`<lineId>.mp3`)
- `askTaken`, `askAgain` and `unclear` once per meal slot (`<lineId>.<slot>.mp3`, slots: breakfast, lunch, dinner, night)
- `intro.mp3`, recorded for Sample City Hospital; it plays only when the hospital is Sample City Hospital

Every other line carries a value (a time, a day, minutes or a medicine) and is always spoken by Sarvam, if its key is set, or the browser voice. The rules are in `public/js/clip-policy.mjs`. The wording below comes from `server/lang/bn.json`; if a line changes there, record it again.

| File | Line (Bengali) | English |
|---|---|---|
| `askAgain.breakfast.mp3` | দুঃখিত। আবার বলুন। আপনার সকালের জলখাবারের পরের ওষুধ খেয়েছেন? | Sorry. Please tell me again. Have you taken your after-breakfast tablets? |
| `askAgain.dinner.mp3` | দুঃখিত। আবার বলুন। আপনার রাতের খাবারের পরের ওষুধ খেয়েছেন? | Sorry. Please tell me again. Have you taken your after-dinner tablets? |
| `askAgain.lunch.mp3` | দুঃখিত। আবার বলুন। আপনার দুপুরের খাবারের পরের ওষুধ খেয়েছেন? | Sorry. Please tell me again. Have you taken your after-lunch tablets? |
| `askAgain.night.mp3` | দুঃখিত। আবার বলুন। আপনার রাতের ওষুধ খেয়েছেন? | Sorry. Please tell me again. Have you taken your bedtime tablets? |
| `askCallbackWhen.mp3` | আমি কখন আবার ফোন করব? | When should I call back? |
| `askTaken.breakfast.mp3` | আপনি কি খেয়েছেন? আপনার সকালের জলখাবারের পরের ওষুধ খেয়েছেন? | Have you eaten? Have you taken your after-breakfast tablets? |
| `askTaken.dinner.mp3` | আপনি কি খেয়েছেন? আপনার রাতের খাবারের পরের ওষুধ খেয়েছেন? | Have you eaten? Have you taken your after-dinner tablets? |
| `askTaken.lunch.mp3` | আপনি কি খেয়েছেন? আপনার দুপুরের খাবারের পরের ওষুধ খেয়েছেন? | Have you eaten? Have you taken your after-lunch tablets? |
| `askTaken.night.mp3` | আপনি কি খেয়েছেন? আপনার রাতের ওষুধ খেয়েছেন? | Have you eaten? Have you taken your bedtime tablets? |
| `askWhyStopped.mp3` | কেন বন্ধ করলেন, বলবেন? | Can you tell me why you stopped? |
| `confirmAsk.mp3` | ঠিক তো? হ্যাঁ বলুন বা 1 টিপুন। | Is that right? Say yes or press 1. |
| `confirmed.mp3` | ধন্যবাদ। আমি লিখে রাখলাম। | Thank you. I have written it down. |
| `confirmedNeutral.mp3` | ডোজ লিখে রাখা হয়েছে। | Dose recorded. |
| `goodbyeDone.mp3` | ভালো থাকবেন। এটাই আপনার কোর্সের শেষ ডোজ। | Take care. This was the last dose of your course. |
| `goodbyeDoneNeutral.mp3` | এটাই কোর্সের শেষ ডোজ ছিল। | That was the last dose of the course. |
| `intro.mp3` | নমস্কার, আমি কেয়ারটেকার, একটি স্বয়ংক্রিয় সহকারী। Sample City Hospital-এর হয়ে ফোন করছি। | Hello, this is Caretaker, an automated assistant calling for Sample City Hospital. |
| `introInbound.mp3` | নমস্কার, আমি কেয়ারটেকার, একটি স্বয়ংক্রিয় সহকারী। | Hello, this is Caretaker, an automated assistant. |
| `keypad.mp3` | দয়া করে কীপ্যাড ব্যবহার করুন। খেয়ে থাকলে 1। পরে ফোনের জন্য 2। নার্সের জন্য 3। | Please use the keypad. Press 1 if you have taken it. Press 2 to call later. Press 3 to talk to a nurse. |
| `noKey.mp3` | আমি উত্তর পাইনি। আপনার চিকিৎসা দলকে জানাচ্ছি। | I did not get an answer. I am telling your care team. |
| `notTakenOffer.mp3` | এখন খাবেন? আমি 30 মিনিট পরে আবার ফোন করতে পারি। | Will you take it now? I can call back in 30 minutes. |
| `nurseShortly.mp3` | শিগগিরই একজন নার্স আপনাকে ফোন করবেন। | A nurse will call you shortly. |
| `optOut.mp3` | ঠিক আছে। আমি ফোন বন্ধ করছি। আপনার চিকিৎসা দলকে জানানো হবে। | All right. I will stop the calls. Your care team will be told. |
| `postponeLimit.mp3` | এই ডোজ তিনবার পিছিয়েছে। আপনার চিকিৎসা দলকে জানাচ্ছি। | We have moved this dose three times. I am telling your care team. |
| `tellingTeam.mp3` | ধন্যবাদ। আপনার চিকিৎসা দলকে জানাচ্ছি। | Thank you. I am telling your care team. |
| `unclear.breakfast.mp3` | দুঃখিত, ঠিক শুনতে পাইনি। আপনার সকালের জলখাবারের পরের ওষুধ খেয়েছেন? | Sorry, I did not hear that clearly. Have you taken your after-breakfast tablets? |
| `unclear.dinner.mp3` | দুঃখিত, ঠিক শুনতে পাইনি। আপনার রাতের খাবারের পরের ওষুধ খেয়েছেন? | Sorry, I did not hear that clearly. Have you taken your after-dinner tablets? |
| `unclear.lunch.mp3` | দুঃখিত, ঠিক শুনতে পাইনি। আপনার দুপুরের খাবারের পরের ওষুধ খেয়েছেন? | Sorry, I did not hear that clearly. Have you taken your after-lunch tablets? |
| `unclear.night.mp3` | দুঃখিত, ঠিক শুনতে পাইনি। আপনার রাতের ওষুধ খেয়েছেন? | Sorry, I did not hear that clearly. Have you taken your bedtime tablets? |
