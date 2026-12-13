'use strict';
// Rule-based understanding of short spoken replies. Per-language keyword lists live in lang/*.json.
// First match in PRIORITY wins. Anything that matches nothing, or is heard with low confidence, is unclear.
// There is deliberately no fallback that turns an uncertain reply into "taken".
const langs = require('./lang');

const PRIORITY = ['unwell', 'doubleDose', 'optOut', 'wrongPerson', 'wantPerson', 'someoneElse', 'stopped', 'notEaten', 'later', 'question', 'unsure', 'notTaken', 'taken', 'no', 'yes', 'goAhead'];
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
const PAST = /(?:^| )(?:ago|back|before|pehle|pahle|पहले|पहिले|आधी|ముందు|முன்பு|ಹಿಂದೆ|আগে|પહેલા|ਪਹਿਲਾਂ|മുമ്പ്|ପୂର୍ବରୁ)(?: |$)/;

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

function parse(text, opts = {}) {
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
      const hit = (L.keywords[intent] || []).find((k) => contains(heard, k));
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
function clearYes(r, code, { via = 'voice' } = {}) {
  if (!r || !r.heard) return false;
  if (via === 'voice' && typeof r.confidence === 'number' && r.confidence < TAKEN_MIN_CONFIDENCE) return false;
  const words = r.heard.split(' ').filter(Boolean);
  if (!LATIN.test(r.heard)) return words.length <= 6;
  const ok = new Set(FILLER);
  for (const L of langsFor(code)) {
    for (const intent of ['yes', 'taken']) for (const k of L.keywords[intent] || []) for (const w of normalize(k).split(' ')) ok.add(w);
  }
  return words.every((w) => ok.has(w));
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

module.exports = { partOfDay, PART_TIMES, PARTS_OF_DAY, clearYes, TAKEN_MIN_CONFIDENCE, saysTwo, parse, normalize, contains, extractMinutes, PRIORITY, LABELS, MIN_CONFIDENCE, DEFAULT_MINUTES };
