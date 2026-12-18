// Hospital desk: register a patient, record consent, enter the prescription (typed or dictated).
import { api, post, esc, icon, toast, busy, config, langTag, empty, skeleton, errorBox, SLOT_LABEL, twelve, clockParts, paint, shrinkImage, imageFromUrl, fileToKeep, MAX_PAGES,
  SAMPLE_SHEETS, SAMPLE_REPORTS, readBy, rxRow, sheetPages, sheetScore, warningList, hasStop, dateLong, onSheetClick } from '../lib.js';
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

export async function mount(root) {
  el = root;
  loaded = false;
  failCount = 0;
  scan = null;
  reports = [];
  pendingPatient = null;
  el.innerHTML = `
  <div class="ct-stack--lg">
    <div class="ct-row ct-row--between">
      <div><h1>Hospital desk</h1><p class="muted">Register a patient going home with medicines. A nurse verifies before any call is made.</p></div>
      <span class="ct-tag" id="desk-storage-mode" hidden>Ephemeral demo mode</span>
    </div>
    <div class="ct-grid">
      <form class="ct-col-8 ct-stack--lg" id="desk-form" novalidate>
        <section class="ct-card">
          <div class="ct-card__head"><h2 class="ct-section-title">${icon('user')}Patient</h2></div>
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

        <section class="ct-card">
          <div class="ct-card__head"><h2 class="ct-section-title">${icon('user')}Family contact</h2><p>Told if the patient cannot be reached</p></div>
          <div class="ct-form-grid">
            ${field('fname', 'Name', '<input class="ct-input" id="f-fname" autocomplete="off">')}
            ${field('frel', 'Relation', '<input class="ct-input" id="f-frel" autocomplete="off" placeholder="Son, daughter, neighbour">')}
            ${field('fphone', 'Phone number', '<input class="ct-input" id="f-fphone" type="tel" autocomplete="off">', '', 'ct-span-2')}
            <label class="ct-check ct-span-2"><input type="checkbox" id="f-share"><span>Share with family: the family view shows this patient's dose record and words</span></label>
          </div>
        </section>

        <section class="ct-card" aria-labelledby="scan-title">
          <div class="ct-card__head"><h2 class="ct-section-title" id="scan-title">${icon('camera')}Scan the prescription</h2><p>A nurse checks every line before any call</p></div>
          <div class="ct-scan">
            <div class="ct-scan__actions">
              <button class="ct-btn ct-btn--primary" type="button" id="f-photo-btn">${icon('camera')}<span>Take or choose a photo</span></button>
              <input class="ct-scan__file" id="f-photo" type="file" accept="image/*" capture="environment" tabindex="-1" aria-hidden="true">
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

        <section class="ct-card" aria-labelledby="docs-title">
          <div class="ct-card__head"><h2 class="ct-section-title" id="docs-title">${icon('file')}Reports to keep</h2><p>Optional: lab reports and other papers for the next doctor visit</p></div>
          <div class="ct-scan">
            <div class="ct-scan__actions">
              <button class="ct-btn ct-btn--secondary" type="button" id="f-doc-btn">${icon('file')}Add a report (PDF or photo)</button>
              <input class="ct-scan__file" id="f-doc" type="file" accept="application/pdf,image/*" tabindex="-1" aria-hidden="true">
              ${SAMPLE_REPORTS.map((x) => `<button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-sample-report="${esc(x.key)}">Sample: ${esc(x.label)}</button>`).join('')}
            </div>
            <ul class="ct-list" id="f-doc-list" aria-live="polite"></ul>
            <p class="small muted">The file is kept as it is. The app reads the results off it and marks the ones outside the range printed on the report. It never says what a result means.</p>
          </div>
        </section>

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

        <div class="ct-row">
          <button class="ct-btn ct-btn--primary" type="submit" id="f-save" disabled>Save and send for verification</button>
          <span class="small muted" id="f-save-help">Tick both consent boxes to save</span>
        </div>
      </form>

      <aside class="ct-col-4">
        <section class="ct-card">
          <div class="ct-card__head"><h2>Recent patients</h2></div>
          <ul class="ct-list" id="desk-recent" aria-busy="true"><li>${skeleton(3)}</li></ul>
        </section>
      </aside>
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
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    // A photo added to a sheet already on screen is its next page; a sample sheet is replaced.
    const before = scan && !scan.fixture ? scan.pages : [];
    if (before.length >= MAX_PAGES) { toast(`A sheet can have up to ${MAX_PAGES} pages.`, 'error'); return; }
    try { await readSheet({ pages: [...before, await shrinkImage(file, before.length ? 1000 : 1100, before.length ? 0.58 : 0.62)] }); } catch (err) { toast(err.message, 'error'); }
  });
  el.querySelector('#f-scan-clear').addEventListener('click', () => { scan = null; renderScan(); });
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
  el.querySelector('#docs-title').closest('section').addEventListener('click', (e) => {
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
    paint(list, patients.length ? [...patients].reverse().slice(0, 8).map((p) => {
      const l = cfg.langs.find((x) => x.code === p.lang);
      const st = !p.verified ? '<span class="ct-status ct-status--later">' + icon('clock') + 'Awaiting nurse</span>'
        : p.callsStopped ? '<span class="ct-status ct-status--stopped">' + icon('stop') + 'Calls stopped</span>'
          : '<span class="ct-status ct-status--taken">' + icon('check') + 'Verified</span>';
      return `<li><span><strong>${esc(p.name)}</strong><br><span class="small muted">${esc(l ? l.name : p.lang)}${p.prescriptions[0] ? `, ${esc(p.prescriptions[0].medicine)}` : ''}</span> ${langTag(l)}</span>${st}</li>`;
    }).join('') : `<li>${empty('No patients yet.', 'user')}</li>`);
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
const SCAN_HINT = 'Lay the sheet flat in good light. A sheet with more pages: add each page.';
const WRONG = { lab_report: 'This looks like a lab report, not a prescription. Add it under Reports to keep, below.', medicine_pack: 'This looks like a medicine pack, not a prescription. Photograph the prescription sheet.', other: 'This does not look like a prescription sheet. Take the photo again, or enter the medicine by hand below.' };
const previewBody = () => ({ lang: el.querySelector('#f-lang').value, patientName: el.querySelector('#f-name').value.trim() });
const keepRead = (r, more) => ({ items: r.items || [], mode: r.mode, provider: r.provider, header: r.header || {}, warnings: r.warnings || [], sheet: r.sheet, sheetNotes: r.sheetNotes || null,
  greeting: r.greeting || null, problems: r.problems || [], kind: r.kind || 'prescription', ...more });

async function readSheet({ pages, fixture = null }) {
  const note = el.querySelector('#f-scan-note');
  note.textContent = `Reading ${pages.length === 1 ? 'the sheet' : `${pages.length} pages`}. This can take up to half a minute.`;
  try {
    const r = await post('/api/prescriptions/scan/preview', { images: pages, fixture, ...previewBody() });
    if (!el) return;
    scan = keepRead(r, { pages, fixture, confirmed: false });
    renderScan();
  } catch (err) {
    if (el) note.textContent = `Could not read the sheet: ${err.message} You can enter the medicine by hand below.`;
  }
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
  el.querySelector('#f-scan-clear').hidden = !scan;
  el.querySelector('#f-photo-btn span').textContent = !scan || scan.fixture ? 'Take or choose a photo' : more ? `Add page ${scan.pages.length + 1}` : 'All 4 pages added';
  el.querySelector('#f-photo-btn').disabled = !!scan && !scan.fixture && !more;
  el.querySelectorAll('.ct-sample').forEach((b) => b.setAttribute('aria-pressed', String(!!scan && scan.fixture === b.dataset.sample)));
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
    el.querySelector('#f-photo-btn span').textContent = 'Take or choose a photo';
    el.querySelector('#f-photo-btn').disabled = false;
    return;
  }
  manual.hidden = true;
  const timed = named.filter((i) => i.schedule === 'timed');
  const noCalls = named.length - timed.length;
  const doubts = timed.filter((i) => i.band !== 'clear' || i.high_risk_flag).length;
  note.textContent = `${readBy(scan.mode, scan.provider)}. Check it against the photo.`;
  const pageTools = !scan.fixture && scan.pages.length > 1 ? `<p class="ct-row small">${scan.pages.map((_, n) => `<button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-drop-page="${n}">Remove page ${n + 1}</button>`).join('')}</p>` : '';
  const what = timed.length
    ? `<strong>${timed.length} ${timed.length === 1 ? 'medicine' : 'medicines'} with set times</strong>${noCalls ? `, ${noCalls} with no calls` : ''}. Saving sends ${timed.length === 1 ? 'it' : 'them'} to the Nurse board as drafts. No call is made until a nurse confirms each one.`
    : `<strong>${noCalls} ${noCalls === 1 ? 'medicine' : 'medicines'}, none with set times.</strong> Nothing on this sheet gets a dose call. Saving keeps the list for the patient to see.`;
  box.innerHTML = `<div class="ct-rxread">
      <div class="ct-stack">${sheetPages(scan.pages, 'Photo of the prescription sheet', 'Deleted once a nurse has checked every line')}${pageTools}</div>
      <div class="ct-stack">
        ${scan.mode === 'fixture' ? `<div class="ct-notice ct-notice--warn">${icon('info')}<p class="small"><strong>Sample reading.</strong> ${scan.fixture ? 'This is what the sample sheet says, written out by hand.' : 'No reader key is set on this server, so this is a sample and not what your photo says. Enter the medicines by hand, or set a key.'}</p></div>` : ''}
        ${letterhead()}
        ${warningList(scan.warnings, { ack: 'data-ack-sheet', acked: scan.confirmed, ackText: 'I have checked: this is the right sheet for this patient' })}
        ${sheetScore(scan.sheet)}
        <p>${what}</p>
        ${doubts ? `<div class="ct-notice ct-notice--warn">${icon('question')}<p class="small"><strong>${doubts} ${doubts === 1 ? 'line needs' : 'lines need'} a second look.</strong> The nurse will be asked to tick ${doubts === 1 ? 'it' : 'each one'} as checked against the photo.</p></div>` : ''}
        <ul class="ct-rxrows">${scan.items.map(rxRow).join('')}</ul>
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
  const typed = !scan;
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
  const timed = scan ? scan.items.filter((i) => i.drug_name && i.schedule === 'timed').length : 1;
  try {
    const failed = await busy(btn, async () => {
      // A patient made by an earlier try is used again, so trying again never makes a second one.
      // The sheet is safe to send again too: the server keeps the same photo once while it waits.
      const p = pendingPatient || await post('/api/patients', {
        name: v('name'), age: v('age'), lang: v('lang'), phone: v('phone'),
        phoneType: form.querySelector('input[name="phoneType"]:checked').value,
        family: { name: v('fname'), relation: v('frel'), phone: v('fphone') },
        shareWithFamily: form.querySelector('#f-share').checked,
        consent: { calls: form.querySelector('#f-c1').checked, stopInfo: form.querySelector('#f-c2').checked, recordedBy: v('nurse') },
      });
      pendingPatient = p;
      if (scan) await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', by: v('nurse'), images: scan.pages, fixture: scan.fixture || undefined, items: scan.items, header: scan.header, mode: scan.mode, provider: scan.provider,
        problems: scan.problems, sheetNotes: scan.sheetNotes, confirmed: scan.confirmed });
      else await post('/api/prescriptions', { patientId: p.id, medicine: v('med'), dose: v('dose'), slots, days: Number(v('days')) });
      // Reports are kept one by one: one that fails is named, and the rest are still kept.
      const lost = [];
      for (const r of reports) {
        try { await post('/api/documents', { patientId: p.id, source: 'desk', by: v('nurse'), name: r.name, file: r.file, fixture: r.fixture }); } catch (err) { lost.push(`${r.name}: ${err.message}`); }
      }
      return lost;
    });
    toast(scan ? (timed ? 'Saved. The sheet is on the Nurse board to be checked.' : 'Saved. Nothing on this sheet gets a dose call.') : 'Saved. Waiting for nurse verification.');
    if (failed.length) toast(`Could not keep ${failed.length === 1 ? 'a report' : `${failed.length} reports`}. ${failed[0]}`, 'error');
    scan = null;
    reports = [];
    pendingPatient = null;
    renderScan();
    renderReports();
    form.reset();
    form.dispatchEvent(new Event('change'));
    el.querySelector('#f-dictate-note').textContent = '';
    renderCourse();
    refresh();
  } catch (err) { toast(err.message, 'error'); }
}
