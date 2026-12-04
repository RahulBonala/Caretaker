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
