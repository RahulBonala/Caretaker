// Hospital desk: register a patient, record consent, enter the prescription (typed or dictated).
import { api, post, esc, icon, toast, busy, config, skeleton, errorBox, SLOT_LABEL, twelve, clockParts, paint, imageFromUrl, fileToKeep, MAX_PAGES, SAMPLE_SHEETS, SAMPLE_REPORTS, readBy, rxRow, sheetPages, sheetScore, warningList, hasStop, dateLong, onSheetClick, photosFrom, postStream, readSteps, readProgress, sheetFigure } from '../lib.js';
import { goNext, burst } from '../feedback.js';
import * as voice from '../voice.js';

// Patients here are sample data: a made-up number is filled in, and a real call only ever rings
// the demo phone verified in Twilio (DEMO_CALL_TO), never this number.
// Filled in for a new patient: DESK_PHONE from the host's settings, or this sample number.
const SAMPLE_PHONE = '+91 90000 00099';
// Under this age a parent or carer answers for the patient (the same figure as the server: see model.js).
const CARER_UNDER = 13;

let el;
let cfg;
let loaded = false;
let failCount = 0;
// A sheet that has been photographed and read, waiting to be saved with the patient:
// { pages, fixture, items, mode, provider, header, warnings, sheet, sheetNotes, greeting, problems, confirmed }.
let scan = null;
// Reports to keep with the patient, added once the patient is saved: [{ name, file } or { name, fixture }].
let reports = [];
// The patient made by a save that did not finish, so trying again does not make a second one.
let pendingPatient = null;
// A read in progress: the pages as they were picked, and each step of the read as it happens.
let reading = null;
// The patient whose details are being corrected (picked from the row of recent patients), or null
// while a new patient is being registered.
let editing = null;
let lastPatients = [];
let readSeq = 0;
// The call language a new patient starts with: the one this desk used last (kept in this
// browser), or else the newest patient's. Coming first in an alphabetical list is no reason to
// ring someone in Bengali. langPicked: the person at the desk has chosen one for this patient.
const DESK_LANG = 'ct-desk-lang';
let langPicked = false;
const lastLang = () => { try { return localStorage.getItem(DESK_LANG) || ''; } catch { return ''; } };
function startLang() {
  const sel = el && el.querySelector('#f-lang');
  if (!sel) return;
  const newest = lastPatients.length ? lastPatients[lastPatients.length - 1].lang : '';
  const want = [lastLang(), newest].find((code) => code && [...sel.options].some((o) => o.value === code));
  if (!want) return;
  // Marking the default can move the choice by itself, so what is shown is set again after it:
  // the starting language for a new patient, and no change for one being corrected or picked by hand.
  const shown = sel.value;
  const next = !editing && !langPicked ? want : shown;
  for (const o of sel.options) o.defaultSelected = o.value === want;
  if (sel.value !== next) sel.value = next;
  if (next !== shown) sel.form.dispatchEvent(new Event('change'));
}

export async function mount(root) {
  el = root;
  loaded = false;
  failCount = 0;
  scan = null;
  reports = [];
  pendingPatient = null;
  reading = null;
  editing = null;
  langPicked = false;
  el.innerHTML = `
  <div class="ct-stack--lg">
    <div class="ct-row ct-row--between">
      <div><h1>Hospital desk</h1><p class="muted">Register a patient going home with medicines. A nurse verifies before any call is made.</p></div>
      <span class="ct-tag" id="desk-storage-mode" hidden>Ephemeral demo mode</span>
    </div>
    <nav class="ct-recent" aria-label="Recent patients">
      <span class="ct-recent__label">Recent patients</span>
      <ul class="ct-recent__list" id="desk-recent" aria-busy="true"><li>${skeleton(1)}</li></ul>
    </nav>
    <div class="ct-grid">
      <form class="ct-col-12 ct-stack--lg" id="desk-form" novalidate>
        <section class="ct-card">
          <div class="ct-card__head"><h2 class="ct-section-title" id="f-patient-title">${icon('user')}<span>New patient</span></h2><p id="f-patient-hint">Pick a recent patient above to correct their details or add a sheet</p></div>
          <div class="ct-form-grid">
            ${field('name', 'Full name', '<input class="ct-input" id="f-name" name="name" required autocomplete="off">')}
            ${field('age', 'Age', '<input class="ct-input" id="f-age" name="age" type="number" min="0" max="120" inputmode="numeric">')}
            <p class="ct-field__help ct-span-2" id="f-carer" role="status" hidden>For a child, enter the phone of the parent or carer who gives the medicine, and name them under Family contact. They answer the calls for the child.</p>
            <div class="ct-field">
              <label class="ct-field__label" for="f-lang">Call language</label>
              <select class="ct-select" id="f-lang" name="lang" aria-describedby="f-lang-help"></select>
              <span class="ct-field__help" id="f-lang-help">The language the patient speaks. Calls also switch if they answer in another one.</span>
            </div>
            ${field('phone', 'Phone number', `<input class="ct-input" id="f-phone" name="phone" type="tel" autocomplete="off" value="${SAMPLE_PHONE}">`, 'Filled in for you. Real calls in this demo ring the one phone verified in Twilio.')}
            <fieldset class="ct-fieldset ct-span-2"><legend>Phone type</legend>
              <div class="ct-choices">
                <label class="ct-choice"><input type="radio" name="phoneType" value="keypad" checked><span>Keypad phone</span></label>
                <label class="ct-choice"><input type="radio" name="phoneType" value="smart"><span>Smartphone</span></label>
              </div></fieldset>
          </div>
        </section>

        <details class="ct-card ct-fold" id="f-family">
          <summary class="ct-fold__head"><h2 class="ct-section-title">${icon('user')}Family contact</h2><span class="ct-fold__hint" id="f-family-hint">Optional. Told if the patient cannot be reached</span></summary>
          <div class="ct-form-grid">
            ${field('fname', 'Name', '<input class="ct-input" id="f-fname" autocomplete="off">')}
            ${field('frel', 'Relation', '<input class="ct-input" id="f-frel" autocomplete="off" placeholder="Son, daughter, neighbour">')}
            ${field('fphone', 'Phone number', '<input class="ct-input" id="f-fphone" type="tel" autocomplete="off">', '', 'ct-span-2')}
            <label class="ct-check ct-span-2"><input type="checkbox" id="f-share"><span>Share with family: the family view shows this patient's dose record and words</span></label>
          </div>
        </details>

        <section class="ct-card" aria-labelledby="scan-title">
          <div class="ct-card__head"><h2 class="ct-section-title" id="scan-title">${icon('camera')}Scan the prescription</h2><p>A nurse checks every line before any call</p></div>
          <div class="ct-scan">
            <div class="ct-scan__actions">
              <button class="ct-btn ct-btn--primary" type="button" id="f-photo-btn">${icon('camera')}<span>Take or choose photos</span></button>
              <input class="ct-scan__file" id="f-photo" type="file" accept="image/*,.heic,.heif" multiple tabindex="-1" aria-hidden="true">
              <button class="ct-btn ct-btn--ghost" type="button" id="f-scan-clear" hidden>Remove the scan</button>
              <span class="small muted" id="f-scan-note" aria-live="polite"></span>
            </div>
            <details class="ct-samples" id="f-samples">
              <summary>Try a sample sheet (made up, for the demo)</summary>
              <ul class="ct-scan__samples">${SAMPLE_SHEETS.map((x) => `<li><button class="ct-sample" type="button" data-sample="${esc(x.key)}" aria-pressed="false"><img src="${esc(x.src)}" alt="" loading="lazy"><span><strong>${esc(x.label)}</strong><span>${esc(x.note)}</span></span></button></li>`).join('')}</ul>
            </details>
            <div id="f-scan-result" aria-live="polite"></div>
          </div>
        </section>

        <details class="ct-card ct-fold" id="f-reports">
          <summary class="ct-fold__head"><h2 class="ct-section-title">${icon('file')}Reports to keep</h2><span class="ct-fold__hint" id="f-reports-hint">Optional. Lab reports and other papers for the next doctor visit</span></summary>
          <div class="ct-scan">
            <div class="ct-scan__actions">
              <button class="ct-btn ct-btn--secondary" type="button" id="f-doc-btn">${icon('file')}Add a report (PDF or photo)</button>
              <input class="ct-scan__file" id="f-doc" type="file" accept="application/pdf,image/*" tabindex="-1" aria-hidden="true">
              ${SAMPLE_REPORTS.map((x) => `<button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-sample-report="${esc(x.key)}">Sample: ${esc(x.label)}</button>`).join('')}
            </div>
            <ul class="ct-list" id="f-doc-list" aria-live="polite"></ul>
            <p class="small muted">The file is kept as it is. The app reads the results off it and marks the ones outside the range printed on the report. It never says what a result means.</p>
          </div>
        </details>

        <section class="ct-card" id="f-manual">
          <div class="ct-card__head"><h2 class="ct-section-title">${icon('list')}Prescription</h2><p>Or copy one medicine by hand</p></div>
          <div class="ct-stack">
            <div class="ct-card ct-card--sunken ct-stack">
              <label class="ct-field" for="f-dictate"><span class="ct-field__label">Dictate</span>
                <span class="ct-field__help">Say or type: "Paracetamol 650, after breakfast and dinner, 5 days". Your words show as you speak; it stops when you stop, then fills the form.</span></label>
              <div class="ct-row">
                <input class="ct-input" id="f-dictate" autocomplete="off">
                <button class="ct-btn ct-btn--secondary" type="button" id="f-mic" aria-pressed="false">${icon('mic')}<span>Dictate</span><span class="ct-listen" aria-hidden="true"><i></i><i></i><i></i><i></i></span></button>
                <button class="ct-btn ct-btn--ghost" type="button" id="f-fill">Fill form</button>
              </div>
              <p class="small muted" id="f-dictate-note" aria-live="polite"></p>
              <div id="f-vision-alert" aria-live="polite"></div>
            </div>
            <div class="ct-form-grid">
              ${field('med', 'Medicine', '<input class="ct-input" id="f-med" autocomplete="off">')}
              ${field('dose', 'Dose', '<input class="ct-input" id="f-dose" autocomplete="off" placeholder="650 mg">')}
              <fieldset class="ct-fieldset ct-span-2"><legend>Meal slots</legend><div class="ct-choices" id="f-slots"></div>
                <span class="ct-field__error" id="err-slots"></span></fieldset>
              ${field('days', 'Days', '<input class="ct-input" id="f-days" type="number" min="1" max="365" inputmode="numeric">')}
            </div>
            <div class="ct-course" id="f-course" aria-live="polite"></div>
          </div>
        </section>

        <section class="ct-card">
          <div class="ct-card__head"><h2 class="ct-section-title">${icon('shield')}Consent</h2><p>Both are needed before a nurse can verify</p></div>
          <div class="ct-stack">
            <label class="ct-check"><input type="checkbox" id="f-c1"><span id="f-c1-text">Patient agreed to receive dose calls in their language</span></label>
            <label class="ct-check"><input type="checkbox" id="f-c2"><span>Patient knows they can stop calls at any time by saying "stop calls" or pressing 9</span></label>
            ${field('nurse', 'Recorded by', '<input class="ct-input" id="f-nurse" autocomplete="off" placeholder="Nurse name">')}
          </div>
        </section>

        <div class="ct-actionbar">
          <span class="small muted" id="f-save-help" role="status">Tick both consent boxes to save</span>
          <button class="ct-btn ct-btn--primary" type="submit" id="f-save" disabled>Save and send for verification</button>
        </div>
      </form>
    </div>
  </div>`;

  const form = el.querySelector('#desk-form');
  const updateConsent = () => {
    const l = cfg && cfg.langs.find((x) => x.code === form.querySelector('#f-lang').value);
    el.querySelector('#f-c1-text').textContent = `Patient agreed to receive dose calls in ${l ? l.name : 'their language'}`;
    const ok = form.querySelector('#f-c1').checked && form.querySelector('#f-c2').checked;
    form.querySelector('#f-save').disabled = !ok;
    el.querySelector('#f-save-help').textContent = ok ? 'A nurse checks it on the Nurse board' : 'Tick both consent boxes to save';
  };
  form.addEventListener('change', updateConsent);
  // The course preview follows the medicine, dose, meal slots and days as they are filled in.
  form.addEventListener('change', (e) => { if (e.target.closest('#f-med, #f-dose, #f-days, #f-slots')) renderCourse(); });
  form.addEventListener('input', (e) => { if (e.target.closest('#f-days')) renderCourse(); });
  form.addEventListener('submit', (e) => { e.preventDefault(); save(form); });
  el.querySelector('#f-fill').addEventListener('click', () => fillFrom(el.querySelector('#f-dictate').value));
  el.querySelector('#f-photo-btn').addEventListener('click', () => el.querySelector('#f-photo').click());
  el.querySelector('#f-photo').addEventListener('change', async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (files.length) await addPhotos(files);
  });
  // The row of recent patients: one tap opens a patient to correct, the first pill starts a new one.
  el.querySelector('#desk-recent').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-patient]');
    if (!b) return;
    openPatient(b.dataset.patient ? lastPatients.find((x) => x.id === b.dataset.patient) : null);
  });
  el.querySelector('#f-scan-clear').addEventListener('click', () => { scan = null; reading = null; renderScan(); });
  el.querySelector('.ct-scan__samples').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-sample]');
    if (!b) return;
    const sheet = SAMPLE_SHEETS.find((x) => x.key === b.dataset.sample);
    try { await busy(b, async () => readSheet({ pages: await Promise.all(sheet.pages.map((src) => imageFromUrl(src))), fixture: sheet.key })); } catch (err) { toast(err.message, 'error'); }
  });
  const result = el.querySelector('#f-scan-result');
  result.addEventListener('click', (e) => {
    if (onSheetClick(e)) return;
    const drop = e.target.closest('button[data-drop-page]');
    if (drop && scan) { const pages = scan.pages.filter((_, n) => n !== Number(drop.dataset.dropPage)); if (pages.length) readSheet({ pages }); else { scan = null; renderScan(); } return; }
    const use = e.target.closest('button[data-use-name]');
    if (use && scan) {
      form.querySelector('#f-name').value = scan.header.patientName;
      if (!form.querySelector('#f-age').value && /^\d{1,3}$/.test(scan.header.age || '')) { form.querySelector('#f-age').value = scan.header.age; form.querySelector('#f-age').dispatchEvent(new Event('input', { bubbles: true })); }
      recheck();
    }
  });
  result.addEventListener('change', (e) => {
    if (!scan) return;
    if (e.target.matches('[data-ack-sheet]')) { scan.confirmed = e.target.checked; return; }
    const f = e.target.closest('[data-head]');
    if (!f) return;
    scan.header = { ...scan.header, [f.dataset.head]: f.value.trim(), ...(f.dataset.head === 'hospital' ? { hospitalLatin: f.value.trim() } : {}) };
    recheck();
  });
  // The name is checked against the sheet, and the greeting is said in the call language: both follow the form.
  for (const id of ['#f-name', '#f-lang']) form.querySelector(id).addEventListener('change', () => { if (scan) recheck(); });
  form.querySelector('#f-lang').addEventListener('change', () => { langPicked = true; });
  // A young child does not answer a dose call: the form says whose phone and name it needs.
  const carerHint = () => { const age = Number(form.querySelector('#f-age').value); form.querySelector('#f-carer').hidden = !(age > 0 && age < CARER_UNDER); };
  form.querySelector('#f-age').addEventListener('input', carerHint);
  form.addEventListener('reset', () => setTimeout(carerHint));
  el.querySelector('#f-doc-btn').addEventListener('click', () => el.querySelector('#f-doc').click());
  el.querySelector('#f-doc').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (reports.length >= 5) { toast('Add up to 5 reports here. More can be added later from the Nurse board.', 'error'); return; }
    try { reports.push({ name: file.name, file: await fileToKeep(file) }); renderReports(); } catch (err) { toast(err.message, 'error'); }
  });
  el.querySelector('#f-reports').addEventListener('click', (e) => {
    const sample = e.target.closest('button[data-sample-report]');
    if (sample) { const x = SAMPLE_REPORTS.find((r) => r.key === sample.dataset.sampleReport); if (!reports.some((r) => r.fixture === x.key)) reports.push({ name: `Sample: ${x.label}`, fixture: x.key }); renderReports(); return; }
    const drop = e.target.closest('button[data-drop-report]');
    if (drop) { reports.splice(Number(drop.dataset.dropReport), 1); renderReports(); }
  });
  el.querySelector('#f-dictate').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fillFrom(e.target.value); } });
  el.querySelector('#f-mic').addEventListener('click', dictate);
  el.addEventListener('click', (e) => { if (e.target.closest('button[data-retry]')) refresh(); });
  renderScan();

  cfg = await config();
  if (!el) return;
  const modeTag = el.querySelector('#desk-storage-mode');
  if (modeTag && cfg.storage && cfg.storage.ephemeral) modeTag.hidden = false;
  const phone = el.querySelector('#f-phone');
  if (cfg.deskPhone && phone.value === SAMPLE_PHONE) { phone.defaultValue = cfg.deskPhone; phone.value = cfg.deskPhone; }
  el.querySelector('#f-lang').innerHTML = cfg.langs.map((l) => `<option value="${esc(l.code)}">${esc(l.name)} (${esc(l.nativeName)})${l.reviewed ? '' : ', under review'}</option>`).join('');
  el.querySelector('#f-slots').innerHTML = cfg.slots.map((s) => `<label class="ct-choice"><input type="checkbox" name="slots" value="${esc(s)}"><span>${esc(SLOT_LABEL[s])}, ${esc(twelve(cfg.slotTimes[s]))}</span></label>`).join('');
  startLang();
  updateConsent();
  refresh();
}

function field(id, label, control, help = '', extra = '') {
  const withDesc = control.replace('<input ', `<input aria-describedby="err-${id}" `);
  return `<label class="ct-field ${extra}"><span class="ct-field__label">${esc(label)}</span>${withDesc}${help ? `<span class="ct-field__help">${esc(help)}</span>` : ''}<span class="ct-field__error" id="err-${id}" role="alert"></span></label>`;
}

export async function refresh() {
  if (!el) return;
  const list = el.querySelector('#desk-recent');
  if (!list) return;
  try {
    if (!cfg) cfg = await config();
    const patients = await api('/api/patients');
    if (!el) return;
    failCount = 0;
    const firstLoad = !loaded;
    loaded = true;
    list.removeAttribute('aria-busy');
    if (firstLoad) list.classList.add('ct-loaded-fade');
    lastPatients = patients;
    if (firstLoad) startLang();
    // One pill for each recent patient, the newest first: who they are and where their sheet stands.
    const pill = (p) => {
      const st = !p.verified ? ['later', 'clock', 'Awaiting nurse'] : p.callsStopped ? ['stopped', 'stop', 'Calls stopped'] : ['taken', 'check', 'Verified'];
      return `<li><button class="ct-pill${editing && editing.id === p.id ? ' is-on' : ''}" type="button" data-patient="${esc(p.id)}" aria-pressed="${!!editing && editing.id === p.id}">
        <span class="ct-pill__name">${esc(p.name)}</span><span class="ct-status ct-status--${st[0]}">${icon(st[1])}${st[2]}</span></button></li>`;
    };
    paint(list, `<li><button class="ct-pill${editing ? '' : ' is-on'}" type="button" data-patient="" aria-pressed="${!editing}">${icon('user')}<span class="ct-pill__name">New patient</span></button></li>`
      + [...patients].reverse().slice(0, 12).map(pill).join(''), { fade: false });
  } catch (err) {
    failCount += 1;
    if (!loaded && el && failCount >= 3) {
      list.removeAttribute('aria-busy');
      paint(list, `<li>${errorBox()}</li>`);
    } else if (failCount >= 3) {
      toast('Could not load. Check your connection.', 'error');
    }
  }
}

// ---- scan: read a photo of the sheet. Nothing is saved until the form is saved, and nothing is
// called until a nurse has checked each medicine against the photo on the Nurse board.
const SCAN_HINT = 'Lay the sheet flat in good light. Pick every page of the sheet at once, or add them one by one. JPG, PNG, HEIC and other photos all work.';
const WRONG = { lab_report: 'This looks like a lab report, not a prescription. Add it under Reports to keep, below.', medicine_pack: 'This looks like a medicine pack, not a prescription. Photograph the prescription sheet.', other: 'This does not look like a prescription sheet. Take the photo again, or enter the medicine by hand below.' };
const previewBody = () => ({ lang: el.querySelector('#f-lang').value, patientName: el.querySelector('#f-name').value.trim() });
const keepRead = (r, more) => ({ items: r.items || [], mode: r.mode, provider: r.provider, header: r.header || {}, warnings: r.warnings || [], sheet: r.sheet, sheetNotes: r.sheetNotes || null,
  greeting: r.greeting || null, problems: r.problems || [], kind: r.kind || 'prescription', ...more });

// A recent patient opened at the desk: their details fill the form to be corrected, and a sheet
// scanned now is added to them. null goes back to a new patient.
function openPatient(p) {
  const form = el.querySelector('#desk-form');
  editing = p || null;
  pendingPatient = null;
  langPicked = false;
  form.reset();
  const set = (id, v) => { form.querySelector(`#f-${id}`).value = v ?? ''; };
  if (p) {
    set('name', p.name); set('age', p.age || ''); set('lang', p.lang); set('phone', p.phone || '');
    const type = form.querySelector(`input[name="phoneType"][value="${p.phoneType === 'smart' ? 'smart' : 'keypad'}"]`);
    if (type) type.checked = true;
    const f = p.family || {};
    set('fname', f.name); set('frel', f.relation); set('fphone', f.phone);
    form.querySelector('#f-share').checked = !!p.shareWithFamily;
    const c = p.consent || {};
    form.querySelector('#f-c1').checked = !!c.calls;
    form.querySelector('#f-c2').checked = !!c.stopInfo;
    set('nurse', c.recordedBy || '');
  }
  el.querySelector('#f-family').open = !!(p && p.family && (p.family.name || p.family.phone));
  el.querySelector('#f-patient-title span').textContent = p ? `Correcting ${p.name}` : 'New patient';
  el.querySelector('#f-patient-hint').textContent = p ? 'Change what is wrong, or scan another sheet for this patient, then save' : 'Pick a recent patient above to correct their details or add a sheet';
  el.querySelector('#f-save').textContent = p ? 'Save the changes' : 'Save and send for verification';
  form.dispatchEvent(new Event('change'));
  form.querySelector('#f-age').dispatchEvent(new Event('input', { bubbles: true }));
  refresh();
  form.querySelector('#f-name').focus();
}

// Photos picked in one go become the pages of one sheet, in the order they were picked. Each is
// shown the moment it is ready; the read starts once all of them are in. A photo added while a
// sheet is on screen is its next page, and a sample sheet is replaced.
async function addPhotos(files) {
  const before = reading ? reading.pages : scan && !scan.fixture ? scan.pages : [];
  const room = MAX_PAGES - before.length;
  if (room <= 0) { toast(`A sheet can have up to ${MAX_PAGES} pages.`, 'error'); return; }
  const mine = (reading = { id: String(readSeq += 1), pages: [...before], steps: [], opening: Math.min(files.length, room) });
  scan = null;
  renderScan();
  const got = await photosFrom(files, { room, onPage: (page) => { if (reading === mine) { mine.pages.push(page); mine.opening -= 1; renderScan(); } } });
  if (!el || reading !== mine) return;
  mine.opening = 0;
  for (const why of got.failed) toast(why, 'error');
  if (got.left) toast(`A sheet can have up to ${MAX_PAGES} pages: ${got.left} ${got.left === 1 ? 'photo was' : 'photos were'} left out.`, 'error');
  if (!mine.pages.length) { reading = null; renderScan(); return; }
  await readSheet({ pages: mine.pages });
}
async function readSheet({ pages, fixture = null }) {
  // The same frame carries on from the photos being opened to the read itself.
  const mine = (reading = { id: reading && reading.pages === pages ? reading.id : String(readSeq += 1), pages, steps: [], opening: 0, fixture });
  renderScan();
  try {
    const r = await postStream('/api/prescriptions/scan/preview', { images: pages, fixture, ...previewBody() }, (step) => { if (reading === mine) { mine.steps.push(step); renderReading(); } });
    if (!el || reading !== mine) return;
    reading = null;
    scan = keepRead(r, { pages, fixture, confirmed: false, fresh: true });
    renderScan();
  } catch (err) {
    if (!el || reading !== mine) return;
    reading = null;
    renderScan();
    el.querySelector('#f-scan-note').textContent = `Could not read the sheet: ${err.message} You can enter the medicine by hand below.`;
  }
}
// While a sheet is being read: its pages on one side (several as one pile), what is happening to
// them on the other. The frame is built once for a read and then only the part that changed is
// drawn again, so the photo and the band moving down it are not restarted by each step.
function renderReading() {
  const box = el.querySelector('#f-scan-result');
  if (!box || !reading) return;
  if (!box.firstElementChild || box.firstElementChild.dataset.read !== reading.id) {
    box.innerHTML = `<div class="ct-rxread ct-rxread--reading" aria-busy="true" data-read="${esc(reading.id)}">
      <div class="ct-stack" data-read-pages></div>
      <div class="ct-stack ct-reading">
        <p class="ct-reading__title"><span class="ct-spinner" aria-hidden="true"></span><strong data-read-title></strong></p>
        <div class="ct-progress-steps ct-progress-steps--live" data-p="0" role="progressbar" aria-label="How far the read has come" aria-valuemin="0" aria-valuemax="4" aria-valuenow="0"><span class="ct-progress-steps__fill"></span></div>
        <div data-read-steps></div>
        <p class="small muted" data-read-note></p>
      </div></div>`;
  }
  const n = reading.pages.length + reading.opening;
  const waiting = Array.from({ length: reading.opening }, () => `<div class="ct-sheet ct-sheet--opening" aria-hidden="true"><span class="ct-spinner"></span></div>`).join('');
  const pages = reading.pages.map((src, i) => sheetFigure(src, `Photo of the prescription sheet${n > 1 ? `, page ${i + 1} of ${n}` : ''}`, n > 1 ? `Page ${i + 1} of ${n}` : 'Being read now')).join('');
  paint(box.querySelector('[data-read-pages]'), n > 1 ? `<div class="ct-pile">${pages}${waiting}</div><p class="small muted">${n} pages, read together as one sheet.</p>` : `${pages}${waiting}`, { fade: false });
  box.querySelector('[data-read-title]').textContent = reading.opening ? `Opening ${reading.opening === 1 ? 'the photo' : `${reading.opening} photos`}` : `Reading ${n === 1 ? 'the sheet' : `${n} pages as one sheet`}`;
  const bar = box.querySelector('.ct-progress-steps');
  const at = String(readProgress(reading.steps));
  if (bar.dataset.p !== at) { bar.dataset.p = at; bar.setAttribute('aria-valuenow', at); }
  paint(box.querySelector('[data-read-steps]'), reading.opening ? '' : readSteps(reading.steps), { fade: false });
  box.querySelector('[data-read-note]').textContent = reading.fixture ? 'A sample sheet: its reading was written out by hand.' : 'This can take up to half a minute. The lines appear here when the readers have answered, each with a score.';
}
// The sheet is checked again, with no new reading, when the name or the letterhead is changed here:
// the same lines go back and the server answers with the greeting and the whole-sheet checks.
async function recheck() {
  if (!scan) return;
  const mine = scan;
  try {
    const r = await post('/api/prescriptions/scan/preview', { images: mine.pages, items: mine.items, header: mine.header, mode: mine.mode, provider: mine.provider, problems: mine.problems, sheetNotes: mine.sheetNotes, ...previewBody() });
    if (!el || scan !== mine) return;
    scan = { ...mine, header: { ...r.header, doctors: mine.header.doctors || r.header.doctors }, warnings: r.warnings || [], greeting: r.greeting || null, confirmed: mine.confirmed && hasStop(r.warnings) };
    renderScan();
  } catch (err) { toast(err.message, 'error'); }
}

function letterhead() {
  const h = scan.header || {};
  const many = (h.doctors || []).length > 1;
  const doctor = many
    ? `<select class="ct-select" id="f-h-doctor" data-head="doctor"><option value="">Choose who wrote this sheet</option>${h.doctors.map((d) => `<option value="${esc(d)}" ${d === h.doctor ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>`
    : `<input class="ct-input" id="f-h-doctor" data-head="doctor" value="${esc(h.doctor || '')}" autocomplete="off" placeholder="Not read from the sheet">`;
  const g = scan.greeting;
  const said = g ? `<div class="ct-greeting">${icon('phone')}<div><p class="small muted">Each call about these medicines begins:</p><p lang="${esc(g.lang)}"><strong>${esc(g.text)}</strong></p>${g.en && g.en !== g.text ? `<p class="small muted" lang="en">${esc(g.en)}</p>` : ''}</div></div>` : '';
  const facts = [h.date ? `Dated ${dateLong(h.date)}` : '', h.validDays ? `valid for ${h.validDays} days` : '', h.patientName ? `written for ${h.patientName}${h.age ? `, ${h.age}` : ''}` : ''].filter(Boolean).join(', ');
  const useName = h.patientName && !el.querySelector('#f-name').value.trim() ? `<button class="ct-btn ct-btn--secondary ct-btn--sm" type="button" data-use-name>Use this name for the patient</button>` : '';
  return `<div class="ct-letterhead">
      <p class="ct-letterhead__title">From the top of the sheet</p>
      <div class="ct-form-grid">
        <label class="ct-field"><span class="ct-field__label">Hospital or clinic</span><input class="ct-input" id="f-h-hospital" data-head="hospital" value="${esc(h.hospital || '')}" autocomplete="off" placeholder="Not read from the sheet"></label>
        <label class="ct-field"><span class="ct-field__label">Doctor</span>${doctor}</label>
      </div>
      ${facts ? `<p class="small">${esc(facts.charAt(0).toUpperCase() + facts.slice(1))}. ${useName}</p>` : ''}
      ${said}
    </div>`;
}

function renderScan() {
  const box = el.querySelector('#f-scan-result');
  const note = el.querySelector('#f-scan-note');
  const manual = el.querySelector('#f-manual');
  const more = !!scan && !scan.fixture && scan.pages.length < MAX_PAGES;
  el.querySelector('#f-scan-clear').hidden = !scan && !reading;
  el.querySelector('#f-photo-btn span').textContent = reading ? 'Reading' : !scan || scan.fixture ? 'Take or choose photos' : more ? `Add page ${scan.pages.length + 1}` : 'All 4 pages added';
  el.querySelector('#f-photo-btn').disabled = !!reading || (!!scan && !scan.fixture && !more);
  el.querySelectorAll('.ct-sample').forEach((b) => b.setAttribute('aria-pressed', String(!!scan && scan.fixture === b.dataset.sample)));
  if (reading) { manual.hidden = true; note.textContent = ''; renderReading(); return; }
  if (!scan) { box.innerHTML = ''; manual.hidden = false; note.textContent = SCAN_HINT; return; }
  const named = scan.items.filter((i) => i.drug_name);
  if (!named.length) {
    // Nothing to save: say what the photo seems to be, keep the form open for typing.
    note.textContent = scan.kind !== 'prescription' ? WRONG[scan.kind] || WRONG.other
      : `No medicine could be read from this photo${scan.warnings.length ? `: ${scan.warnings.map((w) => w.text).join(' ')}` : '. Take it again in better light, or enter it by hand below.'}`;
    scan = null;
    box.innerHTML = '';
    manual.hidden = false;
    el.querySelector('#f-scan-clear').hidden = true;
    el.querySelector('#f-photo-btn span').textContent = 'Take or choose photos';
    el.querySelector('#f-photo-btn').disabled = false;
    return;
  }
  manual.hidden = true;
  const timed = named.filter((i) => i.schedule === 'timed');
  const putOn = named.filter((i) => i.schedule === 'applied');
  const noCalls = named.length - timed.length - putOn.length;
  const doubts = timed.filter((i) => i.band !== 'clear' || i.high_risk_flag).length;
  note.textContent = `${readBy(scan.mode, scan.provider)}. Check it against the photo.`;
  const pageTools = !scan.fixture && scan.pages.length > 1 ? `<p class="ct-row small">${scan.pages.map((_, n) => `<button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-drop-page="${n}">Remove page ${n + 1}</button>`).join('')}</p>` : '';
  const parts = [timed.length ? `${timed.length} ${timed.length === 1 ? 'medicine' : 'medicines'} with set times` : '',
    putOn.length ? `${putOn.length} put on the skin or hair, with reminders if the patient wants them` : '', noCalls ? `${noCalls} with no calls` : ''].filter(Boolean);
  const what = timed.length || putOn.length
    ? `<strong>${parts[0]}</strong>${parts.slice(1).map((x) => `, ${x}`).join('')}. Saving sends them to the Nurse board as drafts. No call is made until a nurse confirms.`
    : `<strong>${noCalls} ${noCalls === 1 ? 'medicine' : 'medicines'}, none with set times.</strong> Nothing on this sheet gets a dose call. Saving keeps the list for the patient to see.`;
  // A sheet that has just been read arrives: the pile opens into its pages and the lines come in
  // one after another. Drawn again later (a tick, a corrected name), it is simply there.
  const fresh = !!scan.fresh;
  scan.fresh = false;
  box.innerHTML = `<div class="ct-rxread">
      <div class="ct-stack">${sheetPages(scan.pages, 'Photo of the prescription sheet', 'Deleted once a nurse has checked every line', { opened: fresh })}${pageTools}</div>
      <div class="ct-stack">
        ${scan.mode === 'fixture' ? `<div class="ct-notice ct-notice--warn">${icon('info')}<p class="small"><strong>Sample reading.</strong> ${scan.fixture ? 'This is what the sample sheet says, written out by hand.' : 'No reader key is set on this server, so this is a sample and not what your photo says. Enter the medicines by hand, or set a key.'}</p></div>` : ''}
        ${letterhead()}
        ${warningList(scan.warnings, { ack: 'data-ack-sheet', acked: scan.confirmed, ackText: 'I have checked: this is the right sheet for this patient' })}
        ${sheetScore(scan.sheet)}
        <p>${what}</p>
        ${doubts ? `<div class="ct-notice ct-notice--warn">${icon('question')}<p class="small"><strong>${doubts} ${doubts === 1 ? 'line needs' : 'lines need'} a second look.</strong> The nurse will be asked to tick ${doubts === 1 ? 'it' : 'each one'} as checked against the photo.</p></div>` : ''}
        <ul class="ct-rxrows${fresh ? ' ct-arrive' : ''}">${scan.items.map(rxRow).join('')}</ul>
      </div></div>`;
}

function renderReports() {
  const list = el.querySelector('#f-doc-list');
  list.innerHTML = reports.map((r, n) => `<li><span>${icon('file')} ${esc(r.name)}<br><span class="small muted">${r.fixture ? 'Sample report' : 'Added when the patient is saved'}</span></span><button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-drop-report="${n}" aria-label="Remove ${esc(r.name)}">Remove</button></li>`).join('');
}

export function unmount() { if (dictation) dictation.stop(); voice.stopListening(); el = null; }

// ---- course preview: how much to take and when the course ends, as the prescription says.
// It restates what was entered (no advice), with the days appearing one after another.
const MAX_DAY_CHIPS = 10;
const shortDate = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const addDays = (date, n) => {
  const t = new Date(`${date}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const sentence = (t) => t.charAt(0).toUpperCase() + t.slice(1);

function renderCourse() {
  const box = el && el.querySelector('#f-course');
  if (!box || !cfg) return;
  const days = Math.round(Number(el.querySelector('#f-days').value));
  const slots = cfg.slots.filter((s) => el.querySelector(`#f-slots input[value="${s}"]`).checked);
  if (!(days >= 1 && days <= 365) || !slots.length) { box.innerHTML = ''; box.dataset.key = ''; return; }
  const med = el.querySelector('#f-med').value.trim() || 'the medicine';
  const dose = el.querySelector('#f-dose').value.trim();
  // The course starts today, or tomorrow when today's last chosen dose time has passed (as on verify).
  const now = clockParts();
  const today = now.date || new Date().toISOString().slice(0, 10);
  const lastSlot = slots[slots.length - 1];
  const start = now.time && cfg.slotTimes[lastSlot] < now.time ? addDays(today, 1) : today;
  const end = addDays(start, days - 1);
  const key = `${days}|${slots.join(',')}`;
  const shown = days <= MAX_DAY_CHIPS ? [...Array(days).keys()] : [0, 1, 2, 3, 4, 5, 6, 'gap', days - 1];
  const dots = slots.map((s) => `<span class="ct-course__dot" title="${esc(SLOT_LABEL[s])}"></span>`).join('');
  const chips = shown.map((d) => (d === 'gap'
    ? `<li class="ct-course__gap" aria-hidden="true">${days - 8} more days</li>`
    : `<li class="ct-course__day${d === days - 1 ? ' ct-course__day--last' : ''}"><span class="ct-course__label">${d === days - 1 ? `${icon('stop')}Last day` : `Day ${d + 1}`}</span><span class="ct-course__dots">${dots}</span><span class="ct-course__date">${esc(shortDate(addDays(start, d)))}</span></li>`)).join('');
  const html = `
    <p class="ct-course__amount">${esc(dose ? `${dose} of ${med}` : med)}, each time</p>
    <p class="ct-course__when">${icon('calendar')}<span>${esc(sentence(andList(slots.map((s) => SLOT_LABEL[s].toLowerCase()))))}: ${slots.length === 1 ? 'once' : `${slots.length} times`} a day for ${days} ${days === 1 ? 'day' : 'days'}, ${slots.length * days} doses in all.</span></p>
    <ol class="ct-course__days" aria-label="Course days">${chips}</ol>
    <p class="ct-course__end">${icon('flag')}<span>Last dose ${esc(shortDate(end))}, ${esc(SLOT_LABEL[lastSlot].toLowerCase())}. The course then ends, as prescribed.</span></p>`;
  // The days animate in again only when the course itself changes, not on every keystroke.
  if (box.dataset.key !== key) { box.dataset.key = key; box.innerHTML = html; }
  else {
    const t = document.createElement('div');
    t.innerHTML = html;
    box.querySelector('.ct-course__amount').replaceWith(t.querySelector('.ct-course__amount'));
    box.querySelector('.ct-course__end').replaceWith(t.querySelector('.ct-course__end'));
  }
}

async function fillFrom(text) {
  const note = el.querySelector('#f-dictate-note');
  const alertBox = el.querySelector('#f-vision-alert');
  if (!text || !text.trim()) { note.textContent = 'Say or type the prescription first.'; return; }
  const r = await post('/api/parse-rx', { text });
  const filled = [];
  if (r.medicine) { el.querySelector('#f-med').value = r.medicine; filled.push('medicine'); }
  if (r.dose) { el.querySelector('#f-dose').value = r.dose; filled.push('dose'); }
  if (r.days) { el.querySelector('#f-days').value = r.days; filled.push('days'); }
  if (r.slots.length) {
    el.querySelectorAll('#f-slots input').forEach((i) => { i.checked = r.slots.includes(i.value); });
    filled.push('meal slots');
  }
  const vItem = r.vision || {};
  const highRisk = Boolean(vItem.high_risk_flag || /\b(warfarin|acitrom|insulin|heparin|methotrexate|digoxin|lithium|morphine|tramadol)\b/i.test(text) || /\b\d+\.0\s*mg\b/i.test(text));
  const riskReason = vItem.high_risk_reason || 'Requires nurse verification before any dose calls are scheduled.';
  if (alertBox) {
    alertBox.innerHTML = highRisk
      ? `<div class="ct-notice ct-notice--warn">${icon('alert')}<p class="small"><strong>High-risk medication flagged:</strong> ${esc(riskReason)}</p></div>`
      : '';
  }
  note.textContent = filled.length ? `Filled ${filled.join(', ')} from "${text}". Please check before saving.` : `Could not read "${text}". Fill the form by hand.`;
  renderCourse();
}

// Dictation: the words go into the box as they are spoken; it stops once the speaker stops (or on
// a second tap), and then the form fills itself from what was said.
let dictation = null;
async function dictate() {
  const btn = el.querySelector('#f-mic');
  const note = el.querySelector('#f-dictate-note');
  if (dictation) { dictation.stop(); return; }
  if (!voice.canRecognize()) { note.textContent = 'Dictation needs Chrome. Type the prescription instead.'; return; }
  const box = el.querySelector('#f-dictate');
  box.value = '';
  btn.querySelector('span').textContent = 'Stop';
  btn.setAttribute('aria-pressed', 'true');
  btn.classList.add('is-listening');
  note.textContent = 'Listening. Say the medicine, dose, meal times and days. It stops when you stop speaking.';
  dictation = voice.dictate({ speechCode: 'en-IN', onText: (t) => { if (el) box.value = t; } });
  const r = await dictation.done;
  dictation = null;
  if (!el) return;
  btn.querySelector('span').textContent = 'Dictate';
  btn.setAttribute('aria-pressed', 'false');
  btn.classList.remove('is-listening');
  if (r.text) { box.value = r.text; fillFrom(r.text); }
  else if (r.error) note.textContent = r.error === 'not-allowed' ? 'Microphone is blocked. Allow it in Chrome, or type instead.' : `Dictation stopped (${r.error}). Type instead.`;
  else note.textContent = 'Nothing heard. Try again or type.';
}

function setError(id, msg) {
  const e = el.querySelector(`#err-${id}`);
  if (e) e.innerHTML = msg ? `${icon('alert')}${esc(msg)}` : '';
  const input = el.querySelector(`#f-${id}`);
  if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
}

async function save(form) {
  const v = (id) => form.querySelector(`#f-${id}`).value.trim();
  const slots = [...form.querySelectorAll('#f-slots input:checked')].map((i) => i.value);
  // A patient being corrected needs no medicine typed: their details alone can be saved.
  const typed = !scan && !(editing && !v('med'));
  const errors = {
    name: v('name') ? '' : 'Enter the patient full name',
    med: !typed || v('med') ? '' : 'Enter the medicine name from the prescription',
    days: !typed || Number(v('days')) >= 1 ? '' : 'Enter the number of days (1 to 365)',
    slots: !typed || slots.length ? '' : 'Choose at least one meal slot',
    nurse: v('nurse') ? '' : 'Enter the name of the nurse recording consent',
  };
  Object.entries(errors).forEach(([k, m]) => setError(k, m));
  const firstBad = Object.keys(errors).find((k) => errors[k]);
  if (firstBad) { const i = form.querySelector(`#f-${firstBad}`) || form.querySelector('#f-slots input'); if (i) i.focus(); return; }
  if (scan && hasStop(scan.warnings) && !scan.confirmed) {
    toast('Tick the box under the warning to say this is the right sheet, or remove the scan.', 'error');
    const tick = el.querySelector('[data-ack-sheet]');
    if (tick) tick.focus();
    return;
  }

  const btn = form.querySelector('#f-save');
  const timed = scan ? scan.items.filter((i) => i.drug_name && ['timed', 'applied'].includes(i.schedule)).length : 1;
  try {
    const done = await busy(btn, async () => {
      // A patient made by an earlier try is used again, so trying again never makes a second one.
      // The sheet is safe to send again too: the server keeps the same photo once while it waits.
      const details = { name: v('name'), age: v('age'), lang: v('lang'), phone: v('phone'), phoneType: form.querySelector('input[name="phoneType"]:checked').value,
        family: { name: v('fname'), relation: v('frel'), phone: v('fphone') }, shareWithFamily: form.querySelector('#f-share').checked };
      const p = editing ? await api(`/api/patients/${encodeURIComponent(editing.id)}`, { method: 'PATCH', body: details }) : pendingPatient || await post('/api/patients', {
        name: v('name'), age: v('age'), lang: v('lang'), phone: v('phone'),
        phoneType: form.querySelector('input[name="phoneType"]:checked').value,
        family: { name: v('fname'), relation: v('frel'), phone: v('fphone') },
        shareWithFamily: form.querySelector('#f-share').checked,
        consent: { calls: form.querySelector('#f-c1').checked, stopInfo: form.querySelector('#f-c2').checked, recordedBy: v('nurse') },
      });
      pendingPatient = p;
      let saved = null;
      if (scan) saved = await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', by: v('nurse'), images: scan.pages, fixture: scan.fixture || undefined, items: scan.items, header: scan.header, mode: scan.mode, provider: scan.provider,
        problems: scan.problems, sheetNotes: scan.sheetNotes, confirmed: scan.confirmed });
      else if (typed) await post('/api/prescriptions', { patientId: p.id, medicine: v('med'), dose: v('dose'), slots, days: Number(v('days')) });
      // Reports are kept one by one: one that fails is named, and the rest are still kept.
      const lost = [];
      for (const r of reports) {
        try { await post('/api/documents', { patientId: p.id, source: 'desk', by: v('nurse'), name: r.name, file: r.file, fixture: r.fixture }); } catch (err) { lost.push(`${r.name}: ${err.message}`); }
      }
      return { lost, patientId: p.id, toCheck: !!(saved && (saved.drafts || []).length) || typed };
    });
    const failed = done.lost;
    // A new registration sets it; correcting an older patient's details does not.
    if (!editing) { try { localStorage.setItem(DESK_LANG, v('lang')); } catch { /* no storage here: the next patient starts from the newest one's language */ } }
    toast(!scan && !typed ? 'Saved.' : scan ? (timed ? 'Saved. Opening the Nurse board to check the sheet.' : 'Saved. Nothing on this sheet gets a dose call.') : 'Saved. Opening the Nurse board.');
    if (failed.length) toast(`Could not keep ${failed.length === 1 ? 'a report' : `${failed.length} reports`}. ${failed[0]}`, 'error');
    scan = null;
    reports = [];
    pendingPatient = null;
    editing = null;
    // The next step is the nurse's: her board opens at this patient, and goes on to the phone
    // once she has confirmed (see nurse.js).
    if (done.toCheck) { burst(btn); goNext(`#nurse?patient=${encodeURIComponent(done.patientId)}&then=phone`); return; }
    el.querySelector('#f-patient-title span').textContent = 'New patient';
    el.querySelector('#f-save').textContent = 'Save and send for verification';
    renderScan();
    renderReports();
    form.reset();
    langPicked = false;
    startLang();
    form.dispatchEvent(new Event('change'));
    el.querySelector('#f-dictate-note').textContent = '';
    renderCourse();
    refresh();
  } catch (err) { toast(err.message, 'error'); }
}
