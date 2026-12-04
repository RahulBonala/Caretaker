// Study settings (#study): hidden admin page, not linked from the site, locked behind the
// STUDY_PASSWORD set on the server. Sets each participant's tone (warm or neutral) and initiative
// (care team or patient chooses call times), and lists the condition recorded on each call.
// Participants appear by pseudonymous ID only. The password is kept for this browser tab only.
import { api, esc, icon, toast, empty, skeleton, errorBox, when } from '../lib.js';

let el = null;
let data = null;
const PASS_KEY = 'ct.study.pass';
const pass = () => sessionStorage.getItem(PASS_KEY) || '';
const studyApi = (path, opts = {}) => api(path, { ...opts, headers: { 'x-study-password': pass() } });

const TONE = { warm: 'Warm', neutral: 'Neutral' };
const INITIATIVE = { agent: 'Care team sets call times', patient: 'Patient chooses call times' };

export async function mount(root) {
  el = root;
  if (!pass()) { lockScreen(); return; }
  try { data = await studyApi('/api/study'); } catch (err) {
    if (err.status === 401 || err.status === 503) { sessionStorage.removeItem(PASS_KEY); lockScreen(err); return; }
  }
  if (!el) return;
  el.innerHTML = `
  <div class="ct-stack--lg">
    <div><h1>Study settings</h1><p class="muted">Per-participant conditions for the trust study. Every call records the condition in force when it started.</p></div>
    <p class="ct-notice ct-notice--warn">${icon('lock')}<span><strong>Hidden admin page, password protected.</strong> Participants appear by pseudonymous ID only. A real study needs ethics approval first.</span></p>
    <p><button type="button" class="ct-btn ct-btn--ghost ct-btn--sm" data-lock>${icon('lock')}Lock this page</button></p>
    <section class="ct-card" aria-labelledby="st-p-title">
      <div class="ct-card__head"><h2 id="st-p-title" class="ct-section-title">${icon('users')}Participants</h2><p>Changes apply from the next call</p></div>
      <div class="ct-table-wrap"><table class="ct-table">
        <thead><tr><th scope="col">Participant</th><th scope="col">Tone</th><th scope="col">Initiative</th></tr></thead>
        <tbody id="st-participants" aria-busy="true"><tr><td colspan="3">${skeleton(3)}</td></tr></tbody></table></div>
      <p class="small muted">Neutral tone swaps the thank-you, take-care and call-back lines for plain versions. Safety lines are the same in both.</p>
    </section>
    <section class="ct-card" aria-labelledby="st-c-title">
      <div class="ct-card__head"><h2 id="st-c-title" class="ct-section-title">${icon('list')}Condition logged on each call</h2><p>Latest 100 calls</p></div>
      <div class="ct-table-wrap"><table class="ct-table">
        <thead><tr><th scope="col">Started</th><th scope="col">Participant</th><th scope="col">Who started it</th><th scope="col">Tone</th><th scope="col">Initiative</th><th scope="col">Outcome</th></tr></thead>
        <tbody id="st-calls" aria-busy="true"><tr><td colspan="6">${skeleton(3)}</td></tr></tbody></table></div>
    </section>
  </div>`;
  el.addEventListener('change', onChange);
  el.querySelector('[data-lock]').addEventListener('click', () => { sessionStorage.removeItem(PASS_KEY); lockScreen(); });
  await load(true);
}

function lockScreen(err) {
  data = null;
  const unset = err && err.status === 503;
  el.innerHTML = `
  <div class="ct-stack--lg">
    <div><h1>Study settings</h1><p class="muted">For the study team only.</p></div>
    ${unset ? `<p class="ct-notice ct-notice--warn">${icon('lock')}<span><strong>STUDY_PASSWORD not set.</strong> The page stays locked until the server has a study password.</span></p>`
    : `<form class="ct-card ct-stack" data-unlock>
      <label class="ct-field"><span>Study password</span><input class="ct-input" type="password" name="pw" autocomplete="current-password" required></label>
      ${err && err.status === 401 ? `<p class="ct-field__error" role="alert">That password is not right. Try again.</p>` : ''}
      <div><button type="submit" class="ct-btn ct-btn--primary">${icon('lock')}Unlock</button></div>
    </form>`}
  </div>`;
  const form = el.querySelector('[data-unlock]');
  if (!form) return;
  form.querySelector('input').focus();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    sessionStorage.setItem(PASS_KEY, form.elements.pw.value);
    mount(el);
  });
}

export function unmount() { el = null; }

export async function refresh() { if (data) await load(false); }

async function load(withParticipants) {
  if (!el) return;
  try {
    data = await studyApi('/api/study');
    if (!el) return;
    if (withParticipants) renderParticipants();
    renderCalls();
  } catch {
    if (withParticipants && el) {
      el.querySelector('#st-participants').innerHTML = `<tr><td colspan="3">${errorBox()}</td></tr>`;
      el.querySelector('#st-calls').innerHTML = `<tr><td colspan="6">${errorBox()}</td></tr>`;
    }
  }
}

const select = (field, id, options, current, label) => `<label class="ct-field"><span class="visually-hidden">${esc(label)}</span>
  <select class="ct-select" data-field="${field}" data-id="${esc(id)}">${Object.entries(options).map(([k, t]) => `<option value="${k}" ${k === current ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;

function renderParticipants() {
  const body = el.querySelector('#st-participants');
  body.removeAttribute('aria-busy');
  body.innerHTML = data.participants.length ? data.participants.map((p) => `<tr>
    <td data-label="Participant"><strong>${esc(p.participantId || 'No ID')}</strong><br><span class="small muted tabular">${esc(p.pseudoId)}</span></td>
    <td data-label="Tone">${select('tone', p.pseudoId, TONE, p.tone, `Tone for ${p.participantId || p.pseudoId}`)}</td>
    <td data-label="Initiative">${select('initiative', p.pseudoId, INITIATIVE, p.initiative, `Initiative for ${p.participantId || p.pseudoId}`)}</td></tr>`).join('')
    : `<tr><td colspan="3">${empty('No participants yet.', 'user')}</td></tr>`;
}

function renderCalls() {
  const body = el.querySelector('#st-calls');
  body.removeAttribute('aria-busy');
  const idOf = new Map(data.participants.map((p) => [p.pseudoId, p.participantId || p.pseudoId]));
  body.innerHTML = data.calls.length ? data.calls.map((c) => `<tr>
    <td data-label="Started" class="tabular">${when(c.startedAt)}</td>
    <td data-label="Participant">${esc(idOf.get(c.pseudoId) || c.pseudoId)}</td>
    <td data-label="Who started it">${c.initiatedBy === 'patient' ? 'Patient called in' : 'Caretaker called'}</td>
    <td data-label="Tone">${c.condition ? esc(TONE[c.condition.tone]) : '<span class="muted">Not recorded</span>'}</td>
    <td data-label="Initiative">${c.condition ? esc(INITIATIVE[c.condition.initiative]) : '<span class="muted">Not recorded</span>'}</td>
    <td data-label="Outcome">${esc(c.outcome || c.status)}</td></tr>`).join('')
    : `<tr><td colspan="6">${empty('No calls yet. Ring a patient from the Patient phone.', 'phone')}</td></tr>`;
}

async function onChange(e) {
  const s = e.target.closest('select[data-field]');
  if (!s) return;
  try {
    const out = await studyApi(`/api/study/${encodeURIComponent(s.dataset.id)}`, { method: 'PUT', body: { [s.dataset.field]: s.value } });
    toast(`${out.participantId || out.pseudoId}: ${s.dataset.field} set to ${s.value}`);
    window.dispatchEvent(new Event('ct:refresh'));
  } catch (err) { toast(err.message, 'error'); }
}
