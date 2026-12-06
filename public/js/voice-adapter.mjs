// How a call is voiced, behind one small interface, so the call logic never changes:
//   start(), play(line), listen() returning { text, confidence } | { silence } | { error }, end().
// Simulated is the on-screen phone as before. Browser is live voice: the patient speaks to Chrome,
// and Care Taker answers with recorded clips for fixed lines and a natural voice for the rest.
// Pure functions here have no browser APIs, so they are tested in node.

// Which mode this page uses. ?voice=browser works only when the server allows live voice.
// Phone mode includes live voice in the browser, so one demo can use both.
export function resolveMode(serverMode, search = '') {
  const asked = new URLSearchParams(search).get('voice');
  if (asked === 'simulated') return { mode: 'simulated', notice: '' };
  if (serverMode === 'browser' || serverMode === 'phone') return { mode: 'browser', notice: '' };
  if (asked === 'browser') return { mode: 'simulated', notice: 'Live voice is off on this server, so the call uses the simulated voice.' };
  return { mode: 'simulated', notice: '' };
}

// In live voice a recorded clip plays only for a fixed line (no name, time or number in it)
// that has an .mp3 file. Every other line is spoken fresh, so it always says the right thing.
export function liveClip(line, clips = []) {
  if (!line || !line.fixed || !line.lineId || !Array.isArray(clips)) return null;
  return clips.includes(`${line.lineId}.mp3`) ? `/audio/${line.lang || 'en'}/${line.lineId}.mp3` : null;
}

const norm = (s) => String(s || '').toLowerCase().replace(/[\p{P}\p{S}]/gu, ' ').replace(/\s+/g, ' ').trim();
const known = (word, said) => said.some((w) => w === word || (word.length > 2 && w.startsWith(word)) || (w.length > 2 && word.startsWith(w)));

// Barge-in: words heard while Care Taker speaks count as the patient only if at least one of
// them is not in the line being spoken. Otherwise it is the speaker's own echo.
export function isBargeIn(heard, lineText) {
  const words = norm(heard).split(' ').filter(Boolean);
  if (!words.length) return false;
  const said = norm(lineText).split(' ').filter(Boolean);
  return words.some((w) => !known(w, said));
}

// A whole sentence made only of the line's own words is the speaker's echo, whenever it arrives.
// It must never count as an answer: the read-back itself says "yes".
export function looksLikeEcho(heard, lineText) {
  const words = norm(heard).split(' ').filter(Boolean);
  return words.length >= 4 && !isBargeIn(heard, lineText);
}

// ---- what the microphone hears ------------------------------------------------------------
// Browser speech recognition also hears Care Taker's own voice and the room. A result is acted on
// only if it is not an echo of the last prompt and the recogniser is sure enough of it.
export const LISTEN_DELAY_MS = 400; // the microphone opens this long after Care Taker stops speaking
export const MIN_HEARD_CONFIDENCE = 0.6;
const SHORT_ANSWERS = new Set(['yes', 'no', 'yeah', 'yep', 'nope', 'ok', 'okay', 'haan', 'han', 'ha', 'nahi', 'nahin', 'ji', 'avunu', 'ledu', 'kaadu',
  'aamaam', 'illai', 'houdu', 'illa', 'ho', 'nako', 'na', 'అవును', 'లేదు', 'కాదు', 'हाँ', 'हां', 'नहीं', 'ஆமாம்', 'இல்லை', 'ಹೌದು', 'ಇಲ್ಲ',
  'അതെ', 'ഇല്ല', 'हो', 'नाही', 'হ্যাঁ', 'না', 'હા', 'ના', 'ਹਾਂ', 'ਨਹੀਂ', 'ହଁ', 'ନା']);
// Two words are the same word said or heard a little differently ("taking" and "taken").
const alike = (a, b) => {
  if (a === b) return true;
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n += 1;
  return n >= 3 && n >= 0.6 * Math.min(a.length, b.length);
};

// An echo: half or more of the words heard are in the prompt ("My speaking with" for "Am I
// speaking with Lakshmi?"). A short answer such as "yes" is never an echo, even when the prompt
// says "say yes".
export function echoOfPrompt(heard, prompt) {
  const words = norm(heard).split(' ').filter(Boolean);
  const said = norm(prompt).split(' ').filter(Boolean);
  if (!words.length || !said.length) return false;
  if (words.every((w) => SHORT_ANSWERS.has(w))) return false;
  const echoed = words.filter((w) => said.some((x) => alike(w, x))).length;
  return words.length === 1 ? echoed === 1 : echoed / words.length >= 0.5;
}

// Why a final result is not acted on: 'echo', 'low' (confidence), or '' when it is the patient.
export function rejectHeard({ text, confidence } = {}, prompt = '', min = MIN_HEARD_CONFIDENCE) {
  if (!norm(text)) return 'empty';
  if (echoOfPrompt(text, prompt)) return 'echo';
  if (typeof confidence === 'number' && confidence > 0 && confidence < min) return 'low';
  return '';
}

// Keeps the call going when live voice fails: the first provider, network or microphone error
// switches the rest of the call to the simulated voice and tells the screen once.
export function withFallback(live, simulated, onFallback = () => {}) {
  let failed = false;
  const fall = (err) => {
    if (failed) return;
    failed = true;
    try { live.stop(); } catch { /* already stopped */ }
    onFallback(err);
  };
  return {
    get mode() { return failed ? 'simulated' : 'browser'; },
    get interrupted() { return !failed && !!live.interrupted; },
    async start(ctx) {
      if (failed) return;
      try { await live.start(ctx); } catch (err) { fall(err); }
    },
    async play(line, opts) {
      if (!failed) {
        try { return await live.play(line, opts); } catch (err) { fall(err); }
      }
      return simulated.play(line, opts);
    },
    async listen(opts) {
      if (!failed) {
        try {
          const r = await live.listen(opts);
          if (r && r.error) throw new Error(r.error);
          return r;
        } catch (err) { fall(err); }
      }
      return simulated.listen(opts);
    },
    stop() { live.stop(); simulated.stop(); },
    end() { live.end(); simulated.end(); },
  };
}
