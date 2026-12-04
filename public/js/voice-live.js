// The two voices behind the VoiceAdapter interface (see voice-adapter.mjs).
// Simulated: exactly the on-screen phone voice as before (voice.js).
// Live (browser): Chrome listens; Care Taker answers with recorded .mp3 clips for fixed lines and
// Sarvam's natural voice for the rest. The patient can talk over a line to answer early (barge-in).
import { post } from './lib.js';
import * as voice from './voice.js';
import { liveClip, isBargeIn, looksLikeEcho, withFallback } from './voice-adapter.mjs';

const Recognition = () => window.SpeechRecognition || window.webkitSpeechRecognition;
const ECHO_GRACE_MS = 800; // the speaker's last words can still reach the microphone just after a line

function simulatedVoice() {
  return {
    mode: 'simulated',
    interrupted: false,
    async start() {},
    play: (line, o = {}) => voice.speakLine(line, o.speechCode, { sarvamKey: !!o.sarvamKey, clips: o.clips || [] }),
    listen: (o = {}) => voice.listen({ speechCode: o.speechCode, onInterim: o.onInterim, silenceMs: o.silenceMs }),
    stop() { voice.stopListening(); voice.stopSpeaking(); },
    end() { voice.stopListening(); voice.stopSpeaking(); },
  };
}

// One listening session per turn. It opens while Care Taker speaks, so the patient can talk over
// a line, and ignores what is only the speaker's own echo.
class Hearing {
  constructor(speechCode, { onInterim, onBarge }) {
    this.code = speechCode;
    this.onInterim = onInterim || (() => {});
    this.onBarge = onBarge || (() => {});
    this.spoken = '';
    this.speakingNow = false;
    this.quietAt = 0;
    this.done = false;
    this.outcome = null;
    this.waiter = null;
    this.timer = null;
    this.silenceMs = 8000;
    this.open();
  }

  speaking(text) { this.speakingNow = true; this.spoken += ` ${text}`; }
  doneSpeaking() { if (this.speakingNow) { this.speakingNow = false; this.quietAt = Date.now(); } }
  echoWindow() { return this.speakingNow || Date.now() - this.quietAt < ECHO_GRACE_MS; }

  barge() {
    this.speakingNow = false;
    this.quietAt = 0;
    this.onBarge();
  }

  open() {
    const Rec = Recognition();
    const rec = new Rec();
    this.rec = rec;
    rec.lang = this.code;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const said = res[0].transcript;
        if (res.isFinal) {
          if (this.echoWindow() && !isBargeIn(said, this.spoken)) continue;
          if (looksLikeEcho(said, this.spoken)) continue;
          // Chrome reports 0 when it computed no score; that is sent as "unknown", not as low.
          const c = res[0].confidence;
          return this.settle({ text: said, confidence: c > 0 ? c : null });
        }
        interim += said;
      }
      if (!interim) return;
      if (this.echoWindow()) {
        if (!isBargeIn(interim, this.spoken)) return;
        this.barge();
      }
      this.onInterim(interim);
      this.rearm();
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      this.settle({ error: e.error });
    };
    // Chrome stops on its own after a pause: open again until the turn is settled.
    rec.onend = () => {
      if (this.done) return;
      try { this.open(); } catch (err) { this.settle({ error: err.message }); }
    };
    rec.start();
  }

  settle(r) {
    if (this.done) return;
    if (r.text && this.speakingNow) this.barge();
    this.done = true;
    clearTimeout(this.timer);
    try { this.rec.abort(); } catch { /* already stopped */ }
    this.outcome = r;
    if (this.waiter) this.waiter(r);
  }

  // The silence clock starts when Care Taker stops speaking, and restarts while the patient talks.
  result(silenceMs) {
    this.silenceMs = silenceMs;
    if (this.outcome) return Promise.resolve(this.outcome);
    return new Promise((resolve) => { this.waiter = resolve; this.rearm(); });
  }

  rearm() {
    if (!this.waiter) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.settle({ silence: true }), this.silenceMs);
  }

  abort() { this.settle({ aborted: true }); }
}

function liveVoice() {
  let hearing = null;
  let audio = null;
  let stopAudio = () => {};
  const ready = new Map(); // text -> promise of a playable source, fetched ahead for the whole turn

  const speech = (line) => {
    const key = `${line.lang}|${line.text}`;
    if (!ready.has(key)) {
      ready.set(key, post('/api/tts', { text: voice.cleanForSpeech(line.text, line.lang), lang: line.lang })
        .then((r) => {
          if (!r || !r.audio) throw new Error('no audio from the voice service');
          return `data:${r.mime || 'audio/mpeg'};base64,${r.audio}`;
        }));
      ready.get(key).catch(() => ready.delete(key));
    }
    return ready.get(key);
  };

  const playSrc = (src, onStart) => new Promise((resolve, reject) => {
    const a = new Audio(src);
    audio = a;
    let done = false;
    let guard = setTimeout(() => finish(), 20000);
    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      if (audio === a) audio = null;
      stopAudio = () => {};
      if (err) reject(err); else resolve();
    };
    stopAudio = () => { try { a.pause(); } catch { /* ignore */ } finish(); };
    a.onplaying = () => { if (onStart) onStart(); };
    a.onloadedmetadata = () => {
      if (Number.isFinite(a.duration) && a.duration > 0) {
        clearTimeout(guard);
        guard = setTimeout(() => finish(), Math.ceil(a.duration * 1000) + 1500);
      }
    };
    a.onended = () => finish();
    a.onerror = () => finish(new Error('the voice could not play'));
    a.play().catch((err) => finish(err));
  });

  const self = {
    mode: 'browser',
    interrupted: false,
    async start() {
      if (!Recognition()) throw new Error('this browser has no speech recognition');
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      s.getTracks().forEach((t) => t.stop());
    },
    // o.first marks the first line of a turn; o.lines are all its lines, fetched ahead.
    async play(line, o = {}) {
      if (o.first) {
        self.interrupted = false;
        if (hearing) hearing.abort();
        hearing = o.expectReply
          ? new Hearing(o.speechCode, { onInterim: o.onInterim, onBarge: () => { self.interrupted = true; stopAudio(); } })
          : null;
        for (const l of o.lines || []) if (!liveClip(l, o.clipsFor ? o.clipsFor(l) : o.clips)) speech(l);
      }
      if (self.interrupted) return 'skipped';
      const clip = liveClip(line, o.clips);
      if (hearing) hearing.speaking(line.text);
      let how = 'file';
      if (clip) {
        try { await playSrc(clip, o.onStart); } catch { how = 'sarvam'; }
      } else how = 'sarvam';
      if (how === 'sarvam' && !self.interrupted) {
        const src = await speech(line);
        if (!self.interrupted) await playSrc(src, o.onStart);
      }
      if (hearing) hearing.doneSpeaking();
      return self.interrupted ? 'skipped' : how;
    },
    async listen(o = {}) {
      if (!hearing) hearing = new Hearing(o.speechCode, { onInterim: o.onInterim });
      hearing.onInterim = o.onInterim || hearing.onInterim;
      hearing.doneSpeaking();
      const h = hearing;
      const r = await h.result(o.silenceMs || 8000);
      if (hearing === h) hearing = null;
      return r;
    },
    stop() {
      stopAudio();
      if (audio) { try { audio.pause(); } catch { /* ignore */ } audio = null; }
      if (hearing) { hearing.abort(); hearing = null; }
    },
    end() { self.stop(); ready.clear(); },
  };
  return self;
}

// The voice for one call. Live voice falls back to the simulated voice on any error.
export function createVoice(mode, { onFallback } = {}) {
  const sim = simulatedVoice();
  if (mode !== 'browser') return sim;
  return withFallback(liveVoice(), sim, onFallback);
}
