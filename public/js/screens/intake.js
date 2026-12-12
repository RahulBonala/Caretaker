// Prescription upload on the hospital desk: read a photo or PDF (Sarvam), turn the text into a
// draft (OpenAI or Gemini, or simple rules with no key), then review and edit every medicine,
// time and reminder before saving. Saving makes a patient that waits for a nurse, like the desk form.
import { post, esc, icon, toast, busy, SLOT_LABEL, twelve } from '../lib.js';

let el;
let cfg;
let onSaved;
let draft = null;
const BLANK_LABEL = { medicine: 'name', timing: 'time', days: 'days', doseCount: 'how many' };
// Care tasks that are phone notifications only, never calls. The server enforces the same rule.
const NOTIFY_ONLY = /\b(sun\s?screen|sunblock|spf|moisturi[sz]\w*)\b/i;
const PRESETS = [
  ['Sunscreen', { times: ['09:00'] }],
  ['Moisturiser', { slots: ['breakfast', 'night'] }],
  ['Morning skincare', { times: ['07:30'] }],
  ['Night skincare', { slots: ['night'] }],
  ['Hair wash', { times: ['07:00'] }],
];

const newItem = (over = {}) => ({ medicine: '', strength: '', doseCount: null, slots: [], times: [], days: null, type: 'call', kind: 'medicine', relation: 'after', note: '', blank: [], ...over });

export function mountIntake(root, config, saved) {
  el = root;
  cfg = config;
  onSaved = saved;
  draft = null;
  const sarvam = cfg.keys.sarvam;
  const model = cfg.keys.openai || cfg.keys.gemini;
  el.innerHTML = `
  <section class="ct-card" aria-labelledby="up-title">
    <div class="ct-card__head"><h2 id="up-title" class="ct-section-title">${icon('list')}Upload a prescription</h2><p>A photo or PDF becomes a draft you check</p></div>
    <div class="ct-stack">
      ${sarvam ? '' : `<div class="ct-notice ct-notice--warn" role="status">${icon('info')}<p>Reading photos: key not set (SARVAM_API_KEY). Type or paste the prescription below.</p></div>`}
      <div class="ct-form-grid">
        <label class="ct-field"><span class="ct-field__label">Photo or PDF</span>
          <input class="ct-input" id="up-file" type="file" accept="application/pdf,image/png,image/jpeg" ${sarvam ? '' : 'disabled'}></label>
        <div class="ct-field"><span class="ct-field__label">Read it</span>
          <button class="ct-btn ct-btn--secondary" type="button" id="up-read" ${sarvam ? '' : 'disabled'}>${icon('compass')}<span>Read document</span></button></div>
      </div>
      <label class="ct-field" for="up-text"><span class="ct-field__label">Prescription text</span>
        <span class="ct-field__help">Filled from the document, or type it. Check it against the paper.</span></label>
      <textarea class="ct-input ct-input--area" id="up-text" autocomplete="off" spellcheck="false"></textarea>
      <div class="ct-row">
        <button class="ct-btn ct-btn--primary" type="button" id="up-draft">Make a draft</button>
        <button class="ct-btn ct-btn--ghost" type="button" id="up-manual">Fill in by hand</button>
      </div>
      <p class="small muted" id="up-note" aria-live="polite">${model ? '' : 'Draft from a model: key not set (OPENAI_API_KEY or GEMINI_API_KEY). Simple rules fill what they can.'}</p>
      <form id="up-review" class="ct-stack" novalidate hidden></form>
    </div>
  </section>`;
  el.querySelector('#up-read').addEventListener('click', readFile);
  el.querySelector('#up-draft').addEventListener('click', makeDraft);
  el.querySelector('#up-manual').addEventListener('click', () => { draft = { patientName: '', hospital: '', doctor: '', items: [newItem()] }; renderReview(); });
  const form = el.querySelector('#up-review');
  form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  form.addEventListener('click', onReviewClick);
  form.addEventListener('change', onReviewChange);
}

export function unmountIntake() { el = null; }

const note = (t) => { if (el) el.querySelector('#up-note').textContent = t; };

async function readFile(e) {
  const input = el.querySelector('#up-file');
  const file = input.files && input.files[0];
  if (!file) { note('Choose a photo or PDF first.'); return; }
  if (file.size > 4 * 1024 * 1024) { note('That file is over 4 MB. Take a smaller photo.'); return; }
  try {
    await busy(e.currentTarget, async () => {
      note('Reading the document. This can take up to a minute.');
      const res = await fetch(`/api/intake/read?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Could not read (${res.status})`);
      if (!el) return;
      el.querySelector('#up-text').value = data.text || '';
      note(data.text ? 'Read. Check the text, then make a draft.' : 'Nothing readable found. Type the prescription instead.');
    });
  } catch (err) { note(err.message); }
}

async function makeDraft(e) {
  const text = el.querySelector('#up-text').value;
  if (!text.trim()) { note('Add the prescription text first.'); return; }
  try {
    await busy(e.currentTarget, async () => {
      const r = await post('/api/intake/extract', { text });
      if (!el) return;
      draft = r.draft;
      if (!draft.items.length) draft.items.push(newItem());
      const blanks = draft.items.reduce((n, it) => n + (it.blank || []).length, 0);
      note(`${r.keyNotSet ? 'Model key not set: filled by simple rules. ' : r.error ? `Model failed (${r.error}): filled by simple rules. ` : ''}${blanks ? `${blanks} field${blanks > 1 ? 's' : ''} could not be read: fill them in.` : 'Check every line against the paper.'}`);
      renderReview();
    });
  } catch (err) { note(err.message); }
}

function field(label, control, extra = '') {
  return `<label class="ct-field ${extra}"><span class="ct-field__label">${esc(label)}</span>${control}</label>`;
}

function itemCard(it, i) {
  const locked = NOTIFY_ONLY.test(it.medicine);
  const blank = (k) => (it.blank || []).includes(k) ? ' aria-invalid="true"' : '';
  const slotBoxes = cfg.slots.map((s) => `<label class="ct-choice"><input type="checkbox" data-f="slot" value="${esc(s)}" ${it.slots.includes(s) ? 'checked' : ''}><span>${esc(SLOT_LABEL[s])}, ${esc(twelve(cfg.slotTimes[s]))}</span></label>`).join('');
  const missing = (it.blank || []).map((k) => BLANK_LABEL[k]).filter(Boolean);
  return `<fieldset class="ct-card ct-card--sunken ct-rx-item" data-i="${i}">
    <legend class="ct-rx-item__legend">${esc(it.medicine || `Item ${i + 1}`)}</legend>
    ${missing.length ? `<p class="ct-rx-item__blank small">${icon('alert')}Could not read: ${esc(missing.join(', '))}. Fill in from the paper.</p>` : ''}
    <div class="ct-form-grid">
      ${field('Medicine or task', `<input class="ct-input" data-f="medicine" value="${esc(it.medicine)}"${blank('medicine')} autocomplete="off">`)}
      ${field('Strength', `<input class="ct-input" data-f="strength" value="${esc(it.strength)}" placeholder="500 mg" autocomplete="off">`)}
      ${field('How many each time', `<input class="ct-input" data-f="doseCount" type="number" min="1" max="10" inputmode="numeric" value="${it.doseCount ?? ''}"${blank('doseCount')}>`)}
      ${field('Days', `<input class="ct-input" data-f="days" type="number" min="1" max="365" inputmode="numeric" value="${it.days ?? ''}"${blank('days')} placeholder="${it.type === 'notify' ? 'Every day' : ''}">`)}
      <fieldset class="ct-fieldset ct-span-2"><legend>When</legend><div class="ct-choices">${slotBoxes}</div></fieldset>
      ${field('Clock times', `<input class="ct-input" data-f="times" value="${esc(it.times.join(', '))}" placeholder="08:30, 21:00" autocomplete="off"${blank('timing')}>`, 'ct-span-2')}
      <fieldset class="ct-fieldset ct-span-2"><legend>Reminder</legend><div class="ct-choices">
        <label class="ct-choice"><input type="radio" name="type-${i}" data-f="type" value="call" ${it.type === 'call' ? 'checked' : ''} ${locked ? 'disabled' : ''}><span>Dose call</span></label>
        <label class="ct-choice"><input type="radio" name="type-${i}" data-f="type" value="notify" ${it.type === 'notify' ? 'checked' : ''}><span>Phone notification only</span></label>
      </div>${locked ? '<span class="ct-field__help">Sunscreen and moisturiser are notifications only, never calls.</span>' : ''}</fieldset>
    </div>
    <div class="ct-row"><button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="remove" data-i="${i}">Remove</button></div>
  </fieldset>`;
}

function renderReview() {
  if (!el || !draft) return;
  const form = el.querySelector('#up-review');
  form.hidden = false;
  const langs = cfg.langs.map((l) => `<option value="${esc(l.code)}">${esc(l.name)} (${esc(l.nativeName)})</option>`).join('');
  form.innerHTML = `
    <h3>Check and edit</h3>
    <p class="small muted">Nothing is called until a nurse verifies. Blank fields were not readable.</p>
    <div class="ct-form-grid">
      ${field('Full name', `<input class="ct-input" id="up-name" value="${esc(draft.patientName)}" autocomplete="off"${draft.patientName ? '' : ' aria-invalid="true"'}>`)}
      ${field('Age', '<input class="ct-input" id="up-age" type="number" min="0" max="120" inputmode="numeric">')}
      ${field('Call language', `<select class="ct-select" id="up-lang">${langs}</select>`)}
      ${field('Phone number', '<input class="ct-input" id="up-phone" type="tel" autocomplete="off" placeholder="+91">')}
      ${field('Hospital', `<input class="ct-input" id="up-hospital" value="${esc(draft.hospital)}" autocomplete="off">`)}
      ${field('Doctor', `<input class="ct-input" id="up-doctor" value="${esc(draft.doctor)}" autocomplete="off">`)}
      <fieldset class="ct-fieldset ct-span-2"><legend>Phone type</legend><div class="ct-choices">
        <label class="ct-choice"><input type="radio" name="up-phoneType" value="keypad" checked><span>Keypad phone</span></label>
        <label class="ct-choice"><input type="radio" name="up-phoneType" value="smart"><span>Smartphone</span></label></div></fieldset>
    </div>
    <div class="ct-stack" id="up-items">${draft.items.map(itemCard).join('')}</div>
    <div class="ct-row">
      <button class="ct-btn ct-btn--secondary" type="button" data-act="add">Add a medicine</button>
      <label class="ct-field ct-field--picker"><span class="ct-field__label">Personal routine</span>
        <select class="ct-select" id="up-preset">${PRESETS.map(([t]) => `<option>${esc(t)}</option>`).join('')}</select></label>
      <button class="ct-btn ct-btn--secondary" type="button" data-act="preset">Add routine</button>
    </div>
    <div class="ct-stack">
      <label class="ct-check"><input type="checkbox" id="up-c1"><span>Patient agreed to receive dose calls and reminders in their language</span></label>
      <label class="ct-check"><input type="checkbox" id="up-c2"><span>Patient knows they can stop calls at any time by saying "stop calls" or pressing 9</span></label>
      ${field('Recorded by', '<input class="ct-input" id="up-nurse" autocomplete="off" placeholder="Nurse name">')}
    </div>
    <div class="ct-row"><button class="ct-btn ct-btn--primary" type="submit" id="up-save">Save and send for verification</button></div>`;
}

// Reads the edited fields back into the draft, so a re-render keeps what was typed.
function collect() {
  const form = el.querySelector('#up-review');
  form.querySelectorAll('.ct-rx-item').forEach((box) => {
    const it = draft.items[Number(box.dataset.i)];
    const v = (f) => box.querySelector(`[data-f="${f}"]`).value.trim();
    it.medicine = v('medicine');
    it.strength = v('strength');
    it.doseCount = v('doseCount') ? Number(v('doseCount')) : null;
    it.days = v('days') ? Number(v('days')) : null;
    it.slots = [...box.querySelectorAll('[data-f="slot"]:checked')].map((x) => x.value);
    it.times = v('times').split(/[,\s]+/).filter(Boolean).map((t) => (/^\d:\d{2}$/.test(t) ? `0${t}` : t));
    const type = box.querySelector('[data-f="type"]:checked');
    it.type = NOTIFY_ONLY.test(it.medicine) ? 'notify' : (type ? type.value : 'call');
  });
}

function onReviewClick(e) {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  collect();
  const keep = { name: el.querySelector('#up-name').value, hospital: el.querySelector('#up-hospital').value, doctor: el.querySelector('#up-doctor').value };
  if (b.dataset.act === 'remove') draft.items.splice(Number(b.dataset.i), 1);
  if (b.dataset.act === 'add') draft.items.push(newItem());
  if (b.dataset.act === 'preset') {
    const name = el.querySelector('#up-preset').value;
    const preset = PRESETS.find(([t]) => t === name);
    draft.items.push(newItem({ medicine: name, type: 'notify', kind: 'routine', ...(preset ? preset[1] : {}) }));
  }
  draft.patientName = keep.name;
  draft.hospital = keep.hospital;
  draft.doctor = keep.doctor;
  renderReview();
}

function onReviewChange(e) {
  const box = e.target.closest('.ct-rx-item');
  if (box && e.target.dataset.f === 'medicine') {
    // Typing sunscreen or moisturiser switches the task to a notification.
    collect();
    const keep = [el.querySelector('#up-name').value, el.querySelector('#up-hospital').value, el.querySelector('#up-doctor').value];
    [draft.patientName, draft.hospital, draft.doctor] = keep;
    renderReview();
  }
}

async function save() {
  collect();
  const v = (id) => el.querySelector(`#${id}`).value.trim();
  const body = {
    patient: { name: v('up-name'), age: v('up-age'), lang: v('up-lang'), phone: v('up-phone'), hospital: v('up-hospital'), doctor: v('up-doctor'),
      phoneType: el.querySelector('input[name="up-phoneType"]:checked').value },
    consent: { calls: el.querySelector('#up-c1').checked, stopInfo: el.querySelector('#up-c2').checked, recordedBy: v('up-nurse') },
    items: draft.items,
  };
  try {
    const out = await busy(el.querySelector('#up-save'), () => post('/api/intake/save', body));
    toast(`Saved ${out.patient.name}. Waiting for nurse verification.`);
    draft = null;
    const form = el.querySelector('#up-review');
    form.hidden = true;
    form.innerHTML = '';
    el.querySelector('#up-text').value = '';
    note(`${out.prescriptions.length} dose call${out.prescriptions.length === 1 ? '' : 's'} and ${out.routines.length} phone reminder${out.routines.length === 1 ? '' : 's'} wait for a nurse.`);
    if (onSaved) onSaved();
  } catch (err) { toast(err.message, 'error'); }
}
