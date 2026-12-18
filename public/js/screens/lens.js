// Lens: the phone's camera and microphone standing in for smart glasses. The patient shows a
// prescription or a medicine pack and answers the dose call out loud. Everything shown or said is
// self reported and goes to the care team, where a nurse checks it. With no network the phone
// keeps the questions and the answers, and sends them when it is back online.
import { api, post, esc, icon, toast, busy, config, empty, skeleton, status, severityStatus, when, hm, twelve, paint, store,
  imageFromUrl, fileToKeep, MAX_PAGES, SAMPLE_SHEETS, SAMPLE_PACKS, SAMPLE_REPORTS, readBy, rxRow, reportLine, reportedBy, SLOT_LABEL, warningList, headerLine, packFacts, expiryChip,
  reportSummary, resultsTable, dateLong, photosFrom, postStream, readSteps, readProgress } from '../lib.js';
import { burst } from '../feedback.js';
import * as voice from '../voice.js';
import { SIM_STEPS, runSimulation } from '../lens-sim.js';

const QUEUE = 'ct.lens.queue';
const PID = 'ct.lens.patient';
const packKey = (id) => `ct.lens.pack.${id}`;
// What the lens can do, as large tiles: a word and a picture each, in the order people use them.
const TABS = [['dose', 'Dose check-in', 'phone'], ['pack', 'Check a medicine', 'pill'], ['sheet', 'New prescription', 'camera'], ['reports', 'My reports', 'file'], ['ask', 'Ask the nurse', 'question']];
const QUICK = [['Yes', 'yes'], ['No', 'no'], ['Later', 'later'], ['I feel unwell', 'I feel unwell']];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const netFail = (err) => err && err.status === undefined;

let el;
let cfg;
let patients = [];
let pid = null;
let pack = null;       // what the care team knows about this patient, also kept on the phone
let packLive = false;  // false when the pack on screen came from the phone's own copy
let tab = 'dose';
let noNet = false;     // the "work with no network" switch, for showing the offline path
let handsFree = false;
let token = 0;         // bumps whenever speaking or listening must stop
let stream = null;
let camError = '';
let listening = false;
let view = idleView();
let call = null;       // a live dose check-in
let away = null;       // a check-in with no network: { step, replies }
let done = {};         // the last result on each tab
let shot = null;       // the photo just taken: { image, fixture, pages } (pages: every page of a sheet)
let sheetRead = null;  // what was read from a sheet, before it is sent
let docs = [];         // reports kept for this patient
let docOpen = null;    // the report whose results are open: { id, rows }
let typed = { say: '', pack: '', ask: '' };
let sim = null;        // the running simulation, see lens-sim.js
let sheetSteps = [];   // the steps of the sheet read in progress, as they happen

function idleView() { return { kind: 'idle', src: '', fit: false, tag: '', lines: [], you: '', scanning: false }; }
const isOnline = () => navigator.onLine !== false && !noNet;
const queue = () => { try { return JSON.parse(store(QUEUE) || '[]'); } catch { return []; } };
const saveQueue = (q) => store(QUEUE, JSON.stringify(q));
const eventId = () => `lens-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const langOf = () => (cfg && pack && cfg.langs.find((l) => l.code === pack.patient.lang)) || { code: 'en', speechCode: 'en-IN' };

export async function mount(root, params) {
  el = root;
  call = null; away = null; done = {}; shot = null; sheetRead = null; sim = null; view = idleView(); typed = { say: '', pack: '', ask: '' }; docs = []; docOpen = null;
  el.innerHTML = `
  <div class="ct-stack--lg">
    <div class="ct-page-head">
      <div class="ct-page-head__title"><h1>Lens</h1><p class="muted">The phone camera and microphone stand in for smart glasses. What the patient shows or says is self reported, and a nurse checks it.</p></div>
      <div class="ct-page-head__tools">
        <label class="ct-field ct-field--picker"><span class="ct-field__label">Patient</span><select class="ct-select" id="ln-patient"></select></label>
        <button class="ct-btn ct-btn--primary" type="button" id="ln-sim">${icon('forward')}Simulation</button>
      </div>
    </div>
    <div id="ln-simbar" aria-live="polite"></div>
    <div id="ln-carer"></div>
    <div class="ct-lens">
      <div class="ct-lens__stage">
        <div class="ct-lensview" id="ln-view">
          <video playsinline muted hidden></video>
          <img class="ct-lensview__still" alt="" hidden>
          <div class="ct-lensview__idle">${icon('camera')}<p></p></div>
          <span class="ct-lensview__tag" hidden>${icon('camera')}<span></span></span>
          <span class="ct-lensview__ear is-listening" hidden>${icon('mic')}<span>Listening</span><span class="ct-listen" aria-hidden="true"><i></i><i></i><i></i><i></i></span></span>
          <div class="ct-lensview__say" aria-live="polite" hidden></div>
        </div>
        <div class="ct-lens__net" id="ln-net"></div>
        <div class="ct-lens__tiles" role="tablist" aria-label="What to do with the lens" id="ln-tabs">
          ${TABS.map(([k, label, ic]) => `<button type="button" class="ct-tile" role="tab" id="ln-tab-${k}" aria-controls="ln-panel" data-tab="${k}">${icon(ic)}<span>${esc(label)}</span></button>`).join('')}
        </div>
        <section class="ct-card ct-stack" id="ln-panel" role="tabpanel" tabindex="-1">${skeleton(3)}</section>
        <div class="ct-lens__help" id="ln-help"></div>
      </div>
      <aside class="ct-lens__side">
        <section class="ct-card" aria-labelledby="ln-m-title">
          <div class="ct-card__head"><h2 class="ct-section-title" id="ln-m-title">${icon('list')}My medicines</h2><p>From the sheet a nurse checked</p></div>
          <div id="ln-meds">${skeleton(2)}</div>
        </section>
        <section class="ct-card" aria-labelledby="ln-t-title">
          <div class="ct-card__head"><h2 class="ct-section-title" id="ln-t-title">${icon('flag')}What the care team has</h2><p>From this phone</p></div>
          <div id="ln-team">${skeleton(2)}</div>
        </section>
        <section class="ct-card" aria-labelledby="ln-q-title" id="ln-queue" hidden></section>
      </aside>
    </div>
    <input class="ct-scan__file" id="ln-file" type="file" accept="image/*,.heic,.heif" multiple tabindex="-1" aria-hidden="true">
    <input class="ct-scan__file" id="ln-doc" type="file" accept="application/pdf,image/*" tabindex="-1" aria-hidden="true">
  </div>`;

  el.addEventListener('click', onClick);
  el.addEventListener('change', onChange);
  el.addEventListener('input', onInput);
  el.addEventListener('submit', onSubmit);
  window.addEventListener('online', netChanged);
  window.addEventListener('offline', netChanged);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

  try { cfg = await config(); } catch { cfg = cfg || { langs: [], keys: {}, slotTimes: {}, audio: {} }; }
  if (!el) return;
  await loadPatients(params && params.get('patient'));
  if (!el) return;
  drawAll();
  if (params && params.get('sim') === '1') startSim();
}

export function unmount() {
  token += 1;
  if (sim) sim.stopped = true;
  sim = null;
  voice.stopSpeaking();
  voice.stopListening();
  stopCamera();
  window.removeEventListener('online', netChanged);
  window.removeEventListener('offline', netChanged);
  el = null;
}

export async function refresh() {
  if (!el || !pid) return;
  await loadPack();
  if (!el) return;
  if (isOnline() && queue().length && !sim) await flush();
  drawSide();
  drawNet();
  // The dose panel follows the pack (the next dose, today's doses) while nothing is in progress.
  if (!sim && tab === 'dose' && !call && !away) drawPanel();
}

// ---- data ------------------------------------------------------------------------------------
async function loadPatients(want) {
  // With no network the list comes from the copy the service worker kept, or stays as it was.
  try { patients = await api('/api/patients'); } catch { /* keep what we have */ }
  const known = patients.map((p) => p.id);
  const saved = store(PID);
  pid = [want, pid, saved].find((x) => x && known.includes(x)) || (patients.find((p) => p.verified) || patients[0] || {}).id || saved || null;
  if (pid) store(PID, pid);
  const sel = el && el.querySelector('#ln-patient');
  if (sel) sel.innerHTML = patients.length ? patients.map((p) => `<option value="${esc(p.id)}" ${p.id === pid ? 'selected' : ''}>${esc(p.name)}</option>`).join('') : '<option value="">Kept on this phone</option>';
  await loadPack();
}

async function loadDocs() {
  if (!pid || !isOnline()) return;
  try { docs = await api(`/api/documents?patientId=${encodeURIComponent(pid)}`); } catch { /* keep what we have */ }
}
async function loadPack() {
  if (!pid) return;
  try {
    if (!isOnline()) throw new Error('no network');
    pack = await api(`/api/lens/pack/${pid}`);
    packLive = true;
    store(packKey(pid), JSON.stringify(pack));
    // The list of reports is asked for only when it may have changed.
    if (tab === 'reports' && pack.documents !== docs.length) await loadDocs();
  } catch {
    packLive = false;
    try { const kept = store(packKey(pid)); if (kept) pack = JSON.parse(kept); } catch { /* nothing kept */ }
  }
}

// Sends what was kept on the phone, oldest first. Each event carries an id, so one sent twice is
// counted once by the server.
async function flush() {
  const q = queue();
  if (!q.length || !isOnline()) return;
  const mine = q.filter((e) => e.patientId === pid);
  if (!mine.length) return;
  try {
    const out = await post('/api/lens/sync', { patientId: pid, events: mine });
    saveQueue(q.filter((e) => e.patientId !== pid));
    const urgent = out.results.filter((r) => r.result === 'urgent' || r.severity === 'critical' || r.severity === 'high').length;
    toast(`${mine.length} saved ${mine.length === 1 ? 'item' : 'items'} sent to the care team${urgent ? `. ${urgent} need a nurse` : ''}.`);
    await loadPack();
  } catch (err) { if (!netFail(err)) toast(err.message, 'error'); }
}

function keep(event) {
  saveQueue([...queue(), { ...event, id: eventId(), patientId: pid, offline: true, at: new Date().toISOString() }]);
  drawSide();
  drawNet();
}

async function netChanged() {
  if (!el) return;
  drawNet();
  if (isOnline()) { await flush(); await loadPack(); if (el) drawAll(); }
}

// ---- the viewport: what the camera sees, with Care Taker's words under it --------------------
function setView(v) { view = { ...view, ...v }; drawView(); }
function drawView() {
  const box = el && el.querySelector('#ln-view');
  if (!box) return;
  const video = box.querySelector('video');
  const img = box.querySelector('.ct-lensview__still');
  const idle = box.querySelector('.ct-lensview__idle');
  box.dataset.kind = view.kind;
  box.classList.toggle('ct-scanning', !!view.scanning && view.kind === 'still');
  video.hidden = view.kind !== 'camera';
  img.hidden = view.kind !== 'still';
  idle.hidden = view.kind !== 'idle';
  if (view.kind === 'still' && img.getAttribute('src') !== view.src) img.setAttribute('src', view.src);
  img.classList.toggle('ct-lensview__still--fit', !!view.fit);
  idle.querySelector('p').textContent = camError || view.idle || 'The camera is off. Open it to show a prescription or a medicine pack.';
  const tag = box.querySelector('.ct-lensview__tag');
  tag.hidden = !view.tag;
  tag.lastElementChild.textContent = view.tag || '';
  box.querySelector('.ct-lensview__ear').hidden = !listening;
  const say = box.querySelector('.ct-lensview__say');
  const code = (pack && pack.patient.lang) || 'en';
  const lines = (view.lines || []).filter((l) => l && (l.text || l.en));
  const html = [
    lines.length ? `<p class="ct-lensview__line" lang="${esc(lines.some((l) => l.text) ? lines[0].lang || code : 'en')}">${esc(lines.map((l) => l.text || l.en).join(' '))}</p>` : '',
    // The English line is a translation: it is shown only under words in another language.
    lines.some((l) => l.text && l.en && l.en !== l.text) ? `<p class="ct-lensview__en" lang="en">${esc(lines.map((l) => l.en || l.text).join(' '))}</p>` : '',
    view.you ? `<p class="ct-lensview__you">${esc(view.you)}</p>` : '',
  ].join('');
  say.hidden = !html;
  if (say.dataset.html !== html) { say.innerHTML = html; say.dataset.html = html; }
}

async function openCamera() {
  camError = '';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { camError = 'This browser cannot open the camera here. Choose a photo instead.'; setView({ kind: 'idle' }); return false; }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
  } catch (err) {
    camError = err && err.name === 'NotAllowedError' ? 'The camera is blocked. Allow it in the browser, or choose a photo instead.' : 'No camera was found. Choose a photo instead.';
    setView({ kind: 'idle' });
    return false;
  }
  if (!el) { stopCamera(); return false; }
  const video = el.querySelector('#ln-view video');
  video.srcObject = stream;
  await video.play().catch(() => {});
  setView({ kind: 'camera', tag: 'Camera on', lines: [], you: '' });
  return true;
}
function stopCamera() {
  if (stream) for (const t of stream.getTracks()) t.stop();
  stream = null;
  const video = el && el.querySelector('#ln-view video');
  if (video) video.srcObject = null;
}
function snap() {
  const video = el.querySelector('#ln-view video');
  const k = Math.min(1, 1100 / Math.max(video.videoWidth || 1, video.videoHeight || 1));
  const c = document.createElement('canvas');
  c.width = Math.round((video.videoWidth || 640) * k);
  c.height = Math.round((video.videoHeight || 480) * k);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.62);
}
function gotPhoto(image, fixture = null, pages = null) {
  stopCamera();
  // On the prescription tile a new photo is the next page of the sheet already on screen.
  const before = tab === 'sheet' && shot && !shot.fixture && !fixture && shot.adding ? shot.pages : [];
  shot = { image, fixture, pages: pages || [...before, image] };
  sheetRead = null;
  done[tab] = null;
  const n = shot.pages.length;
  setView({ kind: 'still', src: image, fit: tab === 'sheet' || tab === 'reports', tag: fixture ? 'Sample photo' : n > 1 ? `Page ${n} of your sheet` : 'Your photo', lines: [], you: '' });
  drawPanel();
  if (tab === 'sheet') readSheet();
  else if (tab === 'reports') keepReport({ file: image, name: 'Photo of a report.jpg' });
}
function clearPhoto() {
  shot = null;
  sheetRead = null;
  setView(idleView());
  drawPanel();
}

// ---- drawing ---------------------------------------------------------------------------------
function drawAll() { drawTabs(); drawView(); drawNet(); drawPanel(); drawSide(); drawSim(); drawHelp(); drawCarer(); }
// For a young child the phone is in a grown-up's hands: the screen says so once, at the top.
function drawCarer() {
  const box = el && el.querySelector('#ln-carer');
  const p = pack && pack.patient;
  if (box) paint(box, p && p.carer && !sim ? notice('', 'user', `<p><strong>${esc(p.first)} is ${esc(p.age)}.</strong> A parent or carer holds the phone and answers for ${esc(p.first)}. What is shown or said here is written down as coming from the carer.</p>`) : '', { fade: false });
}
// A person is always one tap away, whatever is on the panel above.
function drawHelp() {
  const box = el && el.querySelector('#ln-help');
  if (box) paint(box, sim ? '' : `<span>Need a person?</span>${helpLinks(true)}`, { fade: false });
}
function drawTabs() {
  // While the simulation runs, the tabs and the network switch step aside for what it shows.
  el.querySelector('#ln-tabs').hidden = !!sim;
  el.querySelector('#ln-net').hidden = !!sim;
  for (const b of el.querySelectorAll('#ln-tabs [data-tab]')) {
    b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    b.disabled = !!sim;
  }
}
function drawNet() {
  const n = queue().filter((e) => e.patientId === pid).length;
  paint(el.querySelector('#ln-net'), `
    ${isOnline() ? status('taken', 'Online') : status('later', 'No network: saving on this phone')}
    ${n ? `<span class="ct-tag tabular">${n} waiting to send</span>` : ''}
    <label class="ct-check ct-lens__switch"><input type="checkbox" id="ln-nonet" ${noNet ? 'checked' : ''} ${sim ? 'disabled' : ''}><span>Work with no network</span></label>`, { fade: false });
}

const notice = (kind, ic, html) => `<div class="ct-notice ${kind ? `ct-notice--${kind}` : ''}">${icon(ic)}<div>${html}</div></div>`;
const head = (title, sub) => `<div class="ct-card__head"><h2>${esc(title)}</h2><p>${esc(sub)}</p></div>`;
const slotWord = (slot, relation) => (SLOT_LABEL[slot] || slot).replace(/^After /, relation === 'before' ? 'Before ' : 'After ');
// A name inside a small label: a long one is cut so the label stays on its line.
const shortName = (name) => (String(name).length > 26 ? `${String(name).slice(0, 25)}...` : String(name));
// calm: the row under every panel, always there, so it is quiet. In a result that needs a nurse the
// emergency number stands out.
function helpLinks(calm = false) {
  const tel = pack && pack.nursePhone ? `<a class="ct-btn ct-btn--secondary ct-btn--sm" href="tel:${esc(pack.nursePhone.replace(/\s+/g, ''))}">${icon('phone')}Call the nurse desk</a>` : '';
  return `<div class="ct-row">${tel}<a class="ct-btn ${calm ? 'ct-btn--secondary' : 'ct-btn--danger'} ct-btn--sm" href="tel:108">${icon('phone')}${calm ? 'Emergency: call 108' : 'Call 108'}</a></div>`;
}
const nativeLine = (l) => (l ? `<p lang="${esc(l.lang || 'en')}"><strong>${esc(l.text)}</strong></p>${l.en && l.en !== l.text ? `<p class="small muted">${esc(l.en)}</p>` : ''}` : '');

function drawPanel() {
  const box = el && el.querySelector('#ln-panel');
  if (!box) return;
  if (sim) { paint(box, sim.panel || skeleton(3), { fade: false }); return; }
  const html = tab === 'dose' ? dosePanel() : tab === 'pack' ? packPanel() : tab === 'sheet' ? sheetPanel() : tab === 'reports' ? reportsPanel() : askPanel();
  paint(box, html, { fade: false });
}

function doseResult(r) {
  if (!r) return '';
  if (r.kind === 'saved') return notice('', 'offline', '<p><strong>Saved on this phone.</strong> It is sent and checked when the network is back. Nothing is logged yet.</p>');
  if (r.kind === 'alert') return notice('urgent', 'alert', `${nativeLine(pack && pack.lines.unwell)}<p class="small">Saved on this phone and sent to the nurse the moment the network is back. If it cannot wait, call now.</p>${helpLinks()}`);
  if (r.outcome === 'taken') return notice('ok', 'check', `<p><strong>Logged as taken, self reported.</strong>${r.pack ? ' The pack shown to the camera matched the prescription.' : ''}</p>`);
  if (r.outcome === 'urgent') return notice('urgent', 'alert', `<p><strong>Not logged as taken.</strong> The nurse has been told, with the exact words, and will call.</p>${helpLinks()}`);
  if (r.outcome === 'postponed') return notice('warn', 'clock', '<p><strong>Not logged.</strong> Care Taker will ask again at the time agreed.</p>');
  return notice('warn', 'info', '<p><strong>Not logged.</strong> The care team can see how this check-in ended.</p>');
}

function dosePanel() {
  if (call || away) return activePanel();
  const top = head('Dose check-in', 'The dose call, answered through the lens');
  if (!pack) return `${top}${notice('warn', 'offline', '<p>This patient has not been loaded on this phone yet. Connect once to load the medicines.</p>')}`;
  const res = doseResult(done.dose);
  if (!pack.patient.verified) return `${top}${res}${notice('warn', 'clock', '<p><strong>Waiting for a nurse.</strong> The check-in opens once a nurse has confirmed the prescription.</p>')}`;
  if (pack.patient.callsStopped) return `${top}${res}${notice('warn', 'stop', '<p>This patient asked for the calls to stop.</p>')}`;
  if (!pack.next) return `${top}${res}${empty('No dose is waiting.', 'check')}`;
  const n = pack.next;
  const today = pack.today.length ? `<ul class="ct-list">${pack.today.map((s) => `<li><span>${esc(SLOT_LABEL[s.slot] || s.slot)}, ${esc(s.medicine)} <span class="small muted tabular">${esc(twelve(s.time))}</span></span>${todayStatus(s)}</li>`).join('')}</ul>` : '';
  return `${top}${res}
    <p>Next: <strong>${esc(`${n.medicine} ${n.dose || ''}`.trim())}</strong>, ${esc((SLOT_LABEL[n.slot] || n.slot).toLowerCase())}, due ${esc(hm(n.due))}.</p>
    ${today}
    <label class="ct-check"><input type="checkbox" id="ln-hands" ${handsFree ? 'checked' : ''}><span>Hands-free: say each question aloud and listen for the answer</span></label>
    <div class="ct-row"><button class="ct-btn ct-btn--primary" type="button" data-act="start">${icon('phone')}Start the check-in</button>
      ${isOnline() ? '' : '<span class="small muted">With no network the answers are kept on this phone.</span>'}</div>`;
}
function todayStatus(s) {
  if (s.status === 'taken') return status('taken', `Taken${s.takenAt ? ` ${hm(s.takenAt)}` : ''}`);
  if (s.status === 'flagged') return status('urgent', 'Nurse to call');
  if (s.status === 'postponed') return status('later', 'Later');
  if (s.status === 'missed' || s.status === 'cancelled' || s.status === 'stopped') return status('missed', 'Not confirmed');
  return status('pending', 'Waiting');
}

// A check-in in progress: answer by a tap, by voice or by typing. The words go to the same rules
// as a phone call, so a tap on "Yes" and a spoken "haan le li" are treated alike.
function activePanel() {
  const stage = call ? call.stage : null;
  const asksAboutTablet = call && stage === 'confirm' && call.turn.say.some((l) => l.lineId === 'tabletCheck');
  const step = away ? `Question ${away.step + 1} of ${pack.questions.length}, kept on this phone` : 'Live with the care team';
  return `${head('Answer in your own words', step)}
    ${done.dose && done.dose.packLine ? notice('ok', 'check', `<p>${esc(done.dose.packLine)}</p>`) : ''}
    <div class="ct-lens__answers">${QUICK.map(([label, text]) => `<button class="ct-btn ct-btn--secondary" type="button" data-say="${esc(text)}">${esc(label)}</button>`).join('')}</div>
    ${asksAboutTablet ? `<button class="ct-btn ct-btn--secondary ct-btn--block" type="button" data-act="show-pack">${icon('camera')}Show the pack to the camera instead</button>` : ''}
    <form class="ct-lens__say" id="ln-say">
      <input class="ct-input" id="ln-say-text" data-typed="say" value="${esc(typed.say)}" placeholder="Or type what you would say" autocomplete="off" aria-label="What you would say">
      <button class="ct-btn ct-btn--secondary" type="button" data-act="speak" ${listening ? 'disabled' : ''}>${icon('mic')}Speak</button>
      <button class="ct-btn ct-btn--primary" type="submit">Send</button>
    </form>
    <button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="end">End the check-in</button>`;
}

function photoActions(what) {
  return `<div class="ct-row">
      ${stream ? `<button class="ct-btn ct-btn--primary" type="button" data-act="snap">${icon('camera')}Take the photo</button>` : `<button class="ct-btn ct-btn--primary" type="button" data-act="camera">${icon('camera')}Open the camera</button>`}
      <button class="ct-btn ct-btn--secondary" type="button" data-act="choose">Choose a photo</button>
    </div>
    <p class="small muted">${esc(what)}</p>`;
}

// What one look at a pack came to, in the patient's words: first what it is, then who knows.
const PHOTO_TIP = { blurred: 'Hold the phone still.', glare: 'Tilt the pack away from the light.', dark: 'Move to better light.', cut_off: 'Keep the whole pack in the photo.', covered: 'Move your fingers off the print.', far_away: 'Bring the pack closer.', upside_down: 'Turn the pack the right way up.' };
const WRONG_TILE = { prescription: ['sheet', 'This looks like a prescription sheet, not a medicine pack.', 'Read it as a new prescription'], lab_report: ['reports', 'This looks like a lab report, not a medicine pack.', 'Keep it under My reports'] };
const PACK_WORD = { matched: 'on your prescription', different: 'not on your prescription', strength_differs: 'a different strength from your prescription', name_differs: 'close to a name on your prescription, but not the same', same_ingredient: 'another brand of a medicine on your prescription',
  partial: 'part of the name is missing', unsure: 'could not be read for sure', name_only: 'on your prescription, but the strength could not be read', unread: 'no name could be read' };
// A pack that is not the medicine on the list. A close name whose contents are known to be the
// same is for the nurse to look at, and is not an alarm.
const notIt = (p) => ['different', 'strength_differs'].includes(p.match) || (p.match === 'name_differs' && !p.sameContents);
const hardToRead = (p) => p.band === 'hard' && notIt(p);
function packResult(r) {
  if (!r) return '';
  const m = r.medicine;
  const onList = m ? `${m.medicine} ${m.dose}`.trim() : '';
  const slots = m ? `<p lang="${esc(pack.patient.lang)}">${esc(m.slotNames.map((x) => x.text).join(', '))}</p><p class="small muted">${esc((m.slots || []).map((x) => slotWord(x, m.relation)).join(', '))}</p>` : '';
  const selfNote = '<p class="small muted">Written down as self reported: a photo shows what is in your hand, not what was taken.</p>';
  const mode = r.mode === 'fixture' ? '<p class="small muted">Sample reading, not a live one.</p>' : '';
  const told = r.flag ? `<p class="small"><strong>Your nurse has been told</strong> and has the photo.</p>` : '';
  const details = (r.packs || []).length ? `<details class="ct-samples" ${r.packs.length > 1 || r.match !== 'matched' ? 'open' : ''}><summary>${r.packs.length > 1 ? `What was read off the ${r.packs.length} packs` : 'What was read off the pack'}</summary>${r.packs.map(packFacts).join('')}</details>` : '';
  const again = '<div class="ct-row"><button class="ct-btn ct-btn--secondary" type="button" data-act="retake">Take another photo</button></div>';
  if (r.kind === 'saved') return notice('', 'offline', '<p><strong>Kept on this phone.</strong> A pack cannot be compared with no network. The photo goes to the nurse when the network is back.</p>');
  if (r.match === 'wrong_kind') {
    const [to, text, label] = WRONG_TILE[r.packKind] || [null, 'This does not look like a medicine pack.', ''];
    return notice('warn', 'question', `<p><strong>${esc(text)}</strong></p><div class="ct-row">${to ? `<button class="ct-btn ct-btn--primary" type="button" data-act="move-photo" data-to="${to}">${esc(label)}</button>` : ''}<button class="ct-btn ct-btn--secondary" type="button" data-act="retake">Take another photo</button></div>`);
  }
  if (r.match === 'worried') return notice('urgent', 'alert', `${nativeLine(pack.lines.unwell)}<p class="small">The nurse has your words and the photo.</p>${helpLinks()}`);
  // More than one pack in the photo: each is named with what it came to, the worst first in colour.
  if ((r.packs || []).length > 1) {
    const bad = r.packs.some((p) => notIt(p) || p.expiryStatus === 'expired');
    const fine = r.packs.every((p) => p.match === 'matched' && p.expiryStatus !== 'expired');
    const rows = r.packs.map((p) => `<li><strong>${esc(p.printed || 'A pack with no name read')}</strong>: ${hardToRead(p) ? 'hard to read, and what could be read is ' : ''}${esc(PACK_WORD[p.match] || PACK_WORD.unread)}${p.expiryStatus === 'expired' ? `, past its expiry date (${esc(p.expiry)})` : ''}</li>`).join('');
    return `${notice(bad ? 'urgent' : fine ? 'ok' : 'warn', bad ? 'alert' : fine ? 'check' : 'question', `<p><strong>${r.packs.length} packs are in this photo.</strong></p><ul class="ct-rxrow__why">${rows}</ul>${bad ? nativeLine(pack.lines.nurse) : ''}${told}${fine ? selfNote : ''}${mode}`)}${details}`;
  }
  if (r.match === 'matched' && r.expiryStatus === 'expired') return `${notice('urgent', 'alert', `<p><strong>This pack is past its expiry date: ${esc(r.expiry)}.</strong> It is ${esc(onList)} from your prescription.</p>${nativeLine(pack.lines.nurse)}${told}${mode}`)}${details}`;
  if (r.match === 'matched') return `${notice('ok', 'check', `<p><strong>On your prescription: ${esc(onList)}.</strong> The pack reads ${esc(r.printed)}.</p>${slots}
      <p class="small">Expiry date: ${r.expiry ? `${esc(r.expiry)} ` : ''}${expiryChip(r.expiryStatus)}${r.expiryStatus === 'unknown' ? ' Show the side with the dates to check it.' : ''}</p>${told}${selfNote}${mode}`)}${details}`;
  // A name read with doubt is said with doubt, even when what was read is not on the list.
  const reads = hardToRead(r) ? `It was hard to read, and seems to say ${esc(r.printed)}.` : `It reads ${esc(r.printed)}.`;
  if (r.match === 'different') return `${notice('urgent', 'alert', `<p><strong>This pack is not on your checked prescription.</strong> ${reads}</p>${nativeLine(pack.lines.nurse)}${told}${mode}`)}${details}`;
  if (r.match === 'strength_differs') return `${notice('urgent', 'alert', `<p><strong>The strength is different.</strong> ${reads} Your prescription says ${esc(onList)}.</p>${nativeLine(pack.lines.nurse)}${told}${mode}`)}${details}`;
  if (r.match === 'name_differs' && r.sameContents) return `${notice('warn', 'question', `<p><strong>The name on this pack is a little different from your prescription.</strong> It reads ${esc(r.printed)}. Your prescription says ${esc(onList)}.</p><p class="small">Your nurse will check that it is the one meant, and call you if anything needs to change.</p>${mode}`)}${details}`;
  if (r.match === 'name_differs') return `${notice('urgent', 'alert', `<p><strong>This is not the same name as on your prescription.</strong> ${reads} Your prescription says ${esc(onList)}. The two are close, and may be different medicines.</p>${nativeLine(pack.lines.nurse)}${told}${mode}`)}${details}`;
  if (r.match === 'same_ingredient') return `${notice('warn', 'question', `<p><strong>This is another brand of ${esc(onList)} on your prescription.</strong> The pack reads ${esc(r.printed)}.</p><p class="small">Your nurse will check it and call you if anything needs to change.</p>${mode}`)}${details}`;
  if (r.match === 'partial') return `${notice('warn', 'question', `<p><strong>Part of the name is missing.</strong> What is left looks like ${esc(onList)} on your prescription.</p><p class="small">Your nurse will look at the photo to be sure.</p>${mode}`)}${details}`;
  if (r.match === 'unsure') return `${notice('warn', 'question', `<p><strong>This could not be read for sure.</strong> It seems to say ${esc(r.printed)}.</p><p class="small">Your nurse will look at the photo.</p>${mode}`)}${details}`;
  if (r.match === 'name_only') return `${notice('warn', 'question', `<p><strong>The name matches ${esc(m.medicine)}, but the strength could not be read.</strong> Your nurse will look at the photo.</p>${mode}`)}${details}`;
  // Nothing could be read. The first time it is the patient's to take again; after that it goes to the nurse.
  const tips = [r.note, ...(r.problems || []).map((k) => PHOTO_TIP[k])].filter(Boolean);
  const tip = tips.length ? tips.join(' ') : 'Turn the pack so the printed name faces the camera, in good light.';
  if (r.retry) return notice('warn', 'question', `<p><strong>No name could be read from this photo.</strong> ${esc(tip)}</p>
      <div class="ct-row"><button class="ct-btn ct-btn--primary" type="button" data-act="retake">${icon('camera')}Take another photo</button><button class="ct-btn ct-btn--secondary" type="button" data-act="send-pack">Send this photo to my nurse</button></div>${mode}`);
  return notice('warn', 'question', `<p><strong>The photo could not be read, so it has gone to your nurse.</strong> They will look at it.</p>${again}${mode}`);
}
const thumb = (x, attr) => `<li><button class="ct-thumb" type="button" ${attr}="${esc(x.key)}"><img src="${esc(x.src)}" alt="" loading="lazy"><span>${esc(x.label)}</span></button></li>`;
function packPanel() {
  const top = head('Check a medicine', 'Only the printed words are read');
  if (!pack) return `${top}${notice('warn', 'offline', '<p>Connect once to load this patient.</p>')}`;
  const res = packResult(done.pack);
  // After a photo nobody could read, the same photo can still be sent: its buttons are in the result.
  if (shot && done.pack && done.pack.retry) return `${top}${res}`;
  if (shot) {
    return `${top}${res}
      <label class="ct-field"><span class="ct-field__label">Anything to tell the nurse? (optional)</span>
        <input class="ct-input" id="ln-pack-text" data-typed="pack" value="${esc(typed.pack)}" autocomplete="off" placeholder="For example: I am not sure which one to take"></label>
      <div class="ct-row"><button class="ct-btn ct-btn--primary" type="button" data-act="compare">Compare with my prescription</button>
        <button class="ct-btn ct-btn--ghost" type="button" data-act="retake">Take another</button></div>`;
  }
  return `${top}${res}
    ${photoActions('Hold the strip, bottle or box so the printed name and the dates face the camera. A used, cut or torn strip is fine.')}
    <details class="ct-samples" data-samples><summary>Try a sample photo (for the demo)</summary>
      <p class="small muted">Photos of real packs</p><ul class="ct-thumbs">${SAMPLE_PACKS.filter((x) => x.real).map((x) => thumb(x, 'data-pack')).join('')}</ul>
      <p class="small muted">Made-up packs, drawn for the sample sheets</p><ul class="ct-thumbs">${SAMPLE_PACKS.filter((x) => !x.real).map((x) => thumb(x, 'data-pack')).join('')}</ul></details>`;
}

// The checks on a whole sheet, in words for the person holding it. What only a nurse can settle
// says that the nurse will; what only the nurse needs (which doctor, no hospital name) is left out.
function forPatient(warnings, header) {
  const text = { name_differs: `This sheet has the name ${(header && header.patientName) || 'of someone else'} on it. Your nurse will check that it is yours before anything on it is used.` };
  return (warnings || []).filter((w) => !['many_doctors', 'no_hospital', 'twice', 'same_medicine'].includes(w.code)).map((w) => ({ ...w, level: w.level === 'stop' ? 'warn' : w.level, text: text[w.code] || w.text }));
}
function sheetPanel() {
  const top = head('Send a new prescription', 'A nurse checks it before any call');
  if (!pack) return `${top}${notice('warn', 'offline', '<p>Connect once to load this patient.</p>')}`;
  const r = done.sheet;
  const res = !r ? '' : r.kind === 'saved' ? notice('', 'offline', '<p><strong>Kept on this phone.</strong> The photo goes to the nurse when the network is back.</p>')
    : r.again ? notice('ok', 'check', '<p><strong>Your nurse already has this sheet.</strong> It was not sent a second time. You will hear once it has been checked.</p>')
    : r.count ? notice('ok', 'check', `<p><strong>Sent to your nurse for a double-check.</strong> ${r.count} ${r.count === 1 ? 'medicine is' : 'medicines are'} waiting. Calls start only after the nurse confirms each one.</p>`)
      : notice('ok', 'check', `<p><strong>Sent to your nurse${r.unread ? ', as a photo' : ''}.</strong> ${r.unread ? 'The sheet could not be read here, so the nurse will read it.' : 'Nothing on this sheet has set times, so there are no calls for it. The nurse will check the list.'}</p>`);
  if (sheetRead) {
    const named = sheetRead.items.filter((i) => i.drug_name);
    const more = !shot.fixture && shot.pages.length < MAX_PAGES ? `<button class="ct-btn ct-btn--secondary" type="button" data-act="add-page">${icon('camera')}Add page ${shot.pages.length + 1}</button>` : '';
    if (!named.length && sheetRead.kind !== 'prescription') {
      const [to, text, label] = sheetRead.kind === 'medicine_pack' ? ['pack', 'This looks like a medicine pack, not a prescription.', 'Check it as a medicine'] : sheetRead.kind === 'lab_report' ? ['reports', 'This looks like a lab report, not a prescription.', 'Keep it under My reports'] : [null, 'This does not look like a prescription sheet.', ''];
      return `${top}${notice('warn', 'question', `<p><strong>${esc(text)}</strong></p>`)}
        <div class="ct-row">${to ? `<button class="ct-btn ct-btn--primary" type="button" data-act="move-photo" data-to="${to}">${esc(label)}</button>` : ''}<button class="ct-btn ct-btn--secondary" type="button" data-act="retake">Take another</button></div>`;
    }
    if (!named.length) {
      const tips = (sheetRead.problems || []).map((k) => PHOTO_TIP[k]).filter(Boolean).join(' ');
      return `${top}${notice('warn', 'question', `<p><strong>The medicines could not be read from this photo.</strong> ${esc(tips || 'Lay the sheet flat, in good light, with the whole page in view.')}</p><p class="small">You can take it again, or send the photo as it is for your nurse to read.</p>`)}
        <div class="ct-row"><button class="ct-btn ct-btn--primary" type="button" data-act="retake">${icon('camera')}Take another</button><button class="ct-btn ct-btn--secondary" type="button" data-act="send-sheet">Send the photo to my nurse</button></div>`;
    }
    const from = headerLine(sheetRead.header);
    const timed = named.filter((i) => i.schedule === 'timed').length;
    return `${top}
      ${sheetRead.mode === 'fixture' ? notice('warn', 'info', '<p class="small"><strong>Sample reading.</strong> This is what the sample sheet says, written out by hand.</p>') : ''}
      ${from ? `<p><span class="small muted">From the top of the sheet</span><br><strong>${esc(from)}</strong></p>` : ''}
      ${warningList(forPatient(sheetRead.warnings, sheetRead.header))}
      <p class="small muted">${esc(readBy(sheetRead.mode, sheetRead.provider))}. ${shot.pages.length > 1 ? `${shot.pages.length} pages. ` : ''}This is only what was read: your nurse checks every line${timed ? ' before any call' : ''}.</p>
      <ul class="ct-rxrows">${sheetRead.items.map((i) => rxRow(i, { plain: true })).join('')}</ul>
      <div class="ct-row"><button class="ct-btn ct-btn--primary" type="button" data-act="send-sheet">Send to my nurse</button>${more}
        <button class="ct-btn ct-btn--ghost" type="button" data-act="retake">Start again</button></div>`;
  }
  if (shot) {
    const at = readProgress(sheetSteps);
    return `${top}${res}${isOnline() ? `<p class="ct-reading__title"><span class="ct-spinner" aria-hidden="true"></span><strong>Reading ${shot.pages.length > 1 ? `${shot.pages.length} pages as one sheet` : 'the sheet'}</strong></p>
      <div class="ct-progress-steps ct-progress-steps--live" data-p="${at}" role="progressbar" aria-label="How far the read has come" aria-valuemin="0" aria-valuemax="4" aria-valuenow="${at}"><span class="ct-progress-steps__fill"></span></div>
      ${readSteps(sheetSteps)}<p class="small muted">This can take up to half a minute.</p>` : skeleton(3)}`;
  }
  return `${top}${res}
    ${photoActions('Lay the sheet flat in good light and keep the whole page in view. A sheet with more pages: add them one by one.')}
    <details class="ct-samples" data-samples><summary>Try a sample sheet (made up, for the demo)</summary>
      <ul class="ct-thumbs">${SAMPLE_SHEETS.map((x) => thumb(x, 'data-sheet')).join('')}</ul></details>`;
}

// ---- reports: papers kept for the next doctor visit ------------------------------------------
function reportsPanel() {
  const top = head('My reports', 'Kept for your next doctor visit');
  if (!pack) return `${top}${notice('warn', 'offline', '<p>Connect once to load this patient.</p>')}`;
  const r = done.reports;
  if (r && r.busy) return `${top}<p>Reading the report. A long report can take up to a minute.</p>${skeleton(3)}`;
  const res = !r ? '' : r.error ? notice('warn', 'alert', `<p>${esc(r.error)}</p>`)
    : r.duplicate ? notice('', 'info', '<p><strong>This report is already kept.</strong> It is in the list below.</p>')
      : notice('ok', 'check', `<p><strong>Kept with your records.</strong> ${esc(reportSummary(r.doc))}</p>
          <p class="small">${r.doc.read && r.doc.read.summary && r.doc.read.summary.outside ? 'Your doctor will say what the marked results mean. ' : ''}${r.doc.flag ? 'Your nurse has been told that it is here.' : ''}</p>
          ${r.doc.nameDoubt ? `<p class="small"><strong>The name on this report reads ${esc(r.doc.nameDoubt)}.</strong> Your nurse will check it is yours.</p>` : ''}`);
  if (!isOnline()) return `${top}${res}${notice('', 'offline', '<p><strong>Reports need a network.</strong> A report is a large file, so it is not kept on this phone to send later. Add it when you are back online.</p>')}${docList()}`;
  return `${top}${res}
    <div class="ct-row">
      ${stream ? `<button class="ct-btn ct-btn--primary" type="button" data-act="snap">${icon('camera')}Take the photo</button>` : `<button class="ct-btn ct-btn--primary" type="button" data-act="camera">${icon('camera')}Photograph a report</button>`}
      <button class="ct-btn ct-btn--secondary" type="button" data-act="choose-doc">${icon('file')}Choose a PDF or photo</button>
    </div>
    <p class="small muted">Lab reports, scans, discharge papers. The file is kept as it is and the results are copied as printed. The app never says what a result means.</p>
    <details class="ct-samples" data-samples><summary>Try a sample report (for the demo)</summary>
      <div class="ct-row">${SAMPLE_REPORTS.map((x) => `<button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-report="${esc(x.key)}">${esc(x.label)}</button>`).join('')}</div></details>
    ${docList()}`;
}
function docList() {
  if (!docs.length) return empty('No reports kept yet.', 'file');
  const item = (d) => {
    const open = docOpen && docOpen.id === d.id;
    const h = (d.read && d.read.header) || {};
    const read = d.read && d.read.mode !== 'unread';
    return `<li class="ct-doc${open ? ' is-open' : ''}"><div class="ct-doc__head"><span><strong>${esc(d.title)}</strong><br><span class="small muted">${esc([h.lab, h.collected ? dateLong(h.collected) : `added ${dateLong(String(d.at).slice(0, 10))}`].filter(Boolean).join(', '))}</span></span></div>
      <p class="small">${esc(reportSummary(d))}</p>
      <div class="ct-row">${read ? `<button class="ct-btn ct-btn--secondary ct-btn--sm" type="button" data-act="doc-open" data-id="${esc(d.id)}" aria-expanded="${open}">${open ? 'Hide the results' : 'Show the results'}</button>` : ''}
        ${d.hasFile ? `<a class="ct-btn ct-btn--ghost ct-btn--sm" href="/api/documents/${esc(d.id)}/file" target="_blank" rel="noopener">Open the file</a>` : ''}</div>
      ${open ? resultsTable(docOpen.rows) : ''}</li>`;
  };
  return `<h3 class="ct-lens__sub">Kept for ${esc(pack.patient.first)}</h3><ul class="ct-doclist">${docs.map(item).join('')}</ul>
    <a class="ct-btn ct-btn--secondary ct-btn--block" href="#doctor?visit=${esc(pid)}&section=dr-visit">${icon('stethoscope')}Show everything to my doctor</a>`;
}
async function keepReport({ file, name, fixture }) {
  if (!isOnline()) { toast('Reports need a network. Add it when you are back online.', 'error'); return; }
  done.reports = { busy: true };
  drawPanel();
  try {
    const doc = await post('/api/documents', { patientId: pid, file, name, fixture, source: 'lens', by: pack.patient.name });
    done.reports = { doc, duplicate: !!doc.duplicate };
  } catch (err) { done.reports = { error: netFail(err) ? 'The network dropped before the report was kept. Try again.' : err.message }; }
  shot = null;
  if (!el) return;
  setView(idleView());
  await loadDocs();
  await loadPack();
  if (el) { drawPanel(); drawSide(); }
}

function askPanel() {
  const top = head('Ask the nurse', 'Care Taker never answers a health question itself');
  if (!pack) return `${top}${notice('warn', 'offline', '<p>Connect once to load this patient.</p>')}`;
  const r = done.ask;
  const res = !r ? '' : r.kind === 'alert' ? notice('urgent', 'alert', `${nativeLine(pack.lines.unwell)}<p class="small">${r.saved ? 'Saved on this phone and sent the moment the network is back. If it cannot wait, call now.' : 'The nurse has your exact words.'}</p>${helpLinks()}`)
    : r.kind === 'saved' ? notice('', 'offline', '<p><strong>Saved on this phone.</strong> It goes to the nurse when the network is back.</p>')
      : notice('ok', 'check', `${nativeLine(pack.lines.team)}<p class="small">Your nurse has your exact words${r.photo ? ' and the photo' : ''}.</p>`);
  return `${top}${res}
    <form class="ct-stack" id="ln-ask">
      <label class="ct-field"><span class="ct-field__label">What do you want to ask or tell the nurse?</span>
        <input class="ct-input" id="ln-ask-text" data-typed="ask" value="${esc(typed.ask)}" autocomplete="off" placeholder="For example: can I take this after tea?"></label>
      ${shot ? `<p class="small">${icon('camera')} A photo is attached. <button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="retake">Remove it</button></p>` : ''}
      <div class="ct-row">
        <button class="ct-btn ct-btn--primary" type="submit">Send to my nurse</button>
        <button class="ct-btn ct-btn--secondary" type="button" data-act="speak-ask" ${listening ? 'disabled' : ''}>${icon('mic')}Speak</button>
        ${shot ? '' : stream ? `<button class="ct-btn ct-btn--secondary" type="button" data-act="snap">${icon('camera')}Take the photo</button>` : `<button class="ct-btn ct-btn--ghost" type="button" data-act="camera">${icon('camera')}Add a photo</button>`}
      </div>
    </form>`;
}

function drawSide() {
  if (!el) return;
  paint(el.querySelector('#ln-meds'), medsHtml(), { fade: false });
  paint(el.querySelector('#ln-team'), teamHtml(), { fade: false });
  const q = queue().filter((e) => e.patientId === pid);
  const card = el.querySelector('#ln-queue');
  card.hidden = !q.length;
  if (q.length) {
    const what = (e) => (e.kind === 'checkin' ? `Dose check-in, ${e.replies.length} ${e.replies.length === 1 ? 'answer' : 'answers'}` : `For the nurse${e.image ? ', with a photo' : ''}${e.text ? `: "${e.text}"` : ''}`);
    paint(card, `<div class="ct-card__head"><h2 class="ct-section-title" id="ln-q-title">${icon('offline')}Kept on this phone</h2><p>Sent when the network is back</p></div>
      <ul class="ct-list ct-list--top">${q.map((e) => `<li><span class="small">${esc(what(e))}</span><span class="small muted">${when(e.at)}</span></li>`).join('')}</ul>
      ${isOnline() ? '<button class="ct-btn ct-btn--secondary ct-btn--sm" type="button" data-act="flush">Send now</button>' : ''}`, { fade: false });
  }
}
function medsHtml() {
  if (!pack) return empty('Nothing is kept on this phone for this patient yet.', 'list');
  const w = pack.waiting || [];
  const waiting = w.length ? notice('warn', 'clock', `<p class="small"><strong>${w.length} waiting for a nurse:</strong> ${esc(w.map((x) => `${x.medicine} ${x.dose}`.trim()).join(', '))}. No calls until a nurse confirms.</p>`) : '';
  if (!pack.regimen.length) return `${waiting}${w.length ? '' : empty('No medicines yet. They show here once a nurse has checked the prescription.', 'list')}`;
  const quiet = pack.noCalls || [];
  const noCalls = quiet.length ? `<h3 class="ct-lens__sub">No calls for these</h3><ul class="ct-list ct-list--top">${quiet.map((x) => `<li><span><strong>${esc(x.name)} ${esc(x.dose)}</strong><br><span class="small muted">${esc(x.when)}${x.instructions ? `. On the sheet: ${esc(x.instructions)}` : ''}</span></span></li>`).join('')}</ul>` : '';
  const from = (r) => (r.doctor || r.source !== 'manual' ? `<br><span class="small muted">${esc([r.doctor, r.hospital].filter(Boolean).join(', '))}</span>` : '');
  const checked = (r) => status('taken', r.verifiedBy ? `Checked by ${shortName(r.verifiedBy)}` : 'Checked by a nurse');
  // Something put on the skin or hair: how often and when, and a switch for its reminders.
  const PART = { breakfast: 'morning', lunch: 'afternoon', dinner: 'evening', night: 'night' };
  const putOn = (r) => `<li class="ct-meds__puton"><span><strong>${esc(`${r.medicine} ${r.dose}`.trim())}</strong>
      <br><span class="small muted">${esc([r.often, r.slots.map((x) => PART[x]).filter(Boolean).join(' and '), r.reminders ? `day ${r.day} of ${r.days}` : `for ${r.days} days`].filter(Boolean).join(', '))}</span>
      ${r.instructions ? `<br><span class="small muted">On the sheet: ${esc(r.instructions)}</span>` : ''}${from(r)}</span>
      <label class="ct-check ct-lens__switch"><input type="checkbox" data-reminders="${esc(r.id)}" ${r.reminders ? 'checked' : ''} ${isOnline() ? '' : 'disabled'}><span>Remind me</span></label></li>`;
  const taken = (r) => `<li><span><strong>${esc(`${r.medicine} ${r.dose}`.trim())}</strong>
      <br><span lang="${esc(pack.patient.lang)}">${esc(r.slotNames.map((x) => x.text).join(', '))}</span>
      <br><span class="small muted">${esc(r.slots.map((x) => slotWord(x, r.relation)).join(', '))}, day ${r.day} of ${r.days}</span>
      ${from(r)}</span>${checked(r)}</li>`;
  const swallow = pack.regimen.filter((r) => !r.optional);
  const apply = pack.regimen.filter((r) => r.optional);
  return `${waiting}${swallow.length ? `<ul class="ct-list ct-list--top">${swallow.map(taken).join('')}</ul>` : ''}
    ${apply.length ? `<h3 class="ct-lens__sub">Put on the skin or hair</h3><ul class="ct-list ct-list--top">${apply.map(putOn).join('')}</ul><p class="small muted">A nurse checked these. Reminders for them are your choice: switch each one on or off.</p>` : ''}${noCalls}
    ${packLive ? '' : `<p class="small muted">Kept on this phone from ${when(pack.at)}.</p>`}`;
}
function teamHtml() {
  if (!pack) return empty('Nothing yet.', 'flag');
  const flags = (pack.flags || []).map((f) => `<li><span>${f.severity ? severityStatus(f.severity) : ''} <span class="small muted">${when(f.at)}</span>
      <br><span class="small">${esc(f.reason)}</span>${f.words ? `<br><span class="ct-quote" lang="und">${esc(f.words)}</span>` : ''}</span></li>`).join('');
  const reports = (pack.reports || []).map((r) => { const line = reportLine(r); return `<li><span class="small">${esc(line.text)} <span class="muted">${when(r.at)}</span></span>${status(line.status, reportedBy(r))}</li>`; }).join('');
  if (!flags && !reports) return empty('Nothing has reached the care team from this phone yet.', 'flag');
  return `${flags ? `<h3 class="ct-lens__sub">For the nurse</h3><ul class="ct-list ct-list--top">${flags}</ul>` : ''}
    ${reports ? `<h3 class="ct-lens__sub">Self reports</h3><ul class="ct-list ct-list--top">${reports}</ul>` : ''}`;
}

// ---- dose check-in ---------------------------------------------------------------------------
function showTurn() {
  const lines = call ? call.turn.say : away ? [pack.questions[away.step]] : [];
  setView({ lines, you: '' });
  drawPanel();
  if (handsFree && (call || away)) speakThenListen(lines);
}

async function startCheckin() {
  done.dose = null;
  typed.say = '';
  token += 1;
  if (isOnline()) {
    try { call = await post('/api/lens/checkin', { patientId: pid }); showTurn(); return; } catch (err) { if (!netFail(err)) { toast(err.message, 'error'); return; } }
  }
  // No network: the questions kept on the phone are asked, and the answers wait to be sent.
  away = { step: 0, replies: [], spoken: false };
  showTurn();
}

async function answer(text, spoken = false) {
  const said = String(text || '').trim();
  if (!said || (!call && !away)) return;
  token += 1;
  voice.stopSpeaking();
  typed.say = '';
  setView({ you: `You: ${said}` });
  if (away) return awayAnswer(said, spoken);
  try {
    call = await post(`/api/calls/${call.id}/reply`, { text: said, via: spoken ? 'voice' : 'typed' });
  } catch (err) { toast(netFail(err) ? 'The network dropped. End the check-in and start again: the answers will be kept on this phone.' : err.message, 'error'); return; }
  if (call.status === 'ended') return endCheckin();
  showTurn();
}

async function endCheckin() {
  const packLine = done.dose && done.dose.packLine;
  const last = call.turn.say;
  done.dose = { outcome: call.outcome, pack: !!packLine };
  call = null;
  setView({ lines: last, you: view.you });
  if (handsFree) speak(last);
  await loadPack();
  if (el) { drawPanel(); drawSide(); }
}

// With no network a few words are still understood on the phone: the ones that mean a nurse is
// needed. Everything else is only kept, and the server's rules read it when it arrives.
const needsNurse = (text) => { const t = ` ${text.toLowerCase()} `; return (pack.alertWords || []).some((w) => w.length > 2 && t.includes(w)); };
function awayAnswer(said, spoken) {
  away.replies.push(said);
  away.spoken = away.spoken || spoken;
  const alert = needsNurse(said);
  const finished = alert || away.step + 1 >= pack.questions.length || (/^(no|later)$/i.test(said) && away.step < 2);
  if (!finished) { away.step += 1; showTurn(); return; }
  keep({ kind: 'checkin', replies: away.replies, spoken: away.spoken });
  away = null;
  done.dose = { kind: alert ? 'alert' : 'saved' };
  setView({ lines: [alert ? pack.lines.unwell : pack.lines.bye], you: view.you });
  if (handsFree) speak([alert ? pack.lines.unwell : pack.lines.bye]);
  drawPanel();
}

async function stopCheckin() {
  token += 1;
  voice.stopSpeaking();
  voice.stopListening();
  if (call) { try { await post(`/api/calls/${call.id}/hangup`); } catch { /* it ends on the server by time */ } }
  call = null;
  away = null;
  done.dose = { outcome: 'missed' };
  setView(idleView());
  await loadPack();
  if (el) { drawPanel(); drawSide(); }
}

// ---- voice -----------------------------------------------------------------------------------
async function speak(lines) {
  const my = ++token;
  const L = langOf();
  for (const l of lines) {
    if (my !== token || !el) return false;
    await voice.speakLine({ ...l, lang: l.lang || L.code }, L.speechCode, { sarvamKey: !!(cfg.keys && cfg.keys.sarvam) && isOnline(), clips: (cfg.audio && cfg.audio[l.lang || L.code]) || [] });
  }
  return my === token;
}
async function hear(prompt = '') {
  if (!voice.canRecognize()) { toast('This browser cannot listen. Tap an answer or type instead.', 'error'); return null; }
  const my = ++token;
  listening = true;
  drawView();
  drawPanel();
  const r = await voice.listen({ speechCode: langOf().speechCode, prompt, onInterim: (t) => { if (my === token) setView({ you: t ? `You: ${t}` : '' }); } });
  listening = false;
  if (!el) return null;
  drawView();
  drawPanel();
  if (my !== token) return null;
  if (r.text) return r.text;
  if (r.error) toast(r.error === 'not-allowed' ? 'The microphone is blocked. Allow it in the browser, or tap an answer.' : 'Could not listen just now. Tap an answer or type instead.', 'error');
  else if (r.silence) toast('Nothing was heard. Tap Speak to try again, or tap an answer.');
  return null;
}
async function speakThenListen(lines) {
  if (!(await speak(lines))) return;
  if (!(call || away)) return;
  const text = await hear(lines.length ? lines[lines.length - 1].text : '');
  if (text) answer(text, true);
}

// ---- show a medicine -------------------------------------------------------------------------
async function comparePack(btn, inCheckin = false, sendAnyway = false) {
  const text = inCheckin ? '' : typed.pack.trim();
  if (!isOnline()) {
    keep({ kind: 'question', text: text || 'Showed a medicine pack while there was no network', image: shot.image });
    done.pack = { kind: 'saved' };
    drawPanel();
    return null;
  }
  try {
    setView({ scanning: true });
    let r;
    try { r = await busy(btn, () => post('/api/lens/strip', { patientId: pid, image: shot.image, fixture: shot.fixture, text, sendAnyway: sendAnyway || undefined })); } finally { setView({ scanning: false }); }
    done.pack = { ...r, packKind: r.kind };
    typed.pack = '';
    // The photo has been dealt with: the panel goes back to offering the camera for the next one.
    // One nobody could read, or that is not a pack at all, stays so it can be sent or moved.
    if (!inCheckin && !r.retry && r.match !== 'wrong_kind') shot = null;
    setView({ lines: [{ text: r.match === 'matched' ? `${r.medicine.medicine} ${r.medicine.dose}` : '', en: r.match === 'wrong_kind' ? 'This is not a medicine pack.' : reportLine({ kind: 'strip', match: r.match, printed: r.printed, packs: (r.packs || []).length, expiry: r.expiryStatus === 'expired' ? 'expired' : null, medicine: r.medicine && `${r.medicine.medicine} ${r.medicine.dose}` }).text }] });
    await loadPack();
    if (el) { drawPanel(); drawSide(); }
    return r;
  } catch (err) { toast(netFail(err) ? 'The network dropped. Try again, or switch on Work with no network.' : err.message, 'error'); return null; }
}

// ---- send a prescription ---------------------------------------------------------------------
async function readSheet() {
  if (!isOnline()) {
    for (const image of shot.pages) keep({ kind: 'question', text: `A new prescription sheet for the nurse to check${shot.pages.length > 1 ? ` (page ${shot.pages.indexOf(image) + 1} of ${shot.pages.length})` : ''}`, image });
    done.sheet = { kind: 'saved' };
    shot = null;
    setView(idleView());
    drawPanel();
    return;
  }
  const mine = shot;
  sheetSteps = [];
  setView({ scanning: true });
  try {
    const r = await postStream('/api/prescriptions/scan/preview', { patientId: pid, images: mine.pages, fixture: mine.fixture, lang: pack.patient.lang, source: 'patient_scan' },
      (step) => { if (el && shot === mine) { sheetSteps.push(step); drawPanel(); } });
    if (el && shot === mine) setView({ scanning: false });
    if (!el || shot !== mine) return;
    sheetRead = { items: r.items || [], mode: r.mode, provider: r.provider, header: r.header || {}, warnings: r.warnings || [], problems: r.problems || [], sheetNotes: r.sheetNotes || null, kind: r.kind || 'prescription' };
  } catch (err) {
    if (!el || shot !== mine) return;
    toast(netFail(err) ? 'The network dropped while reading the sheet.' : err.message, 'error');
    shot = null;
    setView(idleView());
  }
  drawPanel();
  // The lines that were read come in one after another, once.
  const rows = el.querySelector('#ln-panel .ct-rxrows');
  if (rows && sheetRead) rows.classList.add('ct-arrive');
}
async function sendSheet(btn) {
  try {
    const r = await busy(btn, () => post('/api/prescriptions/scan', { patientId: pid, all: true, source: 'patient_scan', by: pack.patient.name, images: shot.pages, fixture: shot.fixture || undefined,
      items: sheetRead.items.length ? sheetRead.items : undefined, unread: !sheetRead.items.length || undefined, header: sheetRead.header, mode: sheetRead.mode, provider: sheetRead.provider, problems: sheetRead.problems, sheetNotes: sheetRead.sheetNotes }));
    done.sheet = { count: r.drafts.length, unread: !r.items.length, again: !!r.duplicate };
    shot = null;
    sheetRead = null;
    setView(idleView());
    await loadPack();
    if (el) { drawPanel(); drawSide(); }
  } catch (err) { toast(err.message, 'error'); }
}
// A photo taken on the wrong tile goes to the right one with no second photo.
function movePhoto(to) {
  const image = shot && shot.image;
  if (!image) return;
  const fixture = null;
  tab = to;
  done = {};
  sheetRead = null;
  shot = null;
  drawTabs();
  gotPhoto(image, fixture);
}

// ---- ask the nurse ---------------------------------------------------------------------------
async function sendQuestion(btn) {
  const text = typed.ask.trim();
  if (!text && !shot) { toast('Type or say what you want to ask first.', 'error'); return; }
  const event = { kind: 'question', text, image: shot ? shot.image : null };
  const alert = !!text && needsNurse(text);
  if (!isOnline()) {
    keep(event);
    done.ask = { kind: alert ? 'alert' : 'saved', saved: true };
  } else {
    try {
      const out = await busy(btn, () => post('/api/lens/sync', { patientId: pid, events: [{ ...event, id: eventId() }] }));
      const r = out.results[0] || {};
      done.ask = { kind: r.result === 'urgent' ? 'alert' : 'sent', photo: !!shot };
    } catch (err) { toast(netFail(err) ? 'The network dropped. Switch on Work with no network to keep it on this phone.' : err.message, 'error'); return; }
  }
  typed.ask = '';
  shot = null;
  stopCamera();
  setView(idleView());
  await loadPack();
  if (el) { drawPanel(); drawSide(); }
}

// ---- simulation ------------------------------------------------------------------------------
function drawSim() {
  const box = el && el.querySelector('#ln-simbar');
  if (!box) return;
  const btn = el.querySelector('#ln-sim');
  btn.disabled = !!sim && !sim.done;
  if (!sim) { paint(box, '', { fade: false }); return; }
  const finished = sim.done && !sim.halted && !sim.error;
  const [, text] = SIM_STEPS[Math.min(sim.step, SIM_STEPS.length - 1)];
  const steps = SIM_STEPS.map((x, n) => `<li class="${n < sim.step || finished ? 'is-done' : n === sim.step ? (sim.error ? 'is-failed' : 'is-now') : ''}"${n === sim.step && !sim.done ? ' aria-current="step"' : ''}>${n + 1}. ${esc(x[0])}</li>`).join('');
  const body = sim.error ? `<p><strong>The simulation stopped.</strong> ${esc(sim.error)}</p>`
    : sim.halted ? '<p><strong>Simulation stopped.</strong> What it made so far stays until the next run clears it.</p>'
    : finished ? '<p><strong>Simulation finished.</strong> Every step used the real screens and rules, on a made-up patient. The Nurse board now shows what the nurse would see.</p>'
      : `<p class="ct-simbar__where small muted" aria-hidden="true">Step ${Math.min(sim.step, SIM_STEPS.length - 1) + 1} of ${SIM_STEPS.length}: ${esc(SIM_STEPS[Math.min(sim.step, SIM_STEPS.length - 1)][0])}</p><p><strong>${esc(text)}</strong></p><p class="small" role="status">${sim.paused ? 'Paused.' : esc(sim.now || 'Starting.')}</p>${sim.asking ? simAnswers() : ''}`;
  const tools = sim.done || sim.error
    ? `<a class="ct-btn ct-btn--primary ct-btn--sm" href="#nurse?section=nb-f-title">Open the Nurse board</a><button class="ct-btn ct-btn--secondary ct-btn--sm" type="button" data-act="sim-again">Run again</button><button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="sim-close">Close</button>`
    : `<span class="small muted">It runs by itself</span><button class="ct-btn ct-btn--secondary ct-btn--sm" type="button" data-act="sim-pause">${sim.paused ? 'Resume' : 'Pause'}</button><button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="sim-stop">Stop</button>`;
  paint(box, `<div class="ct-simbar"><ol class="ct-steps ct-simbar__steps" aria-label="The steps of the simulation">${steps}</ol><div class="ct-simbar__text">${body}</div><div class="ct-simbar__tools">${tools}</div></div>`, { fade: false });
}

// The patient's turn in the simulation: the answers to tap, in the bar where they are always in view.
function simAnswers() {
  return `<div class="ct-simask" role="group" aria-label="Answer for the patient">
      <span class="ct-reading__line"><span class="ct-listen is-on" aria-hidden="true"><i></i><i></i><i></i><i></i></span><strong>Your turn. Say it, or tap:</strong></span>
      ${sim.options.map(([say, en]) => `<button class="ct-btn ct-btn--secondary ct-btn--sm" type="button" data-act="sim-say" data-say="${esc(say)}" data-en="${esc(en)}"><span lang="te">${esc(say)}</span><span class="small muted">${esc(en)}</span></button>`).join('')}
    </div>`;
}

async function startSim() {
  if (sim && !sim.done) return;
  if (!isOnline()) { toast('The simulation needs a network: it runs on the real screens.', 'error'); return; }
  token += 1;
  voice.stopSpeaking();
  voice.stopListening();
  stopCamera();
  call = null; away = null; done = {}; shot = null; sheetRead = null; tab = 'dose';
  // The simulation drives this screen through a small set of handles, and nothing else.
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => { const bar = el && el.querySelector('#ln-simbar'); if (bar) bar.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' }); }, 150);
  sim = runSimulation({
    alive: () => !!el,
    draw: () => { if (el) { drawTabs(); drawNet(); drawPanel(); drawSide(); drawSim(); } },
    setView,
    setPatient: async (id) => { pid = id; store(PID, id); await loadPatients(id); },
    reload: async () => { await loadPack(); if (el) drawSide(); },
    getPack: () => pack,
    // Care Taker's lines said out loud, and the patient's answer heard through the microphone.
    speak: (lines) => speak(lines),
    listen: async (prompt, ms) => {
      if (!voice.canRecognize()) return null;
      const my = ++token;
      listening = true;
      drawView();
      const r = await voice.listen({ speechCode: langOf().speechCode, prompt, silenceMs: ms, onInterim: (t) => { if (my === token) setView({ you: t ? `Heard so far: ${t}` : '' }); } });
      listening = false;
      if (el) drawView();
      return my === token && r && r.text ? r.text : null;
    },
    stopListening: () => { voice.stopListening(); listening = false; if (el) drawView(); },
    scanning: (on) => setView({ scanning: !!on }),
  });
}

// ---- events ----------------------------------------------------------------------------------
async function onClick(e) {
  const simBtn = e.target.closest('#ln-sim');
  if (simBtn) { startSim(); return; }
  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn && !sim) {
    if (call || away) { toast('Finish or end the check-in first.'); return; }
    tab = tabBtn.dataset.tab;
    token += 1;
    voice.stopListening();
    stopCamera();
    shot = null;
    sheetRead = null;
    docOpen = null;
    setView(idleView());
    drawTabs();
    if (tab === 'reports') await loadDocs();
    if (!el) return;
    drawPanel();
    // On a phone the panel sits below the tiles: it is brought into view, and focus goes to it.
    const panel = el.querySelector('#ln-panel');
    if (panel && panel.getBoundingClientRect().top > window.innerHeight * 0.6) panel.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    return;
  }
  const say = e.target.closest('[data-say]');
  if (say) { answer(say.dataset.say); return; }
  const sample = e.target.closest('[data-pack]');
  if (sample) { const x = SAMPLE_PACKS.find((s) => s.key === sample.dataset.pack); try { await busy(sample, async () => gotPhoto(await imageFromUrl(x.src), x.key)); } catch (err) { toast(err.message, 'error'); } return; }
  const sheet = e.target.closest('[data-sheet]');
  if (sheet) { const x = SAMPLE_SHEETS.find((s) => s.key === sheet.dataset.sheet); try { await busy(sheet, async () => { const pages = await Promise.all(x.pages.map((src) => imageFromUrl(src))); gotPhoto(pages[0], x.key, pages); }); } catch (err) { toast(err.message, 'error'); } return; }
  const report = e.target.closest('[data-report]');
  if (report) { keepReport({ fixture: report.dataset.report }); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'start') startCheckin();
  else if (act === 'end') stopCheckin();
  else if (act === 'speak') { const t = await hear(call ? call.turn.say.map((l) => l.text).join(' ') : ''); if (t) answer(t, true); }
  else if (act === 'speak-ask') { const t = await hear(); if (t) { typed.ask = t; drawPanel(); } }
  else if (act === 'camera') { await openCamera(); drawPanel(); }
  else if (act === 'choose') el.querySelector('#ln-file').click();
  else if (act === 'snap') gotPhoto(snap());
  else if (act === 'retake') { done[tab] = null; clearPhoto(); }
  else if (act === 'compare') comparePack(b);
  else if (act === 'send-pack') comparePack(b, false, true);
  else if (act === 'move-photo') movePhoto(b.dataset.to);
  else if (act === 'add-page') { shot.adding = true; el.querySelector('#ln-file').click(); }
  else if (act === 'choose-doc') el.querySelector('#ln-doc').click();
  else if (act === 'doc-open') {
    if (docOpen && docOpen.id === b.dataset.id) docOpen = null;
    else { try { const full = await busy(b, () => api(`/api/documents/${b.dataset.id}`)); docOpen = { id: full.id, rows: (full.read && full.read.results) || [] }; } catch (err) { toast(err.message, 'error'); } }
    drawPanel();
  }
  else if (act === 'send-sheet') sendSheet(b);
  else if (act === 'flush') { await flush(); drawAll(); }
  else if (act === 'show-pack') showPackInCheckin(b);
  else if (act === 'sim-pause') { sim.paused = !sim.paused; drawSim(); }
  else if (act === 'sim-say') { if (sim && sim.asking) sim.answer = { text: b.dataset.say, en: b.dataset.en, how: 'tapped' }; }
  else if (act === 'sim-stop') { sim.stopped = true; token += 1; voice.stopSpeaking(); voice.stopListening(); }
  else if (act === 'sim-again') { sim = null; startSim(); }
  else if (act === 'sim-close') { sim = null; setView(idleView()); await loadPatients(pid); if (el) drawAll(); }
}

// During the tablet question of a check-in the pack can be shown instead of described. A match
// is noted next to the answer: the patient still says yes or no themselves.
async function showPackInCheckin(btn) {
  if (!stream) { if (!(await openCamera())) { toast('Choose a photo of the pack instead.'); el.querySelector('#ln-file').click(); } else { btn.textContent = 'Take the photo of the pack'; } return; }
  shot = { image: snap(), fixture: null };
  stopCamera();
  setView({ kind: 'still', src: shot.image, fit: false, tag: 'Your photo' });
  await packInCheckin();
}
async function packInCheckin() {
  const r = await comparePack(null, true);
  shot = null;
  if (!r) return;
  done.dose = { packLine: reportLine({ kind: 'strip', match: r.match, printed: r.printed, medicine: r.medicine && `${r.medicine.medicine} ${r.medicine.dose}` }).text };
  // Anything but a match ends the check-in: the nurse already has the photo and will call.
  if (r.match !== 'matched') { await stopCheckin(); done.dose = { outcome: 'urgent' }; drawPanel(); return; }
  drawPanel();
}

async function onChange(e) {
  if (e.target.id === 'ln-patient') {
    if (call || away) { e.target.value = pid; toast('Finish or end the check-in first.'); return; }
    pid = e.target.value;
    store(PID, pid);
    done = {};
    shot = null;
    sheetRead = null;
    docs = [];
    docOpen = null;
    setView(idleView());
    if (tab === 'reports') await loadDocs();
    await loadPack();
    if (el) drawAll();
  } else if (e.target.id === 'ln-doc') {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { keepReport({ file: await fileToKeep(file), name: file.name }); } catch (err) { toast(err.message, 'error'); }
  } else if (e.target.id === 'ln-nonet') {
    noNet = e.target.checked;
    if (call && noNet) { toast('This check-in is live. End it to try the no-network path.'); }
    netChanged();
    drawPanel();
  } else if (e.target.id === 'ln-hands') {
    handsFree = e.target.checked;
  } else if (e.target.id === 'ln-file') {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    try {
      // On the prescription tile every photo picked is a page of the one sheet; elsewhere the first is used.
      const before = tab === 'sheet' && shot && shot.adding && !shot.fixture ? shot.pages : [];
      const room = tab === 'sheet' && !(call && call.stage === 'confirm') ? MAX_PAGES - before.length : 1;
      toast(files.length > 1 && room > 1 ? `Opening ${Math.min(files.length, room)} photos` : 'Opening the photo');
      const got = await photosFrom(files, { room });
      for (const why of got.failed) toast(why, 'error');
      if (!got.pages.length) return;
      if (files.length > room && tab !== 'sheet') toast('One photo at a time here: the first one is used.');
      if (got.left && tab === 'sheet') toast(`A sheet can have up to ${MAX_PAGES} pages: ${got.left} left out.`, 'error');
      const image = got.pages[got.pages.length - 1];
      if (call && call.stage === 'confirm') { shot = { image, fixture: null }; setView({ kind: 'still', src: image, fit: false, tag: 'Your photo' }); await packInCheckin(); }
      else gotPhoto(image, null, tab === 'sheet' ? [...before, ...got.pages] : null);
    } catch (err) { toast(err.message, 'error'); }
  } else if (e.target.matches('input[data-reminders]')) {
    const box = e.target;
    try {
      await post(`/api/prescriptions/${encodeURIComponent(box.dataset.reminders)}/reminders`, { on: box.checked, by: pack.patient.name });
      toast(box.checked ? 'Reminders on. You will be called at its times.' : 'Reminders off. It stays on your list.');
      if (box.checked) burst(box.closest('label'));
    } catch (err) { box.checked = !box.checked; toast(err.message, 'error'); }
    await loadPack();
    if (el) drawSide();
  }
}
function onInput(e) {
  const f = e.target.closest('[data-typed]');
  if (f) typed[f.dataset.typed] = f.value;
}
function onSubmit(e) {
  e.preventDefault();
  if (e.target.id === 'ln-say') answer(typed.say);
  else if (e.target.id === 'ln-ask') sendQuestion(e.target.querySelector('button[type="submit"]'));
}
