// Patient phone: a keypad phone that rings at each dose time and talks in the patient's language.
import { api, fillSelect, post, esc, icon, hm, partOfDay, toast, busy, config, intentStatus, paint, SLOT_LABEL, store, clockTime, clockDay, clockIso, photosFrom, reportLine, packFacts } from '../lib.js';
import { holdToConfirm, burst, morph } from '../feedback.js';
import * as voice from '../voice.js';
import { createVoice } from '../voice-live.js';
import { resolveMode, LISTEN_DELAY_MS } from '../voice-adapter.mjs';
import { handset, MEANING } from '../handset.js';

const RING_TIMEOUT_MS = 20000;
const RERING_MS = 2500;      // after a decline: the missed call shows on the lock screen, then it rings again
const SUMMARY_MS = 4000;     // the "Call ended" card stays this long (or until tapped), then the lock screen
const LINE_PAUSE_MS = 300;   // a short breath between two lines of one turn, no dead air
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY_TIMEOUT_MS = 10000;
const SILENCE_MS = 8000;
const FOLLOW_MS = 300;       // during a real call the page asks for that one call this often

let el;
let cfg;
let patients = [];
let pid = null;
let L = null;            // language info of the selected patient
let call = null;
let phase = 'idle';      // idle | ringing | speaking | listening | typing | waitingKey | processing | ended
let token = 0;           // bumps on unmount or patient change, so stale async work stops
let ringTimer = null;
let keyTimer = null;
let keyDeadline = 0;
let interim = '';
let heard = null;
let micNote = '';
let lastTranscriptLen = -1;
let lastChipState = 'none';
let lastChipLabel = '';
let lastChipCallId = null;
let pageMode = 'simulated'; // simulated | browser (live voice), from VOICE_MODE and ?voice=
let vx = null;              // the VoiceAdapter for the current call
let voiceNote = '';
let liveFailed = false; // live voice fell back to the simulated voice on this call
let sentAt = 0;
let answeredAt = 0;         // when this page answered the call, for the in-call timer
let tick = null;            // the in-call timer
let padOpen = false;        // the smartphone keypad is hidden until tapped
let muted = false;
let speaker = false;
let missedNote = null;      // what the lock screen says after a missed call, until the next call
let summaryUntil = 0;       // the ended card shows until then
let summaryTimer = 0;
let capCount = -1;
let reringAt = 0;          // after a decline the lock screen shows until then, even if a poll sees the call ringing
let expectSpeech = false;   // the current turn waits for a spoken reply
let micHeld = false;        // the patient is typing (or tapped a reply): the microphone stays off this turn
let lastPrompt = '';        // what Care Taker just said, so its echo is not taken for the patient
let heardNote = '';         // why the last thing heard was ignored, shown under the call for a moment
let heardNoteTimer = 0;
let langBusy = false;       // a language change is being saved: a poll must not undo it on screen
let writeGen = 0;           // bumps when a save starts and ends: a fetch begun before it is out of date
let bootKind = null;        // the last patient's phone type, kept so the phone shows at once on the next visit
let wantPid = null;         // the patient named in the address (#phone?patient=...), from the nurse's board
let onPage = false;         // this screen is the one showing
let followTimer = 0;        // the fast loop that follows a real call (see follow)
let followBusy = false;
let packSent = null;        // what came of the photo sent after a call asked for one: { callId, ...result } or { callId, error }
// Everything the microphone heard and did not act on (echo, low confidence), for the call suite.
const heardLog = (window.ctHeardLog = window.ctHeardLog || []);
let capsFollow = true;      // the captions follow the newest line until the reader scrolls up
// Time from a reply (or the answer) to the first sound of Care Taker's next line, per turn.
const voiceLog = (window.ctVoiceLog = window.ctVoiceLog || []);

const OUTCOME = {
  taken: 'Dose logged', postponed: 'Call rescheduled', urgent: 'Urgent: a nurse will call you soon',
  stopped: 'Stopped early: care team told', missed: 'Missed: care team told', optOut: 'Calls stopped: care team told', wrongPerson: 'Wrong person: care team told',
};

const OUTCOME_CHIP = {
  taken: 'taken',
  postponed: 'later',
  urgent: 'urgent',
  stopped: 'stopped',
  missed: 'missed',
  optOut: 'optOut',
};

export function doseChipState(c) {
  if (!c) return 'none';
  if (c.status === 'active' && c.pendingTaken) return 'pending';
  if (c.status === 'ended') return OUTCOME_CHIP[c.outcome] || 'none';
  return 'none';
}

export function renderDoseChip(c, { animate = false } = {}) {
  const state = doseChipState(c);
  if (state === 'none') return '';
  const slotMatch = c && c.transcript && c.transcript[0] && /for the (\w+) dose/.exec(c.transcript[0].text || '');
  const slotKey = (c && c.slot) || (slotMatch && slotMatch[1]) || '';
  const slotText = SLOT_LABEL[slotKey] || 'Dose';
  const timeText = state === 'pending'
    ? hm(c.pendingTaken && c.pendingTaken.at)
    : hm((state === 'taken' && c.pendingTaken && c.pendingTaken.at) || c.endedAt || c.startedAt);
  const slotTime = timeText ? `${slotText}, <time class="ct-dose-chip__time tabular">${esc(timeText)}</time>` : esc(slotText);

  const map = {
    pending: ['pending', 'pending', c.stage === 'keypad' ? 'Waiting for key 1' : 'Waiting for your yes'],
    taken: ['taken', 'check', 'Dose confirmed'],
    later: ['later', 'clock', OUTCOME.postponed],
    urgent: ['urgent', 'alert', OUTCOME.urgent],
    stopped: ['stopped', 'stop', OUTCOME.stopped],
    missed: ['missed', 'missed', OUTCOME.missed],
    optOut: ['stopped', 'stop', OUTCOME.optOut],
  };
  const [kind, ic, label] = map[state] || map.pending;
  const checkSvg = state === 'taken'
    ? '<svg class="ct-icon ct-dose-chip__check" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path class="ct-dose-chip__stroke" pathLength="1" d="M8 12.5l2.5 2.5L16 9.5"/></svg>'
    : icon(ic);
  return `<div class="ct-dose-chip ct-status ct-status--${kind}${animate ? ' is-entering' : ''}" data-state="${esc(state)}" aria-hidden="true">
    ${checkSvg}
    <span class="ct-dose-chip__body"><span class="ct-dose-chip__slot">${slotTime}</span><span class="ct-dose-chip__sep" aria-hidden="true">&middot;</span><strong class="ct-dose-chip__label">${esc(label)}</strong></span>
  </div>`;
}

// The phone's status bar: signal, wifi and battery, drawn in SVG (colour from the text colour).
const STATUS_ICONS = `<span class="ct-sb" aria-hidden="true">
  <svg class="ct-sb__icon" viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="0.8"/><rect x="5" y="5.5" width="3" height="6.5" rx="0.8"/><rect x="10" y="3" width="3" height="9" rx="0.8"/><rect x="15" y="0" width="3" height="12" rx="0.8"/></svg>
  <svg class="ct-sb__icon" viewBox="0 0 16 12"><path d="M8 11.6 5.5 9.1a3.5 3.5 0 0 1 5 0z"/><path d="M3.1 6.7a6.9 6.9 0 0 1 9.8 0l-1.5 1.5a4.8 4.8 0 0 0-6.8 0z"/><path d="M.7 4.3a10.3 10.3 0 0 1 14.6 0l-1.5 1.5a8.2 8.2 0 0 0-11.6 0z"/></svg>
  <svg class="ct-sb__battery" viewBox="0 0 27 12"><rect class="ct-sb__shell" x="0.5" y="0.5" width="22" height="11" rx="3"/><rect x="2.5" y="2.5" width="15" height="7" rx="1.5"/><path d="M24.5 4v4a2 2 0 0 0 0-4z"/></svg>
</span>`;
const LOCK_ICON = '<svg class="ct-lock__lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path class="ct-lock__shackle" d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>';
const TORCH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8v3l-2 4v10a2 2 0 0 1-4 0V10L8 6z"/><path d="M12 13v2"/></svg>';
const CAMERA_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';

export function mount(root, params) {
  el = root;
  onPage = true;
  wantPid = (params && params.get('patient')) || null;
  packSent = null;
  token += 1;
  // The phone shows at once, on its lock screen, in the shape it had last time. Only on a first
  // visit, when the shape is not known yet, does it wait for the patient (a keypad phone must not
  // flash as a smartphone).
  const remembered = store('ct.phone.kind');
  bootKind = remembered === 'keypad' || remembered === 'touch' ? remembered : null;
  call = null; phase = 'idle'; missedNote = null; summaryUntil = 0;
  const screen = `
            <div class="ct-phone__status"><span id="ph-time" class="tabular"></span>${STATUS_ICONS}</div>
            <div class="ct-lock" id="ph-lock">
              ${LOCK_ICON}
              <p class="ct-lock__time tabular" id="ph-lock-time"></p>
              <p class="ct-lock__date" id="ph-lock-date"></p>
              <div class="ct-lock__notes" id="ph-notes"></div>
              <div class="ct-lock__dock" aria-hidden="true"><span class="ct-lock__quick">${TORCH_ICON}</span><span class="ct-lock__quick">${CAMERA_ICON}</span></div>
            </div>
            <div class="ct-phone__caller" id="ph-caller">
              <div class="ct-phone__avatar">${icon('mark')}</div>
              <div class="ct-phone__caller-text">
                <div class="ct-phone__caller-name">Care Taker</div>
                <div class="ct-phone__caller-org">Hospital after-care</div>
                <div class="ct-phone__caller-sub tabular" id="ph-sub"></div>
              </div>
            </div>
            <div class="ct-phone__now" id="ph-now"></div>
            <div class="ct-phone__live" id="ph-live"></div>
            <div class="ct-phone__summary" id="ph-summary"></div>
            <div class="ct-phone__state" id="ph-state" role="status"></div>
            <div class="ct-phone__controls" role="group" aria-label="Call controls">
              <button type="button" class="ct-phone__ctl" id="ph-mute" aria-pressed="false"><span class="ct-phone__ctl-round">${icon('mic')}</span><span>Mute</span></button>
              <button type="button" class="ct-phone__ctl" id="ph-padbtn" aria-pressed="false"><span class="ct-phone__ctl-round">${icon('keypad')}</span><span>Keypad</span></button>
              <button type="button" class="ct-phone__ctl" id="ph-speaker" aria-pressed="false"><span class="ct-phone__ctl-round">${icon('waveform')}</span><span>Speaker</span></button>
              <button type="button" class="ct-phone__ctl ct-phone__ctl--end" id="ph-end"><span class="ct-phone__ctl-round">${icon('phone-down')}</span><span>End</span></button>
            </div>
            <span class="ct-phone__homebar" aria-hidden="true"></span>`;
  el.innerHTML = `
  <div class="ct-phone-page">
    <div class="ct-phone-page__device" id="ph-device" aria-label="Patient's phone" aria-busy="${bootKind ? 'false' : 'true'}">${handset({ kind: bootKind || 'touch', id: 'ph', live: true, screen })}</div>
    <div class="ct-phone-page__side ct-stack">
        <div class="ct-stack"><div class="ct-row"><h1>Patient phone</h1><span id="ph-voice"></span></div><p class="muted">What the patient hears and says. Next slot rings the next dose now. Every key works, as on a real phone.</p><div id="ph-voicenote"></div><div id="ph-langnote"></div></div>
        <section class="ct-card">
          <div class="ct-card__head"><h2>Simulation</h2><p>One press moves the clock to the patient's next dose</p></div>
          <div class="ct-stack">
            <div class="ct-form-grid">
              <label class="ct-field"><span class="ct-field__label">Patient</span>
                <select class="ct-select" id="ph-patient"></select></label>
              <label class="ct-field"><span class="ct-field__label">Call language</span>
                <select class="ct-select" id="ph-lang"></select></label>
            </div>
            <div class="ct-field">
              <span class="ct-field__label" id="ph-kind-label">Patient's phone</span>
              <div class="ct-segmented ct-segmented--fill" role="radiogroup" aria-labelledby="ph-kind-label" id="ph-kind">
                <button type="button" class="ct-segmented__item" role="radio" data-kind="touch">${icon('phone')}Smartphone</button>
                <button type="button" class="ct-segmented__item" role="radio" data-kind="keypad">${icon('keypad')}Keypad phone</button>
              </div>
            </div>
            <div id="ph-info" class="muted small"></div>
            <div class="ct-row">
              <button class="ct-btn ct-btn--primary" id="ph-next" type="button">${icon('forward')}Next slot</button>
              <button class="ct-btn ct-btn--secondary" id="ph-real" type="button">${icon('phone')}Call real phone</button>
            </div>
            <p class="ct-field__error" id="ph-real-err"></p>
            <p class="muted small" id="ph-real-facts" role="status" hidden></p>
            <button class="ct-btn ct-btn--ghost" id="ph-reset" type="button">${icon('refresh')}Hold to reset for next language</button>
            <p class="muted small">Reset puts back the sample patients and removes everything added since. Hold the button, or press it twice.</p>
          </div>
        </section>
        <section class="ct-card" id="ph-photo" hidden></section>
        <section class="ct-card ct-captions-card">
          <div class="ct-card__head"><h2>Live captions with English translation</h2><p>Every language: native speaker review pending</p></div>
          <ol class="ct-captions" id="ph-captions" aria-live="polite" aria-label="Call captions" tabindex="0"></ol>
        </section>
        <section class="ct-card ct-understood">
          <div class="ct-card__head"><h2>What Care Taker understood</h2><p>Logged only after a yes</p></div>
          <div class="ct-phone__heard" id="ph-heard"></div>
          <p class="muted small" id="ph-heard-empty">Nothing heard yet. Ring the patient, then reply by voice, text or keys.</p>
          <div class="ct-phone__chip" id="ph-chip" aria-hidden="true"></div>
        </section>
        <section class="ct-card">
          <div class="ct-card__head"><h2>Reply without a microphone</h2><p>Type, or tap what the patient says</p></div>
          <form class="ct-stack" id="ph-type">
            <div id="ph-micnote"></div>
            <label class="ct-field"><span class="ct-field__label">Patient says</span>
              <input class="ct-input" id="ph-text" autocomplete="off" placeholder="For example: le li"></label>
            <button class="ct-btn ct-btn--secondary" type="submit" id="ph-send">Send reply</button>
            <div class="ct-choices" id="ph-samples"></div>
          </form>
        </section>
    </div>
  </div>`;

  // Until the patient is loaded the handset waits out of sight on the lock screen, never on every screen at once.
  el.querySelector('.ct-hs').dataset.screen = 'idle';
  // The clock moves from the top of the page to right above the phone.
  const clock = document.querySelector('#view > .ct-simclock');
  if (clock) el.querySelector('#ph-device').prepend(clock);
  el.querySelector('#ph-patient').addEventListener('change', (e) => selectPatient(e.target.value));
  // Scrolling the captions by hand (wheel, touch or keys) stops them following; back at the end, they follow again.
  const caps = el.querySelector('#ph-captions');
  const userScrolled = () => setTimeout(() => { capsFollow = caps.scrollHeight - caps.scrollTop - caps.clientHeight < 48; }, 120);
  ['wheel', 'touchmove', 'keydown'].forEach((ev) => caps.addEventListener(ev, userScrolled, { passive: true }));
  // The toggle changes the patient's own phone type (the same choice as at the hospital desk).
  el.querySelector('#ph-kind').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-kind]');
    const p = patients.find((x) => x.id === pid);
    if (!b || !p) return;
    const phoneType = b.dataset.kind === 'keypad' ? 'keypad' : 'smart';
    if (kindOf(p) === b.dataset.kind) return;
    // Shown at once; a refresh that lands before the save does not flip it back.
    kindWant = { pid: p.id, phoneType };
    writeGen += 1;
    morph(renderPhone);
    try {
      await api(`/api/patients/${encodeURIComponent(p.id)}`, { method: 'PATCH', body: { phoneType } });
      // The list may have been replaced while saving: update the patient as it is now.
      for (const x of [p, patients.find((y) => y.id === p.id)]) if (x) x.phoneType = phoneType;
    } catch (err) { toast(err.message, 'error'); }
    writeGen += 1;
    kindWant = null;
    renderPhone();
  });
  el.querySelector('#ph-lang').addEventListener('change', (e) => changeLanguage(e.target.value));
  el.querySelector('#ph-next').addEventListener('click', (e) => nextSlot(e.currentTarget));
  el.querySelector('#ph-real').addEventListener('click', (e) => realCall(e.currentTarget));
  holdToConfirm(el.querySelector('#ph-reset'), resetForLanguage);
  el.querySelector('#ph-photo').addEventListener('change', (e) => { if (e.target.matches('input[type="file"]')) sendPack(e.target); });
  el.querySelector('#ph-answer').addEventListener('click', answer);
  // The red key declines a ringing call and ends one in progress, as on a real phone.
  el.querySelector('#ph-decline').addEventListener('click', () => (call && call.status === 'active' ? endCall() : decline('Declined')));
  el.querySelector('#ph-end').addEventListener('click', endCall);
  el.querySelector('#ph-padbtn').addEventListener('click', () => { padOpen = !padOpen; renderPhone(); });
  el.querySelector('#ph-mute').addEventListener('click', toggleMute);
  el.querySelector('#ph-speaker').addEventListener('click', () => { speaker = !speaker; renderPhone(); });
  el.querySelector('#ph-device').addEventListener('click', (e) => {
    const b = e.target.closest('[data-key]');
    if (b && !b.disabled) pressKey(b.dataset.key);
  });
  document.addEventListener('keydown', onKeyboard);
  el.querySelector('#ph-type').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = el.querySelector('#ph-text');
    // The text stays in the box unless it was sent, so a typed reply is never lost.
    if (input.value.trim() && typed(input.value.trim())) input.value = '';
  });
  // While the patient types (or reaches for a reply chip), the microphone and its silence clock
  // stop, so nothing heard can overwrite the typed reply.
  const text = el.querySelector('#ph-text');
  text.addEventListener('focus', holdMic);
  text.addEventListener('input', holdMic);
  text.addEventListener('blur', () => { if (!text.value.trim()) setTimeout(() => { if (el && document.activeElement !== text && !text.value.trim()) releaseMic(); }, 150); });
  el.querySelector('#ph-samples').addEventListener('pointerdown', (e) => { if (e.target.closest('[data-sample]')) holdMic(); });
  el.querySelector('#ph-samples').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-sample]');
    if (chip) { holdMic(); typed(chip.dataset.sample); }
  });
  // The "Call ended" card closes when tapped.
  el.querySelector('#ph-summary').addEventListener('click', (e) => {
    if (!e.target.closest('#ph-endcard')) return;
    summaryUntil = 0;
    clearTimeout(summaryTimer);
    renderPhone();
  });
  // The lock screen, its clock and date, before any data arrives.
  renderPhone();
  init(token);
}

// The computer keyboard works as the phone's keypad: 0 to 9, * and #.
function onKeyboard(e) {
  if (!el || e.altKey || e.ctrlKey || e.metaKey) return;
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) || e.target.isContentEditable) return;
  if (!/^[0-9*#]$/.test(e.key)) return;
  const b = el.querySelector(`.ct-hs__key[data-key="${CSS.escape(e.key)}"]`);
  if (!b || b.disabled) return;
  e.preventDefault();
  flashKey(b);
  pressKey(e.key);
}

export function unmount() {
  document.removeEventListener('keydown', onKeyboard);
  onPage = false;
  token += 1;
  cleanup();
}

function cleanup() {
  clearTimeout(hintTimer);
  hintTimer = 0;
  voice.stopRing();
  voice.stopListening();
  voice.stopSpeaking();
  voice.stopMeter();
  if (vx && vx.mode === 'browser') vx.end();
  clearTimeout(ringTimer);
  clearInterval(keyTimer);
  clearInterval(tick);
  clearTimeout(summaryTimer);
  clearTimeout(followTimer);
  followTimer = 0;
  tick = null;
}

async function init(t) {
  // Config, the patients and the last patient's latest call, all at once: one round trip, not four.
  const stored = store('ct.phone.pid');
  const [c, list, latest] = await Promise.all([
    config(),
    api('/api/patients'),
    stored ? api(`/api/calls?patientId=${encodeURIComponent(stored)}&limit=1`).catch(() => undefined) : Promise.resolve(undefined),
  ]);
  cfg = c;
  const m = resolveMode(cfg.voice && cfg.voice.mode, location.search);
  pageMode = m.mode;
  voiceNote = m.notice;
  vx = createVoice('simulated');
  patients = list;
  if (t !== token) return;
  const first = patients.find((p) => p.verified) || patients[0];
  // A patient named in the address comes first: the nurse's board sends the one just verified.
  pid = patients.some((p) => p.id === wantPid) ? wantPid : patients.some((p) => p.id === stored) ? stored : first && first.id;
  renderSelect();
  await selectPatient(pid, { patients: list, latest: pid === stored ? latest : undefined });
}

// The language on screen: an open call's own (it can move during the call before the patient's
// record does), else the patient's record.
const langNow = (p) => (call && call.status !== 'ended' && call.patientId === pid && call.lang) || (p && p.lang);

function renderSelect() {
  const sel = el.querySelector('#ph-patient');
  fillSelect(sel, patients.map((p) => ({ value: p.id, disabled: !p.verified, label: `${p.name}${p.verified ? '' : ' (not verified yet)'}${p.callsStopped ? ' (calls stopped)' : ''}` })), pid);
  const langSel = el.querySelector('#ph-lang');
  if (langSel && cfg && cfg.langs && !langSel.matches(':focus')) {
    const p = patients.find((x) => x.id === pid);
    const curLang = langNow(p) || (L && L.code) || 'en';
    const lopts = cfg.langs.map((l) => `<option value="${esc(l.code)}">${esc(l.name)} (${esc(l.nativeName)})</option>`).join('');
    if (langSel.dataset.html !== lopts) { langSel.innerHTML = lopts; langSel.dataset.html = lopts; }
    if (langSel.value !== curLang) langSel.value = curLang;
  }
}

async function changeLanguage(code) {
  if (!pid || !code) return;
  token += 1;
  cleanup();
  langBusy = true;
  writeGen += 1;
  try {
    await api(`/api/patients/${encodeURIComponent(pid)}`, { method: 'PATCH', body: { lang: code } });
    patients = await api('/api/patients');
  } finally { langBusy = false; writeGen += 1; }
  const p = patients.find((x) => x.id === pid);
  L = cfg.langs.find((l) => l.code === (p && p.lang)) || cfg.langs[0];
  lastTranscriptLen = -1;
  renderSelect();
  await refresh();
  toast(`Language set to ${L.name} (${L.nativeName})`);
}

// `ready` holds data already fetched (the first load), so it is not asked for again.
async function selectPatient(id, ready) {
  if (!id) { renderPhone(); return; }
  if (phase !== 'idle' && phase !== 'ended' && pid !== id) { token += 1; cleanup(); }
  pid = id;
  store('ct.phone.pid', id);
  const p = patients.find((x) => x.id === id);
  L = cfg.langs.find((l) => l.code === (p && p.lang)) || cfg.langs[0];
  call = null; phase = 'idle'; heard = null; interim = ''; lastTranscriptLen = -1; capCount = -1; missedNote = null; summaryUntil = 0; padOpen = false;
  lastChipState = 'none'; lastChipLabel = ''; lastChipCallId = null;
  micNote = voice.canRecognize() ? '' : (cfg.keys.sarvam ? 'This browser has no speech recognition. Sarvam speech to text will be used.' : 'This browser has no speech recognition. Use Chrome, or type the reply here.');
  renderSelect();
  await refresh(ready);
}

// A real phone call runs on the phone, and this page follows it. While one is live the page asks
// for that one call about three times a second (one small request, nothing else), so a caption
// shows within a moment of being spoken. The fuller refresh carries on beside it at its own pace.
let lastTwilioPoll = 0;
const liveCall = () => !!call && call.via === 'twilio' && call.status !== 'ended';
function follow() {
  clearTimeout(followTimer);
  followTimer = 0;
  if (!onPage || !liveCall()) return;
  followTimer = setTimeout(async () => {
    followTimer = 0;
    if (!onPage || !liveCall()) return;
    if (!followBusy) {
      followBusy = true;
      const t = token;
      try {
        const got = await api(`/api/calls?patientId=${encodeURIComponent(pid)}&limit=1`);
        if (t === token && onPage) applyLatest(got[0] || null);
      } catch { /* the next one tries again */ }
      followBusy = false;
    }
    follow();
  }, FOLLOW_MS);
}

export async function refresh(ready = {}) {
  if (!el || !pid) return;
  const t = token;
  const gen = writeGen;
  const fresh = ready.patients || await api('/api/patients');
  if (t !== token || langBusy || gen !== writeGen) return;
  patients = fresh;
  renderSelect();
  let latest = (ready.latest || await api(`/api/calls?patientId=${encodeURIComponent(pid)}&limit=1`))[0] || null;
  // A real call placed without Twilio status reports: ask the server to check with Twilio (every 2 s at most).
  if (latest && latest.via === 'twilio' && latest.status !== 'ended' && latest.phone && latest.phone.poll && Date.now() - lastTwilioPoll >= 2000) {
    lastTwilioPoll = Date.now();
    try { latest = await post(`/api/twilio/calls/${encodeURIComponent(latest.id)}/poll`); } catch { /* the next refresh tries again */ }
  }
  if (t !== token) return;
  applyLatest(latest);
}

// Takes the newest call for this patient as the server has it now, and draws the page from it.
function applyLatest(latest) {
  // Two loops ask in turn: an answer that is older than what is already on screen is dropped.
  if (call && latest && latest.id === call.id && call.via === 'twilio' && (latest.transcript || []).length < (call.transcript || []).length) return;
  const p = patients.find((x) => x.id === pid);
  const quiet = phase === 'idle' || phase === 'ended';
  // A real phone call runs on the phone: this page only follows it, whatever phase it shows.
  const following = !!call && call.via === 'twilio' && !!latest && latest.id === call.id;
  if (quiet || following) {
    // A real call that just ended shows the ended card; one in progress runs the timer.
    if (following && call.status !== 'ended' && latest.status === 'ended') { latest.endedLocal = Date.now(); showSummary(); }
    if (following && latest.status === 'active') startTick();
    if (latest && call && latest.id === call.id && call.endedLocal && !latest.endedLocal) latest.endedLocal = call.endedLocal;
    call = latest;
    // A call started elsewhere (for example the API) rings here too.
    if (call && call.status === 'ringing') { if (Date.now() >= reringAt) onRinging(); }
    else if (call && call.status === 'active') phase = call.via === 'twilio' ? 'phone' : 'typing';
    else if (call && call.status === 'ended') phase = 'ended';
  }
  // The call's own language can move during the call, before the patient's record does.
  const want = langNow(p);
  if (p && cfg && want && (!L || L.code !== want)) {
    L = cfg.langs.find((l) => l.code === want) || cfg.langs[0];
    lastTranscriptLen = -1;
    renderSelect();
  }
  renderPhone();
  if (liveCall() && !followTimer && !followBusy) follow();
}

// ---- rendering --------------------------------------------------------------

// A keypad phone or a smartphone, as chosen for the patient at the hospital desk.
let kindWant = null;
const kindOf = (p) => {
  if (!p) return bootKind || 'touch';
  const type = p && kindWant && kindWant.pid === p.id ? kindWant.phoneType : p && p.phoneType;
  return type === 'keypad' ? 'keypad' : 'touch';
};

function renderPhone() {
  if (!el) return;
  // Keys and call buttons speak the patient's language too.
  if (L && L.ui) el.querySelectorAll('[data-ui]').forEach((n) => { if (L.ui[n.dataset.ui]) n.textContent = L.ui[n.dataset.ui]; });
  const p = patients.find((x) => x.id === pid);
  // The handset matches the patient's own phone: a keypad phone or a smartphone.
  const hs = el.querySelector('.ct-hs');
  // The patient's phone type from the hospital desk; the toggle beside the phone changes it.
  const kind = kindOf(p);
  if (p) {
    el.querySelector('#ph-device').setAttribute('aria-busy', 'false');
    if (bootKind !== kind) { bootKind = kind; store('ct.phone.kind', kind); }
  }
  el.querySelectorAll('#ph-kind [data-kind]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.kind === kind)));
  if (hs.dataset.kind !== kind) {
    hs.classList.replace(`ct-hs--${hs.dataset.kind}`, `ct-hs--${kind}`);
    hs.dataset.kind = kind;
  }
  // One screen at a time, as on a real phone: lock screen, incoming call, in call, call ended.
  const screenName = screenOf();
  hs.dataset.screen = screenName;
  hs.classList.toggle('is-ringing', screenName === 'incoming');
  // Voice by default: the on-screen keypad shows only when tapped (the Keypad button lights up
  // when Care Taker asks for a key; the computer keyboard and a keypad phone's keys always work).
  hs.classList.toggle('is-padopen', screenName === 'call' && padOpen);
  el.querySelector('#ph-padbtn').classList.toggle('is-asking', phase === 'waitingKey' && !padOpen);
  hs.classList.toggle('is-keys', phase === 'waitingKey');
  if (L && L.ui) {
    el.querySelectorAll('.ct-hs__key[data-key]').forEach((b) => {
      const m = MEANING[b.dataset.key];
      b.setAttribute('aria-label', m && L.ui[m] ? `${b.dataset.key}, ${L.ui[m]}` : b.dataset.key);
    });
  }
  el.querySelector('#ph-time').textContent = clockTime();
  const [lockClock, ampm = ''] = clockTime().split(' ');
  el.querySelector('#ph-lock-time').innerHTML = `${esc(lockClock)}<span class="ct-lock__ampm">${esc(ampm)}</span>`;
  el.querySelector('#ph-lock-date').textContent = clockDay();
  paint(el.querySelector('#ph-notes'), lockNotes());

  const sub = el.querySelector('#ph-sub');
  if (screenName === 'incoming') sub.textContent = cfg.maxRings > 1 ? `Ring ${call.rings} of ${cfg.maxRings}` : 'Incoming call';
  else if (screenName === 'call') sub.textContent = elapsed();
  else sub.textContent = '';
  paint(el.querySelector('#ph-now'), screenName === 'call' ? nowCaption() : '');
  paint(el.querySelector('#ph-summary'), screenName === 'ended' ? summaryCard() : '');
  [['#ph-mute', muted, 'Unmute', 'Mute'], ['#ph-padbtn', padOpen, 'Keypad', 'Keypad'], ['#ph-speaker', speaker, 'Speaker on', 'Speaker']].forEach(([sel, on, onLabel, offLabel]) => {
    const b = el.querySelector(sel);
    b.setAttribute('aria-pressed', String(!!on));
    b.lastElementChild.textContent = on ? onLabel : offLabel;
  });
  renderCaptions();
  el.querySelector('#ph-live').textContent = phase === 'listening' && interim ? interim : (screenName === 'call' ? heardNote : '');
  const weak = L && L.leadWithKeypad ? `Phone speech recognition is weak for ${L.name}, so calls in ${L.name} offer the keypad with the first question.` : '';
  paint(el.querySelector('#ph-langnote'), weak ? `<div class="ct-notice ct-notice--warn" role="status">${icon('keypad')}<p>${esc(weak)}</p></div>` : '');
  const onPhone = !!call && call.via === 'twilio' && call.status !== 'ended';
  // Shown as soon as the page knows live voice is on, before any call, and hidden once it falls back.
  const live = (pageMode === 'browser' && !liveFailed) || onPhone;
  paint(el.querySelector('#ph-voice'), live ? `<span class="ct-status ct-status--taken">${icon(onPhone ? 'phone' : 'mic')}${onPhone ? 'Live phone call' : 'Live voice'}</span>` : '');
  paint(el.querySelector('#ph-voicenote'), voiceNote ? `<div class="ct-notice ct-notice--warn" role="status">${icon('alert')}<p>${esc(voiceNote)}</p></div>` : '');
  el.querySelector('#ph-heard-empty').hidden = !!heard || doseChipState(call) !== 'none';
  el.querySelector('#ph-heard').innerHTML = heard
    ? `<strong>Heard:</strong> <span>${esc(heard.text || '(silence)')}</span> <span aria-hidden="true">&rarr;</span> ${intentStatus(heard.intent, heard.label)}${heard.minutes ? `<span class="tabular">${heard.minutes} min</span>` : ''}`
    : '';

  // Dose confirmation chip (P1): animate only when doseChipState changes from the previous render
  const chipBox = el.querySelector('#ph-chip');
  const nextChipState = doseChipState(call);
  const nextChipLabel = nextChipState === 'pending' ? (call && call.stage === 'keypad' ? 'keypad' : 'confirm') : nextChipState;
  const callId = call ? call.id : null;
  if (nextChipState !== lastChipState || nextChipLabel !== lastChipLabel || callId !== lastChipCallId) {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const stateChanged = nextChipState !== lastChipState || callId !== lastChipCallId;
    chipBox.innerHTML = renderDoseChip(call, { animate: !reduce && stateChanged });
    // A dose logged on this call: a few dots leave the tick, once.
    if (stateChanged && nextChipState === 'taken' && lastChipCallId === callId) burst(chipBox.querySelector('.ct-dose-chip'));
    lastChipState = nextChipState;
    lastChipLabel = nextChipLabel;
    lastChipCallId = callId;
  }

  const realCallOn = !!call && call.via === 'twilio' && call.status !== 'ended';
  paint(el.querySelector('#ph-real-facts'), realFacts(call));
  el.querySelector('#ph-real-facts').hidden = !realFacts(call);
  drawPhoto();
  // State line
  const state = el.querySelector('#ph-state');
  const endedLabel = nextChipState === 'taken' ? `${icon('check')}Dose confirmed and logged` : `${icon('check')}Call ended`;
  const states = {
    idle: `${icon('clock')}Press Next slot to ring`,
    ringing: realCallOn ? `${icon('phone')}Ringing the real phone. Answer it there.` : `${icon('phone')}Ringing`,
    phone: `${icon('phone')}On the real phone. The call shows here as it goes.`,
    speaking: `${icon('mark')}Care Taker is speaking`,
    listening: `<span class="ct-mic" id="ph-mic" data-level="0"><span></span><span></span><span></span><span></span><span></span></span>Listening, speak now`,
    typing: muted ? `${icon('mic')}Muted. Type a reply or press a key` : micHeld && expectSpeech ? `${icon('keypad')}Microphone paused while you type` : `${icon('keypad')}Type a reply or press a key`,
    waitingKey: `${icon('keypad')}Press a key: <span class="tabular" id="ph-count">${Math.max(0, Math.ceil((keyDeadline - Date.now()) / 1000))}</span>s`,
    processing: `${icon('pending')}Understanding the reply`,
    ended: endedLabel,
  };
  const stateKey = phase === 'ended' ? `ended:${nextChipState}` : `${phase}${realCallOn ? ':real' : ''}${phase === 'typing' ? `:${muted}:${micHeld}` : ''}`;
  if (state.dataset.phase !== stateKey && !hintTimer) { state.innerHTML = states[phase]; state.dataset.phase = stateKey; }

  // Controls
  // During a real phone call the patient answers, speaks and presses keys on the phone itself.
  const ringing = phase === 'ringing' && !realCallOn;
  const inCall = !!call && call.status === 'active';
  el.querySelector('#ph-answer').disabled = !ringing;
  // A real call can be declined here: the server ends it through Twilio.
  el.querySelector('#ph-decline').disabled = !(phase === 'ringing' || (inCall && phase !== 'processing'));
  el.querySelector('#ph-end').disabled = !inCall;
  ['#ph-mute', '#ph-padbtn', '#ph-speaker'].forEach((sel) => { el.querySelector(sel).disabled = !inCall || realCallOn; });
  const canKey = ['listening', 'typing', 'waitingKey'].includes(phase) && !realCallOn;
  el.querySelectorAll('.ct-hs__key[data-key]').forEach((b) => { b.disabled = !canKey; });
  const canType = inCall && ['listening', 'typing', 'speaking'].includes(phase) && !realCallOn;
  el.querySelector('#ph-text').disabled = !canType;
  el.querySelector('#ph-send').disabled = !canType;
  el.querySelector('#ph-next').disabled = !p || !p.verified || p.callsStopped || !(phase === 'idle' || phase === 'ended');
  el.querySelector('#ph-reset').disabled = !!call && call.status !== 'ended';
  // The poll re-renders every two seconds: rebuild a part only when it changed, so chips keep
  // their hover and focus and nothing flickers.
  const samples = el.querySelector('#ph-samples');
  const sampleKey = `${L ? L.code : ''}|${(L ? L.samples : []).join('|')}`;
  if (samples.dataset.key !== sampleKey) {
    samples.innerHTML = (L ? L.samples : []).map((x) => `<button type="button" class="ct-chip" data-sample="${esc(x)}">${esc(x)}</button>`).join('');
    samples.dataset.key = sampleKey;
  }
  samples.querySelectorAll('.ct-chip').forEach((b) => { b.disabled = !canType; });
  paint(el.querySelector('#ph-micnote'), micNote ? `<div class="ct-notice ct-notice--warn">${icon('mic')}<p>${esc(micNote)}</p></div>` : '');
  if (p) {
    const rx = p.prescriptions[0];
    // Sent here by the nurse's board for a patient just verified: say so, and what to press.
    const arrived = wantPid === p.id && p.verified && !call ? `<strong>${esc(p.name)} is verified.</strong> Ring them now: Next slot rings this phone, Call real phone rings the demo mobile. ` : '';
    paint(el.querySelector('#ph-info'), rx ? `${arrived}${esc(`${rx.medicine} ${rx.dose || ''}`.trim())}, day ${rx.day} of ${rx.days}. ${p.nextDue ? `Next dose ${esc(hm(p.nextDue))}.` : 'No doses left.'}${p.callsStopped ? ' The patient asked to stop calls.' : ''}` : 'No prescription yet.');
  }
}


// ---- the phone's screens --------------------------------------------------------

function screenOf() {
  if (!call) return 'idle';
  if (call.status === 'ringing') return phase === 'ringing' ? 'incoming' : (phase === 'processing' && answeredAt ? 'call' : 'idle');
  if (call.status === 'active') return 'call';
  // The goodbye is still being said: the call screen stays until the line ends.
  if (call.status === 'ended' && answeredAt && (phase === 'speaking' || phase === 'processing')) return 'call';
  if (call.status === 'ended' && Date.now() < summaryUntil) return 'ended';
  return 'idle';
}

const mmss = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
function callStart() {
  if (call && call.via === 'twilio' && call.phone && call.phone.script) return Date.parse(call.phone.script.at);
  return answeredAt;
}
function elapsed() { const t0 = callStart(); return t0 ? mmss(Date.now() - t0) : '00:00'; }

function startTick() {
  if (tick) return;
  tick = setInterval(() => {
    const sub = el && el.querySelector('#ph-sub');
    if (sub && screenOf() === 'call') sub.textContent = elapsed();
  }, 1000);
}
function stopTick() { clearInterval(tick); tick = null; }

// The ended card shows for a few seconds, then the lock screen.
function showSummary() {
  stopTick();
  padOpen = false;
  summaryUntil = Date.now() + SUMMARY_MS;
  clearTimeout(summaryTimer);
  summaryTimer = setTimeout(() => renderPhone(), SUMMARY_MS + 50);
  // The card names the next dose: fetch the schedule as it is after this call.
  const t = token;
  const gen = writeGen;
  api('/api/patients').then((list) => { if (t === token && !langBusy && gen === writeGen) { patients = list; renderPhone(); } }).catch(() => {});
}

// As the call says it: "Tonight, 8:30 pm", "Tomorrow morning, 9:00 am" or "Mon, 9:00 am".
const dayKey = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const TODAY_PART = { morning: 'This morning', afternoon: 'This afternoon', evening: 'This evening', night: 'Tonight' };
export function whenLabel(iso, nowIso) {
  if (!iso) return '';
  const days = Math.round((Date.parse(`${dayKey(iso)}T00:00:00Z`) - Date.parse(`${dayKey(nowIso || iso)}T00:00:00Z`)) / 86400000);
  const part = partOfDay(iso);
  const day = days === 0 ? TODAY_PART[part] : days === 1 ? `Tomorrow ${part}` : new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'Asia/Kolkata' });
  return `${day}, ${hm(iso)}`;
}

// The lock screen shows the time and the date, and nothing else while all is well. After a call
// that needs a nurse, or a missed call, one plain line under the date says so until the next call,
// on a smartphone and a keypad phone alike.
const URGENT_NOTE = 'A nurse will call you soon. If it feels serious, call 108 or go to the hospital.';
function lockNotes() {
  const lines = [];
  if (call && call.status === 'ended' && call.outcome === 'urgent' && call.patientId === pid) lines.push(`<p class="ct-lock__line ct-lock__line--urgent">${icon('alert')}<span>${esc(URGENT_NOTE)}</span></p>`);
  if (wantsPhoto()) lines.push(`<p class="ct-lock__line">${CAMERA_ICON}<span><strong>Care Taker:</strong> please send a photo of the medicine pack, so the nurse can check it.</span></p>`);
  if (missedNote) lines.push(`<p class="ct-lock__line">${icon('missed')}<span><strong>Missed call: Care Taker.</strong> ${esc(missedNote)}</span></p>`);
  return lines.join('');
}

// In a call: the line Care Taker is saying now, with its English below.
function nowCaption() {
  const last = call && [...(call.transcript || [])].reverse().find((t) => t.who === 'bot');
  if (!last) return '';
  const code = (call && call.lang) || (L && L.code) || 'en';
  const en = code !== 'en' && last.en && last.en !== last.text ? `<span class="ct-phone__now-en">${esc(last.en)}</span>` : '';
  return `<p lang="${esc(code)}">${esc(last.text)}${en}</p>`;
}

const ENDED = {
  taken: ['taken', 'check', 'Taken (self reported)'], postponed: ['later', 'clock', 'Rescheduled'], urgent: ['urgent', 'alert', 'A nurse will call you soon'],
  checkMedicine: ['later', 'question', 'Send a photo of the pack: nurse told'],
  missed: ['missed', 'missed', 'Missed: care team told'], optOut: ['stopped', 'stop', 'Calls stopped: care team told'],
  stopped: ['stopped', 'stop', 'Stopped early: care team told'], wrongPerson: ['missed', 'user', 'Wrong person: care team told'],
};
// The "Call ended" card: the outcome and the next dose. It closes by itself, or when tapped.
function summaryCard() {
  if (!call) return '';
  const [kind, ic, label] = ENDED[call.outcome] || ['missed', 'missed', 'Call ended'];
  const t0 = callStart();
  const took = t0 && call.endedLocal ? `<span class="ct-endcard__time tabular">${mmss(call.endedLocal - t0)}</span>` : '';
  const p = patients.find((x) => x.id === pid);
  const next = p && p.nextDue && !p.callsStopped ? whenLabel(p.nextDue, clockIso()) : '';
  return `<button type="button" class="ct-endcard" id="ph-endcard">
    <span class="ct-endcard__title">Call ended</span>${took}
    <span class="ct-status ct-status--${kind}">${icon(ic)}${esc(label)}</span>
    ${next ? `<span class="ct-endcard__next">Next dose <strong class="tabular">${esc(next)}</strong></span>` : ''}
    <span class="ct-endcard__hint">Tap to close</span></button>`;
}

// Live captions with English translation: one bubble per turn, Care Taker or Patient.
function captionItems(c) {
  const code = (c && c.lang) || (L && L.code) || 'en';
  const out = [];
  let bot = null;
  for (const t of (c ? c.transcript : [])) {
    if (t.who === 'bot') {
      if (!bot) { bot = { text: [], en: [] }; out.push(bot); }
      bot.text.push(t.text);
      bot.en.push(t.en || '');
      continue;
    }
    bot = null;
    if (t.who === 'patient') out.push({ patient: t });
    else out.push({ note: t.text });
  }
  return out.map((x) => {
    if (x.note) return `<li class="ct-caption ct-caption--note">${esc(x.note)}</li>`;
    if (x.patient) {
      const t = x.patient;
      const conf = typeof t.confidence === 'number' ? ` (${t.confidence.toFixed(2)})` : '';
      const said = t.via === 'silence' ? '(silence)' : (t.text || '(silence)');
      // The English gist and the model's name show when a language model read the reply.
      const gist = t.english ? `<p class="ct-caption__en">In English: ${esc(t.english)}</p>` : '';
      const by = t.by ? `, read by ${esc(t.by === 'chatgpt' ? 'ChatGPT' : t.by === 'gemini' ? 'Gemini' : t.by === 'claude' ? 'Claude' : t.by)}` : '';
      return `<li class="ct-caption ct-caption--patient"><span class="ct-caption__who">Patient</span><p>${esc(said)}</p>${gist}<p class="ct-caption__en">Understood: ${esc(t.label || 'Unclear')}${esc(conf)}${by}</p></li>`;
    }
    const en = code !== 'en' ? `<p class="ct-caption__en">${esc(x.en.join(' '))}</p>` : '';
    return `<li class="ct-caption ct-caption--bot"><span class="ct-caption__who">Care Taker</span><p lang="${esc(code)}">${esc(x.text.join(' '))}</p>${en}</li>`;
  }).join('') + partialItem(c);
}

// On a real call, the patient's words while they are still speaking: greyed, and replaced by the
// final line once Twilio has heard it all. A preview only, so screen readers wait for the final line.
function partialItem(c) {
  const text = c && c.partial && c.partial.text;
  if (!text) return '';
  return `<li class="ct-caption ct-caption--partial" aria-hidden="true"><span class="ct-caption__who">${c.partial.heard ? 'Patient said, working out the reply' : 'Patient, speaking'}</span><p>${esc(text)}</p></li>`;
}

function renderCaptions() {
  const list = el.querySelector('#ph-captions');
  const n = call ? (call.transcript || []).length : 0;
  const key = `${call ? call.id : ''}:${n}:${(call && call.partial && call.partial.text) || ''}`;
  if (list.dataset.key === key) return;
  // Follow the newest line unless the reader scrolled up themselves (a smooth scroll still under
  // way when the next line arrives must not count as scrolling up).
  if (list.dataset.key === undefined || !list.dataset.key.startsWith(`${call ? call.id : ''}:`)) capsFollow = true;
  const atEnd = capsFollow;
  list.dataset.key = key;
  list.innerHTML = n ? captionItems(call) : '<li class="ct-caption ct-caption--note">No call yet. Captions show here as the call goes.</li>';
  // Follow the newest line, unless the reader scrolled up. Reduced motion jumps instead of gliding.
  if (atEnd) {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    list.scrollTo({ top: list.scrollHeight, behavior: reduce ? 'auto' : 'smooth' });
  }
}

// End on the phone: the page's call hangs up; a real call is ended through Twilio.
async function endCall() {
  if (!call || call.status !== 'active') return;
  token += 1; // stops the voice and any listening for this call
  cleanup();
  try {
    const c = await post(`/api/calls/${call.id}/hangup`);
    call = c;
    call.endedLocal = Date.now();
    showSummary();
    setPhase('ended');
    toast('Call ended. Nothing was logged as taken.');
    window.dispatchEvent(new Event('ct:refresh'));
  } catch (err) { toast(err.message, 'error'); }
}

// ---- call actions -------------------------------------------------------------

function setPhase(next) { phase = next; renderPhone(); }

async function nextSlot(btn) {
  try {
    const c = await busy(btn, () => post('/api/slots/next', { patientId: pid }));
    call = c; heard = null; lastTranscriptLen = -1; missedNote = null; answeredAt = 0; summaryUntil = 0;
    if (c.status === 'ringing') onRinging();
    else if (c.status === 'active') setPhase('typing');
    window.dispatchEvent(new Event('ct:refresh'));
  } catch (err) { toast(err.message, 'error'); }
}

// What Twilio itself reported for the last real call: status, duration, SIP code, who answered
// and whether Twilio ever asked for our call script. Twilio's report has no phone numbers here.
const CALL_STEPS = ['Calling', 'Ringing', 'Talking', 'Ended'];
function callSteps(c) {
  const seen = new Set(((c.phone && c.phone.events) || []).map((e) => e.status));
  const failed = ['busy', 'failed', 'no-answer', 'canceled'].some((x) => seen.has(x));
  const at = c.status === 'ended' ? 3 : c.status === 'active' || (c.phone && c.phone.script) ? 2 : seen.has('ringing') ? 1 : 0;
  return `<ol class="ct-steps" aria-label="The real call, step by step">${CALL_STEPS.map((name, i) => `<li class="${i < at ? 'is-done' : i === at ? (i === 3 ? (failed ? 'is-failed' : 'is-done') : 'is-now') : ''}">${i === 3 && failed ? 'Not answered' : name}</li>`).join('')}</ol>`;
}
function realFacts(c) {
  if (!c || c.via !== 'twilio' || !c.phone) return '';
  const ev = c.phone.events || [];
  const last = ev[ev.length - 1] || {};
  const parts = [`Twilio: ${last.status || 'waiting for its report'}`];
  if (last.duration !== null && last.duration !== undefined) parts.push(`${last.duration} s`);
  if (last.sip) parts.push(`SIP ${last.sip}`);
  parts.push(`answered by ${last.answeredBy || (c.phone.script && c.phone.script.answeredBy) || 'not reported'}`);
  if (last.errorCode) parts.push(`error ${last.errorCode}`);
  parts.push(c.phone.script ? 'call script sent' : 'call script never asked for');
  const steps = ev.map((e) => e.status).filter(Boolean);
  return `${callSteps(c)}${esc(parts.join(' · '))}${steps.length ? `<br>${esc(`Steps: ${steps.join(', ')}`)}` : ''}`;
}

// ---- a photo of the pack, after a call that asked for one ---------------------------------------
// "I took it, but I am not sure it was the right one": the call asks for a photo of the box, bottle
// or strip and tells the nurse. The photo is sent from here. What is read from it joins the same
// flag on the nurse's board (routes/lens.js); the photo never decides anything by itself.
const wantsPhoto = () => !!call && call.patientId === pid && call.status === 'ended' && !!call.wantPhoto && !call.photoSent && !(packSent && packSent.callId === call.id && !packSent.error && !packSent.retry);
function drawPhoto() {
  const box = el.querySelector('#ph-photo');
  const mine = packSent && call && packSent.callId === call.id ? packSent : null;
  const show = wantsPhoto() || !!mine;
  box.hidden = !show;
  if (!show) { paint(box, ''); return; }
  const p = patients.find((x) => x.id === pid);
  const who = p ? p.name.split(' ')[0] : 'The patient';
  let result = '';
  if (mine && mine.busy) result = `<p class="ct-reading__line" role="status"><span class="ct-spinner" aria-hidden="true"></span>Reading the pack. This takes a few seconds.</p>`;
  else if (mine && mine.error) result = `<div class="ct-notice ct-notice--warn" role="alert">${icon('alert')}<p>${esc(mine.error)}</p></div>`;
  else if (mine) {
    const line = mine.match === 'wrong_kind' ? { text: 'That photo is not a medicine pack. Send one of the box, bottle or strip.', status: 'later' }
      : reportLine({ kind: 'strip', match: mine.match, printed: mine.printed, packs: (mine.packs || []).length, expiry: mine.expiryStatus === 'expired' ? 'expired' : null, medicine: mine.medicine ? `${mine.medicine.medicine} ${mine.medicine.dose}`.trim() : null, sameContents: mine.sameContents });
    const told = mine.retry || mine.match === 'wrong_kind' ? 'Take the photo again in good light, with the printed side facing the camera.'
      : mine.flag ? `The nurse has the photo and what was read from it${mine.flag.severityLabel ? ` (${mine.flag.severityLabel.toLowerCase()})` : ''}. A photo shows the pack, not what was swallowed, so the nurse decides.` : '';
    result = `<div class="ct-notice ${line.status === 'urgent' ? 'ct-notice--urgent' : line.status === 'taken' ? 'ct-notice--ok' : 'ct-notice--warn'}" role="status">${icon(line.status === 'urgent' ? 'alert' : line.status === 'taken' ? 'check' : 'question')}<p><strong>${esc(line.text)}</strong> ${esc(told)}</p></div>
      ${(mine.packs || []).filter((x) => x.readable).map(packFacts).join('')}`;
  }
  const again = !mine || mine.error || mine.retry || mine.match === 'wrong_kind';
  paint(box, `<div class="ct-card__head"><h2>Send a photo of the pack</h2><p>Asked for on the call</p></div>
    <div class="ct-stack">
      <p>${esc(who)} was not sure it was the right medicine. A photo of the box, bottle or strip goes to the nurse with what is read from it.</p>
      ${result}
      ${again && !(mine && mine.busy) ? `<label class="ct-btn ct-btn--primary">${icon('camera')}${mine ? 'Send another photo' : 'Choose or take a photo'}<input class="visually-hidden" type="file" accept="image/*,.heic,.heif"></label>
      <p class="small muted">Any photo type works, also HEIC from an iPhone. Or open <a href="#lens">Lens</a> and use Show a medicine.</p>` : ''}
    </div>`, { fade: false });
}
async function sendPack(input) {
  const callId = call && call.id;
  const t = token;
  const files = [...(input.files || [])];
  input.value = '';
  if (!files.length || !callId) return;
  packSent = { callId, busy: true };
  drawPhoto();
  try {
    const { pages, failed } = await photosFrom(files, { room: 1 });
    if (!pages.length) throw new Error(failed[0] || 'That photo could not be opened. Try another one.');
    const r = await post('/api/lens/strip', { patientId: pid, image: pages[0] });
    if (t !== token) return;
    packSent = { callId, ...r };
    toast(r.retry ? 'The photo could not be read. Try once more.' : r.flag ? 'Photo sent. The nurse has it.' : 'Photo checked.', r.retry ? 'error' : 'ok');
    window.dispatchEvent(new Event('ct:refresh'));
  } catch (err) {
    if (t !== token) return;
    packSent = { callId, error: err.message };
  }
  drawPhoto();
}

async function realCall(btn) {
  const errEl = el.querySelector('#ph-real-err');
  errEl.textContent = '';
  try {
    // The call uses the language picked on this page, the same as a ring on the screen.
    const c = await busy(btn, () => post(`/api/twilio/call/${encodeURIComponent(pid)}`));
    toast(`Calling the real phone in ${L ? L.name : 'the patient\'s language'}`);
    call = c; heard = null; lastTranscriptLen = -1; missedNote = null; answeredAt = 0; summaryUntil = 0;
    onRinging();
  } catch (err) {
    errEl.innerHTML = `${icon('alert')}${esc(err.status === 503 ? `${err.message}. Add the Twilio keys, DEMO_CALL_TO and PUBLIC_URL to place a real call.` : err.message)}`;
  }
}

// After a test call: fresh sample data (clock, doses, flags, stopped calls), the same patient,
// then the language picker, so the next call can be tried in another language.
async function resetForLanguage(btn) {
  if (call && call.status !== 'ended') return;
  try { await busy(btn, () => post('/api/reset')); } catch (err) { toast(err.message, 'error'); return; }
  token += 1;
  packSent = null;
  cleanup();
  patients = await api('/api/patients');
  const first = patients.find((p) => p.verified) || patients[0];
  await selectPatient(patients.some((p) => p.id === pid) ? pid : first && first.id);
  window.dispatchEvent(new Event('ct:refresh'));
  el.querySelector('#ph-lang').focus();
  toast('Sample data reset. Pick the next language, then call.');
}

function onRinging() {
  if (phase === 'ringing') return;
  setPhase('ringing');
  // A real call rings the real phone: no ring here and no timeout, or the page would decline
  // the call while the patient's phone is still ringing.
  if (call && call.via === 'twilio') return;
  // On a narrow screen the phone sits under the controls: bring it into view as it rings.
  const dev = el && el.querySelector('#ph-device');
  if (dev && window.matchMedia('(max-width: 899px)').matches) {
    const r = dev.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      dev.scrollIntoView({ block: r.height > window.innerHeight ? 'start' : 'center', behavior: reduce ? 'auto' : 'smooth' });
    }
  }
  voice.startRing();
  clearTimeout(ringTimer);
  ringTimer = setTimeout(() => decline('No answer'), RING_TIMEOUT_MS);
}

async function answer() {
  const t = token;
  voice.stopRing();
  clearTimeout(ringTimer);
  answeredAt = Date.now();
  padOpen = false;
  missedNote = null;
  setPhase('processing');
  startTick();
  try {
    liveFailed = false;
    vx = createVoice(pageMode, { onFallback: (err) => {
      liveFailed = true;
      voiceNote = `Live voice stopped (${err && err.message ? err.message : 'no reason given'}). The call goes on with the simulated voice.`;
      renderPhone();
    } });
    if (pageMode === 'browser') await vx.start();
    sentAt = performance.now();
    const c = await post(`/api/calls/${call.id}/answer`);
    if (t === token) await processTurn(c, t);
  } catch (err) { toast(err.message, 'error'); setPhase('idle'); }
}

async function decline(reason) {
  // The ring stops at once, before the server answers.
  voice.stopRing();
  clearTimeout(ringTimer);
  if (!call || call.status !== 'ringing') return;
  const t = token;
  phase = 'processing';
  renderPhone();
  try {
    if (call.via === 'twilio') {
      // A real call: the server ends it through Twilio's Calls API at once. The page shows the
      // missed call straight away and does not wait for the reply.
      const id = call.id;
      missedNote = 'Declined. Nothing was logged as taken.';
      setPhase('ended');
      const sent = post(`/api/calls/${id}/hangup`);
      const c = await sent;
      if (call && call.id === id) call = c;
      toast('Call declined. The real phone stopped ringing.');
      renderPhone();
      window.dispatchEvent(new Event('ct:refresh'));
      return;
    }
    const c = await post(`/api/calls/${call.id}/decline`, { reason });
    if (t !== token) return;
    call = c;
    if (c.status === 'ringing') {
      const again = [...c.transcript].reverse().map((x) => /Ringing again at (\d{1,2}:\d\d [ap]m)/.exec(x.text || '')).find(Boolean);
      const when = again ? again[1] : clockTime();
      missedNote = `We'll try again at ${when} (ring ${c.rings} of ${cfg.maxRings})`;
      toast(`${reason}. We'll try again at ${when} (ring ${c.rings} of ${cfg.maxRings})`);
      phase = 'idle';
      reringAt = Date.now() + RERING_MS;
      renderPhone();
      setTimeout(() => { if (t === token && call && call.status === 'ringing') onRinging(); }, RERING_MS);
    } else {
      missedNote = OUTCOME.missed;
      toast(OUTCOME.missed);
      setPhase('idle');
    }
    window.dispatchEvent(new Event('ct:refresh'));
  } catch (err) { toast(err.message, 'error'); setPhase('idle'); }
}

async function processTurn(c, t) {
  const wasTaken = doseChipState(call) === 'taken';
  call = c;
  lastTranscriptLen = -1;
  if (!wasTaken && doseChipState(c) === 'taken') voice.playConfirmTone();
  // The patient answered in another language: follow them for the rest of the call.
  if (c.lang && L && c.lang !== L.code) {
    const next = cfg.langs.find((l) => l.code === c.lang);
    if (next) {
      L = next;
      renderSelect();
      toast(`Language switched to ${L.name} (${L.nativeName})`);
    }
  }
  const turn = c.turn;
  expectSpeech = turn.expect === 'speech';
  // A new turn listens again, unless the patient is still in the reply box.
  micHeld = !!el && document.activeElement === el.querySelector('#ph-text');
  lastPrompt = turn.say.map((l) => `${l.text} ${l.en || ''}`).join(' ');
  setPhase('speaking');
  voice.stopListening();
  voice.stopSpeaking();
  if (vx.mode === 'browser') vx.stop();
  interim = '';
  const clipsFor = (l) => (cfg.audio && cfg.audio[l.lang || L.code]) || [];
  const onInterim = (txt) => { interim = txt; if (phase === 'speaking') phase = 'listening'; renderPhone(); };
  const onStart = () => { if (sentAt) { voiceLog.push({ seq: turn.seq, ms: Math.round(performance.now() - sentAt), mode: vx.mode }); sentAt = 0; } };
  for (let i = 0; i < turn.say.length; i++) {
    if (t !== token) return;
    if (vx.interrupted) break; // the patient talked over the line: listen to them now
    const l = turn.say[i];
    if (i > 0) await wait(navigator.webdriver ? 40 : LINE_PAUSE_MS);
    if (t !== token) return;
    const lineLang = l.lang || L.code;
    const lineLangCfg = cfg.langs.find((x) => x.code === lineLang) || L;
    if (vx.mode !== 'browser') onStart();
    await vx.play(l, { speechCode: lineLangCfg.speechCode, sarvamKey: cfg.keys.sarvam, clips: clipsFor(l), clipsFor,
      first: i === 0, lines: turn.say, expectReply: turn.expect === 'speech', onInterim, onStart });
  }
  if (t !== token) return;
  if (turn.expect === 'speech') return vx.mode === 'browser' ? liveListen(t) : doListen(t);
  if (vx.mode === 'browser') vx.end();
  if (turn.expect === 'key') return waitForKey(t);
  call.endedLocal = Date.now();
  showSummary();
  setPhase('ended');
  if (c.outcome === 'postponed') {
    const slots = await api(`/api/slots?patientId=${encodeURIComponent(pid)}`);
    const s = slots.find((x) => x.id === c.slotId);
    toast(`Call rescheduled to ${s ? hm(s.due) : 'later'}`);
  } else if (c.outcome !== 'taken') {
    toast(OUTCOME[c.outcome] || 'Call ended', c.outcome === 'urgent' ? 'error' : 'ok');
  }
  window.dispatchEvent(new Event('ct:refresh'));
}

// The microphone: off while Care Taker speaks, on a moment after, off while muted or typing.
const micBlocked = () => muted || micHeld;
function onIgnored(why, heard) {
  heardLog.push({ why, text: heard.text, confidence: heard.confidence, at: Date.now() });
  interim = '';
  heardNote = why === 'echo' ? 'Ignored: that was Care Taker\'s own voice. Still listening.' : 'Not sure what was said. Still listening.';
  clearTimeout(heardNoteTimer);
  heardNoteTimer = setTimeout(() => { heardNote = ''; renderPhone(); }, 2500);
  renderPhone();
}
function listenNow(t) { return vx && vx.mode === 'browser' ? liveListen(t) : doListen(t); }
function stopMic() {
  if (vx && vx.mode === 'browser') vx.stop();
  voice.stopListening();
  voice.stopMeter();
  interim = '';
}
function holdMic() {
  micHeld = true;
  if (phase === 'listening') { stopMic(); setPhase('typing'); }
}
function releaseMic() {
  if (!micHeld) return;
  micHeld = false;
  if (phase === 'typing' && expectSpeech && call && call.status === 'active' && !micBlocked()) listenNow(token);
}
function toggleMute() {
  muted = !muted;
  if (muted && phase === 'listening') { stopMic(); setPhase('typing'); return; }
  if (!muted && phase === 'typing' && expectSpeech && call && call.status === 'active' && !micBlocked()) { listenNow(token); return; }
  renderPhone();
}

async function doListen(t) {
  interim = '';
  if (micBlocked()) return setPhase('typing');
  await wait(navigator.webdriver ? 30 : LISTEN_DELAY_MS);
  if (t !== token || micBlocked() || !['speaking', 'typing', 'listening'].includes(phase)) { if (t === token && phase === 'speaking') setPhase('typing'); return; }
  if (!voice.canRecognize()) {
    if (!cfg.keys.sarvam) return setPhase('typing');
    setPhase('listening');
    try {
      const r = await voice.recordAndTranscribe(L.code);
      if (t === token && phase === 'listening') return sendReply({ text: r.text, confidence: r.confidence }, t);
    } catch (err) { micNote = err.message; if (t === token) setPhase('typing'); }
    return;
  }
  setPhase('listening');
  voice.startMeter((lvl) => { const m = el && el.querySelector('#ph-mic'); if (m) m.dataset.level = String(lvl); });
  const r = await voice.listen({ speechCode: L.speechCode, prompt: lastPrompt, onIgnored, onInterim: (txt) => { interim = txt; renderPhone(); } });
  voice.stopMeter();
  if (t !== token || r.aborted || phase !== 'listening') return;
  if (r.error) {
    micNote = r.error === 'not-allowed' || r.error === 'service-not-allowed'
      ? 'Microphone is blocked. Allow the microphone in Chrome, or type the reply here.'
      : `Speech recognition stopped (${r.error}). Type the reply here or press a key.`;
    return setPhase('typing');
  }
  micNote = '';
  return sendReply(r.silence ? { silence: true } : { text: r.text, confidence: r.confidence }, t);
}

// Live voice: the turn's listening began while Care Taker spoke, so an early answer is kept.
async function liveListen(t) {
  if (micBlocked()) return setPhase('typing');
  setPhase('listening');
  voice.startMeter((lvl) => { const m = el && el.querySelector('#ph-mic'); if (m) m.dataset.level = String(lvl); });
  const r = await vx.listen({ speechCode: L.speechCode, silenceMs: SILENCE_MS, prompt: lastPrompt, onIgnored,
    cancelled: () => t !== token || micBlocked(), onInterim: (txt) => { interim = txt; renderPhone(); } });
  voice.stopMeter();
  if (t !== token || r.aborted || phase !== 'listening') return;
  if (r.error) {
    micNote = r.error === 'not-allowed' || r.error === 'service-not-allowed'
      ? 'Microphone is blocked. Allow the microphone in Chrome, or type the reply here.'
      : `Speech recognition stopped (${r.error}). Type the reply here or press a key.`;
    return setPhase('typing');
  }
  micNote = '';
  return sendReply(r.silence ? { silence: true } : { text: r.text, confidence: r.confidence }, t);
}

async function sendReply(body, t = token) {
  setPhase('processing');
  if (vx && vx.mode === 'browser') body = { ...body, live: true };
  sentAt = performance.now();
  try {
    const c = await post(`/api/calls/${call.id}/reply`, body);
    if (t !== token) return;
    const said = [...c.transcript].reverse().find((x) => x.who === 'patient');
    heard = said || null;
    await processTurn(c, t);
  } catch (err) { toast(err.message, 'error'); setPhase('typing'); }
}

// A typed or tapped reply. Sent at once, even while Care Taker is still speaking (that line stops).
// Returns false when it cannot be sent now, so the text stays in the box.
function typed(text) {
  if (!call || call.status !== 'active' || !['listening', 'typing', 'speaking'].includes(phase)) return false;
  if (phase === 'speaking') { token += 1; voice.stopSpeaking(); }
  stopMic();
  micHeld = true;
  sendReply({ text, via: 'typed' }, token);
  return true;
}

function waitForKey(t) {
  keyDeadline = Date.now() + KEY_TIMEOUT_MS;
  setPhase('waitingKey');
  clearInterval(keyTimer);
  keyTimer = setInterval(async () => {
    if (t !== token) return clearInterval(keyTimer);
    const left = Math.ceil((keyDeadline - Date.now()) / 1000);
    const count = el.querySelector('#ph-count');
    if (count) count.textContent = String(Math.max(0, left));
    if (left <= 0) {
      clearInterval(keyTimer);
      sendKey(null, t);
    }
  }, 250);
}

// A key press shows on the key itself, as on a real phone.
function flashKey(b) {
  b.classList.add('is-pressed');
  setTimeout(() => b.classList.remove('is-pressed'), 140);
}

// Keys with no meaning in the call (4 to 8, 0, * and #) do nothing, and say so on the screen.
let hintTimer = 0;
function keyHint(k) {
  const state = el.querySelector('#ph-state');
  clearTimeout(hintTimer);
  state.innerHTML = `${icon('keypad')}Key ${esc(k)} does nothing here. Press 1, 2, 3 or 9.`;
  state.classList.add('is-hint');
  state.dataset.phase = 'hint';
  hintTimer = setTimeout(() => { hintTimer = 0; state.classList.remove('is-hint'); renderPhone(); }, 2200);
}

function pressKey(k) {
  if (!['listening', 'typing', 'waitingKey'].includes(phase)) return;
  if (!MEANING[k]) { keyHint(k); return; }
  if (hintTimer) { clearTimeout(hintTimer); hintTimer = 0; el.querySelector('#ph-state').classList.remove('is-hint'); }
  if (vx && vx.mode === 'browser') vx.stop();
  voice.stopListening();
  voice.stopMeter();
  clearInterval(keyTimer);
  sendKey(k, token);
}

async function sendKey(k, t) {
  setPhase('processing');
  sentAt = performance.now();
  try {
    const c = await post(`/api/calls/${call.id}/key`, { key: k });
    if (t !== token) return;
    heard = [...c.transcript].reverse().find((x) => x.who === 'patient') || null;
    await processTurn(c, t);
  } catch (err) { toast(err.message, 'error'); setPhase('typing'); }
}

