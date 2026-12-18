'use strict';
// Rule-based understanding of short spoken replies. Per-language keyword lists live in lang/*.json.
// First match in PRIORITY wins. Anything that matches nothing, or is heard with low confidence, is unclear.
// There is deliberately no fallback that turns an uncertain reply into "taken".
const langs = require('./lang');

const PRIORITY = ['unwell', 'doubleDose', 'optOut', 'wrongPerson', 'wantPerson', 'someoneElse', 'stopped', 'notEaten', 'later', 'checkMedicine', 'question', 'unsure', 'notTaken', 'taken', 'no', 'yes', 'goAhead'];
const MIN_CONFIDENCE = 0.5;
const DEFAULT_MINUTES = 30;

function normalize(s) {
  return String(s || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[.,!?;:"()[\]{}|/\\।॥-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const LATIN = /^[a-z0-9 ]+$/;
function contains(text, keyword) {
  const k = normalize(keyword);
  if (!k) return false;
  // Latin keywords match whole words. Indic keywords match inside words, because suffixes attach to the verb.
  if (LATIN.test(k)) return (' ' + text + ' ').includes(' ' + k + ' ');
  // A one- or two-letter Indic word ("ఆ", "హా", "ಹೂ") is a whole reply, never part of a longer word.
  if ([...k].length <= 2) return (' ' + text + ' ').includes(' ' + k + ' ');
  return text.includes(k);
}

function langsFor(code) {
  if (!code) return langs.codes().map(langs.get);
  const list = [langs.get(code)];
  if (code !== 'en') list.push(langs.get('en')); // people mix English into every language
  return list;
}

// Each language's own word for minutes and hours, and the English words as the Indian-language
// recognisers write them in their own script ("आफ्टर 2 मिनिट्स", "2 మినిట్స్", "1 ऑवर").
const MINUTE_UNIT = '(?:min|mins|minute|minutes|minat|minit|nimish\\S*|nimid\\S*|मिनट\\S*|मिनिट\\S*|నిమిష\\S*|మినిట\\S*|நிமி\\S*|மினிட\\S*|'
  + 'ನಿಮಿಷ\\S*|ಮಿನಿಟ\\S*|মিনিট\\S*|મિનિટ\\S*|ਮਿੰਟ\\S*|ਮਿਨਟ\\S*|മിനിറ്റ\\S*|മിനുട്ട\\S*|ମିନିଟ\\S*)';
const HOUR_UNIT = '(?:hour|hours|hr|hrs|ghanta|ghante|ganta\\S*|gante\\S*|mani|घंट\\S*|घण्ट\\S*|आवर\\S*|ऑवर\\S*|तास\\S*|గంట\\S*|అవర\\S*|'
  + 'மணி\\S*|ಗಂಟೆ\\S*|ಅವರ್\\S*|ঘণ্টা\\S*|ঘন্টা\\S*|કલાક\\S*|ਘੰਟ\\S*|മണിക്കൂ\\S*|ଘଣ୍ଟ\\S*)';
// "2 minutes ago", "10 मिनट पहले": a time past, never a time to call back.
const PAST = /(?:^| )(?:ago|before|pehle|pahle|पहले|पहिले|आधी|ముందు|முன்பு|ಹಿಂದೆ|আগে|પહેલા|ਪਹਿਲਾਂ|മുമ്പ്|ପୂର୍ବରୁ)(?: |$)/;

const UNIT_WORD = new RegExp(`^(?:${MINUTE_UNIT}|${HOUR_UNIT})$`);

// "Call me in a minute" is honoured: 1 minute at least, 90 at most.
function clamp(n) { return Math.min(90, Math.max(1, n)); }

// Minutes heard in a reply, clamped to 1..90, and whether a unit was said with them.
// Returns null when no time is mentioned.
function readMinutes(text, list) {
  // "in a minute" is one minute.
  let t = (' ' + normalize(text) + ' ').replace(/ an? (min|mins|minute) /g, ' 1 minute ');
  // English number words in the language's script ("टू मिनिट्स"), only right before a unit:
  // inside other words ("अटेन्ड", "जीवन") they are not numbers.
  const unitNumbers = {};
  for (const L of list) Object.assign(unitNumbers, L.unitNumbers || {});
  for (const word of Object.keys(unitNumbers).sort((a, b) => b.length - a.length)) {
    t = t.replace(new RegExp('(^| )' + normalize(word) + ' ?(?=' + MINUTE_UNIT + '|' + HOUR_UNIT + ')', 'g'), '$1' + unitNumbers[word] + ' ');
  }
  const numbers = {};
  for (const L of list) Object.assign(numbers, L.numbers || {});
  // Longest phrases first, so "aadha ghanta" wins over "ghanta".
  for (const word of Object.keys(numbers).sort((a, b) => b.length - a.length)) {
    const k = normalize(word);
    if (LATIN.test(k)) t = t.split(' ' + k + ' ').join(' ' + numbers[word] + ' ');
    else t = t.split(k).join(' ' + numbers[word] + ' ');
  }
  let m = t.match(new RegExp('(\\d{1,3})\\s*' + MINUTE_UNIT));
  if (m) return { minutes: clamp(Number(m[1])), unit: true };
  m = t.match(new RegExp('(\\d{1,2})\\s*' + HOUR_UNIT));
  if (m) return { minutes: clamp(Number(m[1]) * 60), unit: true };
  m = t.match(/(\d{1,3})/);
  if (m && Number(m[1]) >= 5 && Number(m[1]) <= 180) return { minutes: clamp(Number(m[1])), unit: false };
  return null;
}
function extractMinutes(text, list) {
  const r = readMinutes(text, list);
  return r ? r.minutes : null;
}

// ---- English said in an Indian language's script ---------------------------------------
// The Indian-language recognisers write English words in their own script: "after 2 minutes" on a
// Hindi call arrives as "आफ्टर 2 मिनिट्स". Each language file lists such words (englishWords).
// Devanagari is shared by Hindi and Marathi, so only the call's own list is used for it.
const ZW = /[\u200c\u200d]/g;
const DEVANAGARI = /[\u0900-\u097f]/;
function englishWordsFor(code) {
  const out = {};
  for (const c of langs.codes()) {
    if (c === 'hi' || c === 'mr') continue;
    Object.assign(out, langs.get(c).englishWords || {});
  }
  Object.assign(out, langs.get(code === 'mr' ? 'mr' : 'hi').englishWords || {});
  const map = new Map();
  for (const [w, en] of Object.entries(out)) map.set(normalize(w).replace(ZW, ''), en);
  return map;
}
const englishCache = new Map();
const englishWords = (code) => {
  if (!englishCache.has(code)) englishCache.set(code, englishWordsFor(code));
  return englishCache.get(code);
};
// Every English word Care Taker knows, for replies already in Latin letters.
let latinEnglish = null;
function knownEnglish() {
  if (latinEnglish) return latinEnglish;
  latinEnglish = new Set();
  const add = (s) => { for (const w of normalize(s).split(' ')) if (w && LATIN.test(w)) latinEnglish.add(w); };
  const en = langs.get('en');
  for (const list of Object.values(en.keywords || {})) list.forEach(add);
  Object.keys(en.numbers || {}).forEach(add);
  Object.keys(en.counts || {}).forEach(add);
  for (const c of langs.codes()) Object.values(langs.get(c).englishWords || {}).forEach(add);
  return latinEnglish;
}

// The reply with the English words it holds written back in English, and how much of it is English.
// "आफ्टर 2 मिनिट्स" -> "after 2 minutes"; "बाद में कॉल करो" -> "बाद में call करो".
function romanize(text, code) {
  const map = englishWords(code);
  const known = knownEnglish();
  const words = normalize(text).replace(ZW, '').split(' ').filter(Boolean);
  let english = 0; let other = 0;
  const out = words.map((w) => {
    if (/^\d+$/.test(w)) return w;
    const en = map.get(w);
    if (en) { english += 1; return en; }
    if (LATIN.test(w) && known.has(w)) { english += 1; return w; }
    other += 1;
    return w;
  });
  return { text: out.join(' '), english, other, words: out };
}

// ---- A tablet count: "5 left", "पाँच बची हैं", "ఐదు ఉన్నాయి", "फाइव टैबलेट्स" ------------------
// Digits in any Indian script are read as digits. Number words come from the call's language
// and English (counts), with the endings below.
const DIGIT_BASES = [0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66];
function asciiDigits(s) {
  return String(s || '').replace(/[\u0966-\u096f\u09e6-\u09ef\u0a66-\u0a6f\u0ae6-\u0aef\u0b66-\u0b6f\u0be6-\u0bef\u0c66-\u0c6f\u0ce6-\u0cef\u0d66-\u0d6f]/g,
    (ch) => String(ch.charCodeAt(0) - DIGIT_BASES.find((b) => ch.charCodeAt(0) >= b && ch.charCodeAt(0) <= b + 9)));
}
// Endings a number word takes: an emphatic vowel in place of the last one ("ఐదు" -> "ఐదే", only
// five), or a word joined after it ("ఐదున్నాయి", "পাঁচটা", "ପାଞ୍ଚଟି"). Only these: a plain prefix
// would read "ఆరోగ్యం" (health) as six.
const NUMBER_ENDINGS = {
  te: { emph: '\u0c47', after: ['\u0c28\u0c4d\u0c28\u0c3e\u0c2f\u0c3f'] },
  ta: { emph: '\u0bc7', after: [] }, kn: { emph: '\u0cc7', after: [] }, ml: { emph: '\u0d47', after: [] },
  bn: { emph: '', after: ['\u099f\u09be', '\u099f\u09bf', '\u099f\u09cb'] }, or: { emph: '', after: ['\u0b1f\u0b3f', '\u0b1f\u0b3e'] },
};
function numberWordMatch(w, k, code) {
  if (w === k) return true;
  const e = NUMBER_ENDINGS[code];
  if (!e || LATIN.test(k)) return false;
  if (e.after.some((a) => w === k + a)) return true;
  return !!e.emph && /\p{M}$/u.test(k) && w === k.replace(/\p{M}$/u, '') + e.emph;
}
const TABLET_WORDS = /^(tablet|tablets|pill|pills|left|remaining|goli|goliyan|गोली|गोलियां|गोलियाँ|बची|बचे|बाकी|मात्रलु|మాత్రలు|మాత్రలే|మిగిలి\S*|மாத்திரை\S*|மீதி\S*|ಮಾತ್ರೆ\S*|ഗുളിക\S*|ট্যাবলেট|বড়ি|ગોળી\S*|ਗੋਲੀ\S*|ବଟିକା\S*)$/;
function readCount(text, code) {
  const list = langsFor(code);
  const counts = {};
  for (const L of [...list].reverse()) Object.assign(counts, L.counts || {});
  const roman = romanize(asciiDigits(text), code).text;
  let t = ' ' + roman + ' ';
  // Phrases first ("all gone", "ఏమీ లేవు").
  for (const [w, n] of Object.entries(counts)) if (normalize(w).includes(' ')) t = t.split(' ' + normalize(w) + ' ').join(` ${n} `);
  const single = Object.entries(counts).filter(([w]) => !normalize(w).includes(' ')).map(([w, n]) => [normalize(w), n]).sort((a, b) => b[0].length - a[0].length);
  const nums = [];
  const words = t.trim().split(' ').filter(Boolean);
  words.forEach((w, i) => {
    let n = null;
    if (/^\d{1,3}$/.test(w)) n = Number(w);
    else {
      const hit = single.find(([k]) => numberWordMatch(w, k, code));
      if (hit) n = hit[1];
    }
    if (n !== null) nums.push({ n, i });
  });
  // "forty five", "నలభై ఐదు": tens and then a unit are one number.
  const joined = [];
  for (let k = 0; k < nums.length; k++) {
    const a = nums[k]; const b = nums[k + 1];
    if (b && b.i === a.i + 1 && a.n >= 20 && a.n <= 90 && a.n % 10 === 0 && b.n >= 1 && b.n <= 9) { joined.push({ n: a.n + b.n, i: b.i }); k++; } else joined.push(a);
  }
  if (!joined.length) return null;
  // Of several numbers, the one next to "tablets" or "left".
  const near = joined.find(({ i }) => TABLET_WORDS.test(words[i + 1] || '') || TABLET_WORDS.test(words[i - 1] || ''));
  return (near || joined[0]).n;
}

// Words that only an English sentence has. "OK", "yes", "busy", "call", "tablet" are said inside
// every Indian language, so they alone never make a reply English.
const ENGLISH_GRAMMAR = new Set(['i', 'am', 'was', 'is', 'are', 'my', 'your', 'me', 'you', 'she', 'it', 'we', 'they', 'the',
  'in', 'on', 'at', 'after', 'before', 'to', 'for', 'with', 'and', 'not', 'will', 'can', 'do', 'dont', 'did', 'didnt',
  'have', 'havent', 'has', 'had', 'already', 'just', 'went', 'gone', 'took', 'taken', 'what', 'when', 'please', 'im', 'ive', 'its', 'he']);
// A reply said in English: at least two English words, one of them grammar, and three in four
// words English (a name, "Arjun", may be the fourth). Mixed replies ("बाद में call करो in 2
// minutes", "nenu outside unnanu") are not English: the call stays in its language.
function saidInEnglish(text, code) {
  const r = romanize(text, code);
  if (r.english < 2) return false;
  if (!r.words.some((w) => ENGLISH_GRAMMAR.has(w))) return false;
  return r.english / (r.english + r.other) >= 0.75;
}

function parseWords(text, opts = {}) {
  const first = parseOnce(text, opts);
  if (first.reason === 'low confidence' || first.reason === 'nothing heard') return first;
  // Read again with English words written back in English: "नो आई एम योर ब्रदर" is
  // "no i am your brother". The reading that matched the more important intent wins, so a
  // problem said in either reading is never lost, and a "not taken" wins over a "taken".
  const roman = romanize(text, opts.lang);
  if (!roman.english || roman.text === first.heard) return first;
  const second = parseOnce(roman.text, opts);
  const rank = (r) => (r.intent === 'unclear' ? PRIORITY.length : PRIORITY.indexOf(r.intent));
  if (rank(second) < rank(first) || (rank(second) === rank(first) && second.minutesHeard && !first.minutesHeard)) {
    return { ...second, text: first.text, heard: second.heard, original: first.heard };
  }
  return first;
}

function parseOnce(text, opts = {}) {
  const { lang, confidence } = opts;
  const heard = normalize(text);
  const base = { text: String(text || ''), heard, confidence: typeof confidence === 'number' ? confidence : null };
  if (!heard) return { ...base, intent: 'unclear', reason: 'nothing heard' };
  if (typeof confidence === 'number' && confidence < MIN_CONFIDENCE) {
    return { ...base, intent: 'unclear', reason: 'low confidence' };
  }
  const list = langsFor(lang);
  for (const intent of PRIORITY) {
    for (const L of list) {
      let hit = (L.keywords[intent] || []).find((k) => contains(heard, k));
      // "Took it 10 minutes ago": a minute or hour word in a time past is not a "later".
      if (hit && intent === 'later' && PAST.test(heard) && UNIT_WORD.test(normalize(hit))) hit = null;
      if (hit) {
        const minutes = extractMinutes(text, list);
        const out = { ...base, intent, matched: hit, matchedLang: L.code };
        if (minutes) out.minutesHeard = true;
        if (intent === 'later' || intent === 'notEaten') out.minutes = minutes || DEFAULT_MINUTES;
        else if (minutes) out.minutes = minutes;
        // "I took two and I feel dizzy": the nurse hears about both.
        if (intent === 'unwell') {
          const two = list.map((x) => (x.keywords.doubleDose || []).find((k) => contains(heard, k))).find(Boolean);
          if (two) { out.also = ['doubleDose']; out.alsoMatched = two; }
        }
        return out;
      }
    }
  }
  // No keyword, but a number with a unit ("2 మినిట్స్", "आफ्टर 2 मिनिट्स"): a time to call back.
  // A bare number is not enough, and a time past ("2 minutes ago") is not one.
  const said = readMinutes(text, list);
  if (said && said.unit && !PAST.test(heard)) return { ...base, intent: 'later', matched: 'time said', minutesHeard: true, minutes: said.minutes };
  return { ...base, intent: 'unclear', reason: 'no rule matched' };
}

// A clear yes, before anything moves toward "taken": heard with confidence (when the recogniser
// gave a score), and in Latin script made only of yes, taken and filler words. "yeah talk" is not
// a clear yes. Indic replies, where suffixes join the verb, must be short.
const TAKEN_MIN_CONFIDENCE = 0.7;
const FILLER = new Set(['i', 'it', 'its', 'ive', 'have', 'has', 'had', 'already', 'ji', 'sir', 'madam', 'maam', 'please', 'the', 'my', 'a',
  'tablet', 'tablets', 'medicine', 'one', 'them', 'they', 'did', 'do', 'is', 'that', 'thats', 'just', 'now', 'well', 'oh', 'and',
  'after', 'before', 'breakfast', 'lunch', 'dinner', 'food', 'all', 'right', 'correct', 'same', 'the', 'thank', 'you', 'thanks',
  // The medicine named in the patient's own words, as typed or heard in Latin script ("goli kha li").
  'pill', 'pills', 'goli', 'goliyan', 'goliya', 'dawai', 'dawa', 'dava', 'davai', 'dawaai', 'aushadh', 'aushadhi', 'aushadha',
  'maathirai', 'mathirai', 'maatirai', 'maatre', 'matre', 'gulige', 'gulike', 'mandu', 'mandulu', 'gulika', 'marunnu',
  'oshudh', 'osudh', 'oushadham']);
// "Yeah, I took it in the morning, after breakfast", "she had it at 9 with milk": a reply the rules
// already read as taken may also say when, how, or who. Those words do not make it less clear. A
// bare yes gets no such room ("yeah talk" stays unclear), and nothing here is a word of doubt.
const WHEN_AND_WHO = new Set(['in', 'at', 'on', 'this', 'morning', 'afternoon', 'evening', 'night', 'today', 'tonight', 'time', 'oclock', 'am', 'pm', 'ago', 'hour', 'hours',
  'minute', 'minutes', 'min', 'mins', 'with', 'water', 'milk', 'meal', 'tea', 'coffee', 'of', 'course', 'only', 'itself', 'as', 'usual', 'always', 'every', 'day', 'daily',
  'regularly', 'properly', 'back', 'earlier', 'while', 'then', 'around', 'about', 'an', 'so', 'too', 'also', 'actually', 'yes', 'yeah', 'yep', 'he', 'she', 'him', 'her', 'his',
  'we', 'me', 'son', 'daughter', 'child', 'baby', 'kid', 'to', 'on', 'up', 'out', 'face', 'hair', 'scalp', 'skin', 'body', 'cream', 'lotion', 'shampoo', 'serum', 'wash',
  'capsule', 'capsules', 'syrup', 'drops', 'dose']);
function clearYes(r, code, { via = 'voice' } = {}) {
  if (!r || !r.heard) return false;
  if (via === 'voice' && typeof r.confidence === 'number' && r.confidence < TAKEN_MIN_CONFIDENCE) return false;
  const words = r.heard.split(' ').filter(Boolean);
  const said = r.intent === 'taken';
  if (!LATIN.test(r.heard)) return words.length <= (said ? 12 : 6);
  const ok = new Set(said ? [...FILLER, ...WHEN_AND_WHO] : FILLER);
  for (const L of langsFor(code)) {
    for (const intent of ['yes', 'taken']) for (const k of L.keywords[intent] || []) for (const w of normalize(k).split(' ')) ok.add(w);
  }
  return words.every((w) => ok.has(w) || (said && /^\d{1,4}$/.test(w)));
}

// "I will take it at night": a part of the day named in a reply, in any of the languages or in
// English as people mix it in. Only parts still ahead today: a call cannot be moved to the past.
const PARTS_OF_DAY = {
  night: ['night', 'tonight', 'nite', 'raat', 'raath', 'ratri', 'raatri', 'rathri', 'रात', 'नाइट', 'రాత్రి', 'నైట్', 'இரவு', 'ராத்திரி', 'நைட்',
    'ರಾತ್ರಿ', 'ನೈಟ್', 'രാത്രി', 'നൈറ്റ്', 'रात्री', 'রাতে', 'রাত', 'নাইট', 'રાત્રે', 'રાતે', 'નાઇટ', 'ਰਾਤ', 'ਨਾਈਟ', 'ରାତି', 'ନାଇଟ'],
  evening: ['evening', 'shaam', 'sham', 'saayantram', 'sayantram', 'शाम', 'ईवनिंग', 'సాయంత్రం', 'ఈవినింగ్', 'மாலை', 'ஈவினிங்', 'ಸಂಜೆ',
    'വൈകുന്നേരം', 'संध्याकाळी', 'সন্ধ্যা', 'সন্ধ্যায়', 'સાંજે', 'ਸ਼ਾਮ', 'ସନ୍ଧ୍ୟା'],
};
const PART_TIMES = { evening: '18:30', night: '21:00' };
function partOfDay(text) {
  const heard = normalize(text);
  if (!heard) return null;
  for (const part of ['night', 'evening']) if (PARTS_OF_DAY[part].some((k) => contains(heard, k))) return part;
  return null;
}

const LABELS = {
  greeting: 'Greeting', checkMedicine: 'Wants the medicine checked', count: 'Count',
  unwell: 'Feels unwell', doubleDose: 'Double dose', optOut: 'Stop calls', wantPerson: 'Wants a person', someoneElse: 'Someone else answered',
  stopped: 'Stopped the medicine', notEaten: 'Not eaten yet', later: 'Call later', notTaken: 'Not taken',
  taken: 'Taken', no: 'No', yes: 'Yes', goAhead: 'Yes, go ahead', unclear: 'Unclear',
  wrongPerson: 'Wrong person', question: 'Health question', unsure: 'Not sure',
  tookOtherTime: 'Took it at another time',
};

// "I took two": the number two in the words that matched, in the reply's language or English.
// "Twice" or "again" ("do baar", "dobara", "rendu sarlu") counts times, never tablets.
function saysTwo(r, code) {
  if (!r || !r.matched) return false;
  const m = normalize(r.matched);
  const times = [...(langs.get(code).times || []), ...(langs.get('en').times || [])];
  if (times.some((w) => contains(m, w))) return false;
  const words = [...(langs.get(code).two || []), ...(langs.get('en').two || [])];
  return words.some((w) => contains(m, w));
}

// Deterministic clinical triage severity classification for patient replies and flags.
// Never generates medical advice; only categorises urgency for nurse callback routing.
// Latin-script words are matched on word edges. Indian scripts are matched as written: a word
// edge (\b) only knows Latin letters, so it must not be used around them.
const CRITICAL_LATIN_RE = /\b(chest\s*pain|breath(?:ing|less)|shortness\s*of\s*breath|faint(?:ed|ing)?|unconscious|bleed(?:ing)?|blood|seizure|stroke|collapse|overdose|108|took\s*(?:three|four|3|4|5)\b|seene\s*(?:me|mein)\s*dard|chh?aa?ti\s*(?:me|mein)\s*dard|saans\s*(?:nahi|nahin|phool)|behosh|chh?aa?th?i\s*noppi|gunde\s*noppi|oopiri)/i;
const CRITICAL_INDIC_RE = /(छाती\s*में\s*दर्द|सीने\s*में\s*दर्द|सांस|साँस|बेहोश|खून|ఊపిరి|ఛాతీ\s*నొప్పి|ఛాతి\s*నొప్పి|గుండె\s*నొప్పి|స్పృహ|மூச்சு|நெஞ்சு\s*வலி|ಉಸಿರು|ಎದೆ\s*ನೋವು)/;
const CRITICAL_SYMPTOM_RE = { test: (text) => CRITICAL_LATIN_RE.test(text) || CRITICAL_INDIC_RE.test(text) || EMERGENCY_LATIN_RE.test(text) };

// A few phrases mean "get a nurse now", whatever else was said and whichever language the
// patient's record names. They win over a yes, a no and an unclear reply, so "yes, but I cannot
// breathe" is never read as a plain yes. Said with "not" in front they still go to the nurse:
// a needless call back is the safe mistake.
const EMERGENCY_LATIN_RE = /\b(chest\s*pain|(?:can\s*not|cannot|can'?t|not\s*able\s*to|unable\s*to|hard\s*to|trouble|difficulty)\s*breath(?:e|ing)?|breathless|shortness\s*of\s*breath|faint(?:ed|ing)?|unconscious|seizure|collapsed?|bleeding|seene\s*(?:me|mein)\s*dard|chh?aa?ti\s*(?:me|mein)\s*dard|saans\s*(?:nahi|nahin|phool)|behosh|chh?aa?th?i\s*noppi|gunde\s*noppi|oopiri)/i;
const EMERGENCY_INDIC_RE = /(छाती\s*में\s*दर्द|सीने\s*में\s*दर्द|सांस|साँस|बेहोश|ఊపిరి|ఛాతీ\s*నొప్పి|ఛాతి\s*నొప్పి|గుండె\s*నొప్పి|స్పృహ|மூச்சு|நெஞ்சு\s*வலி|ಉಸಿರು|ಎದೆ\s*ನೋವು)/;
const ALREADY_URGENT = ['unwell', 'doubleDose', 'wrongMedicine', 'wantPerson'];
// "Hello?", "Who is this?", "How can I help you?": what people say when they pick up the phone.
// Not an answer, and not a health question even where the words hold "can I". The call says again
// who is calling and asks its question again (see flow.js).
const OPENER_RE = /\b(how (?:can|may) i help|what can i do for you|who(?: is|s) (?:this|calling|speaking|it)|who are you|what(?: is|s) this (?:about|regarding|call)|calling from where|where are you calling from)\b/;
const HELLO = ['hello', 'hallo', 'helo', 'hey', 'hi', 'hii', 'good morning', 'good afternoon', 'good evening', 'namaste', 'namaskar', 'namaskaram', 'namaskara', 'vanakkam', 'nomoshkar',
  'हेलो', 'हैलो', 'हलो', 'नमस्ते', 'नमस्कार', 'कौन बोल', 'హలో', 'నమస్కారం', 'ఎవరు మాట్లాడ', 'ஹலோ', 'வணக்கம்', 'யார் பேசுற', 'ಹಲೋ', 'ನಮಸ್ಕಾರ', 'ಯಾರು ಮಾತಾಡ',
  'ഹലോ', 'നമസ്കാരം', 'ആരാണ്', 'हॅलो', 'कोण बोल', 'হ্যালো', 'নমস্কার', 'কে বলছেন', 'હેલો', 'નમસ્તે', 'કોણ બોલ', 'ਹੈਲੋ', 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ', 'ਕੌਣ ਬੋਲ', 'ହେଲୋ', 'ନମସ୍କାର', 'କିଏ କହୁ'];
function greeting(r) {
  if (r.intent === 'question') return OPENER_RE.test(r.heard || '');
  if (r.intent !== 'unclear' || r.reason !== 'no rule matched') return false;
  return OPENER_RE.test(r.heard || '') || HELLO.some((k) => contains(r.heard, normalize(k)));
}

function parse(text, opts = {}) {
  const first = parseWords(text, opts);
  const r = greeting(first) ? { ...first, intent: 'greeting', reason: 'a greeting' } : first;
  if (r.reason === 'nothing heard' || ALREADY_URGENT.includes(r.intent)) return r;
  const said = String(text || '');
  if (!EMERGENCY_LATIN_RE.test(said) && !EMERGENCY_INDIC_RE.test(said)) return r;
  return { ...r, intent: 'unwell', reason: 'emergency phrase', wasIntent: r.intent };
}
function classifySeverity(input = {}, opts = {}) {
  const isStr = typeof input === 'string';
  const text = isStr ? input : String(input.words || input.text || input.reason || '');
  const langCode = (!isStr && input.lang) || opts.lang;
  const parsed = (isStr || (!input.intent && text)) ? parse(text, { ...opts, lang: langCode }) : null;
  const intent = (isStr ? parsed.intent : (input.intent || (parsed && parsed.intent))) || 'unclear';
  const flagType = (!isStr && input.type) || null;

  if (CRITICAL_SYMPTOM_RE.test(text) || intent === 'doubleDose' || intent === 'wrongMedicine') {
    return {
      severity: 'critical',
      tier: 1,
      urgent: true,
      escalate: true,
      intent,
      reason: intent === 'doubleDose'
        ? 'Potential overdose or double dose reported'
        : intent === 'wrongMedicine'
          ? 'Wrong medication reported'
          : 'Critical symptom reported: immediate nurse callback and 108 advisory',
    };
  }
  if (intent === 'unwell' || intent === 'wantPerson' || flagType === 'urgent') {
    return {
      severity: 'high',
      tier: 2,
      urgent: true,
      escalate: true,
      intent,
      reason: 'Patient reported side effects, discomfort, or requested a nurse',
    };
  }
  if (
    ['stopped', 'question', 'optOut'].includes(intent)
    || ['reading', 'question', 'stoppedEarly', 'notReachable', 'nurse', 'tabletCount'].includes(flagType)
  ) {
    return {
      severity: 'medium',
      tier: 3,
      urgent: false,
      escalate: true,
      intent,
      reason: 'Clinical follow-up or schedule exception requires nurse review',
    };
  }
  return {
    severity: 'low',
    tier: 4,
    urgent: false,
    escalate: false,
    intent,
    reason: 'Routine adherence event',
  };
}

module.exports = { classifySeverity, romanize, saidInEnglish, readCount, partOfDay, PART_TIMES, PARTS_OF_DAY, clearYes, TAKEN_MIN_CONFIDENCE, saysTwo, parse, normalize, contains, extractMinutes, PRIORITY, LABELS, MIN_CONFIDENCE, DEFAULT_MINUTES };
