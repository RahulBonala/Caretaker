// Hospital desk: register a patient, record consent, enter the prescription (typed or dictated).
import { api, post, esc, icon, toast, busy, config, langTag, empty, skeleton, errorBox, SLOT_LABEL, twelve, clockParts, paint } from '../lib.js';
import * as voice from '../voice.js';

// Patients here are sample data: a made-up number is filled in, and a real call only ever rings
// the demo phone verified in Twilio (DEMO_CALL_TO), never this number.
// Filled in for a new patient: DESK_PHONE from the host's settings, or this sample number.
const SAMPLE_PHONE = '+91 90000 00099';

let el;
let cfg;
let loaded = false;
let failCount = 0;

export async function mount(root) {
  el = root;
  loaded = false;
  failCount = 0;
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

        <section class="ct-card">
          <div class="ct-card__head"><h2 class="ct-section-title">${icon('list')}Prescription</h2><p>Copy from the discharge sheet</p></div>
          <div class="ct-stack">
            <div class="ct-card ct-card--sunken ct-stack">
              <label class="ct-field" for="f-dictate"><span class="ct-field__label">Dictate</span>
                <span class="ct-field__help">Say or type: "Paracetamol 650, after breakfast and dinner, 5 days". Your words show as you speak; it stops when you stop, then fills the form.</span></label>
              <div class="ct-row">
                <input class="ct-input" id="f-dictate" autocomplete="off">
                <button class="ct-btn ct-btn--secondary" type="button" id="f-mic" aria-pressed="false">${icon('mic')}<span>Dictate</span><span class="ct-listen" aria-hidden="true"><i></i><i></i><i></i><i></i></span></button>
                <button class="ct-btn ct-btn--ghost" type="button" id="f-fill">Fill form</button>
                <button class="ct-btn ct-btn--ghost" type="button" id="f-scan-sample">Scan sample Rx</button>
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
  el.querySelector('#f-scan-sample').addEventListener('click', () => {
    const sample = el.querySelector('#f-dictate').value.trim() || 'Tab. Warfarin 5.0 mg after dinner for 14 days';
    el.querySelector('#f-dictate').value = sample;
    fillFrom(sample);
  });
  el.querySelector('#f-dictate').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fillFrom(e.target.value); } });
  el.querySelector('#f-mic').addEventListener('click', dictate);
  el.addEventListener('click', (e) => { if (e.target.closest('button[data-retry]')) refresh(); });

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
  const errors = {
    name: v('name') ? '' : 'Enter the patient full name',
    med: v('med') ? '' : 'Enter the medicine name from the discharge sheet',
    days: Number(v('days')) >= 1 ? '' : 'Enter the number of days (1 to 365)',
    slots: slots.length ? '' : 'Choose at least one meal slot',
    nurse: v('nurse') ? '' : 'Enter the name of the nurse recording consent',
  };
  Object.entries(errors).forEach(([k, m]) => setError(k, m));
  const firstBad = Object.keys(errors).find((k) => errors[k]);
  if (firstBad) { const i = form.querySelector(`#f-${firstBad}`) || form.querySelector('#f-slots input'); if (i) i.focus(); return; }

  const btn = form.querySelector('#f-save');
  try {
    await busy(btn, async () => {
      const p = await post('/api/patients', {
        name: v('name'), age: v('age'), lang: v('lang'), phone: v('phone'),
        phoneType: form.querySelector('input[name="phoneType"]:checked').value,
        family: { name: v('fname'), relation: v('frel'), phone: v('fphone') },
        shareWithFamily: form.querySelector('#f-share').checked,
        consent: { calls: form.querySelector('#f-c1').checked, stopInfo: form.querySelector('#f-c2').checked, recordedBy: v('nurse') },
      });
      await post('/api/prescriptions', { patientId: p.id, medicine: v('med'), dose: v('dose'), slots, days: Number(v('days')) });
      return p;
    });
    toast('Saved. Waiting for nurse verification.');
    form.reset();
    form.dispatchEvent(new Event('change'));
    el.querySelector('#f-dictate-note').textContent = '';
    renderCourse();
    refresh();
  } catch (err) { toast(err.message, 'error'); }
}
