// The patient's own choices, shown beside the patient phone: who sees the report (add, stop
// sharing, effective on the next request), and the call times, unless the study puts this
// participant on care-team times. Calling in is the "Patient calls in" button on the phone screen.
import { api, post, esc, icon, toast, when, SLOT_LABEL } from '../lib.js';

let host = null;
let patient = null;
let busyNow = false;

export function markup() {
  return `<section class="ct-card ct-choices-card" aria-labelledby="pc-title">
    <div class="ct-card__head"><h2 id="pc-title">${icon('lock')}The patient's choices</h2><p>Only the patient changes these</p></div>
    <div id="pc-body" class="ct-stack"></div>
  </section>`;
}

export function mount(root) {
  host = root.querySelector('#pc-body');
  host.addEventListener('submit', onSubmit);
  host.addEventListener('click', onClick);
}

export function unmount() { host = null; patient = null; }

// Called with the selected patient on every poll. Skips re-rendering while the patient is typing.
export function render(p, defaultTimes = {}) {
  if (!host || busyNow) return;
  if (host.contains(document.activeElement) && document.activeElement.matches('input')) return;
  patient = p;
  if (!p) { host.innerHTML = '<p class="muted">Choose a patient.</p>'; return; }
  const first = p.name.split(' ')[0];
  const active = (p.sharing || []).filter((r) => !r.revokedAt);
  const rx = (p.prescriptions || [])[0];
  const slots = rx ? rx.slots : [];
  const careTeamTimes = p.study && p.study.initiative === 'agent';
  const times = (p.callTimes || {});
  host.innerHTML = `
    <div class="ct-stack">
      <h3 class="ct-choices-card__sub">Who sees ${esc(first)}'s report</h3>
      <ul class="ct-list" aria-label="People ${esc(first)} shares the report with">
        ${active.map((r) => `<li><span><strong>${esc(r.name)}</strong>${r.relation ? `, ${esc(r.relation)}` : ''}<br><span class="small muted">Since ${esc(when(r.addedAt))}</span></span>
          <button type="button" class="ct-btn ct-btn--secondary ct-btn--sm" data-revoke="${esc(r.id)}">Stop sharing<span class="visually-hidden"> with ${esc(r.name)}</span></button></li>`).join('')
          || `<li><span class="muted">Nobody. The report is private.</span></li>`}
      </ul>
      <form class="ct-form-grid" id="pc-share">
        <label class="ct-field"><span class="ct-field__label">Name</span><input class="ct-input" name="name" autocomplete="off" required></label>
        <label class="ct-field"><span class="ct-field__label">Relation</span><input class="ct-input" name="relation" autocomplete="off" placeholder="Son, daughter, neighbour"></label>
        <div class="ct-span-2"><button type="submit" class="ct-btn ct-btn--secondary">${icon('users')}Share the report</button></div>
      </form>
      <p class="small muted">Stopping takes effect at once: that person's view closes on their next refresh.</p>
    </div>
    <div class="ct-stack">
      <h3 class="ct-choices-card__sub">${esc(first)}'s call times</h3>
      ${!slots.length ? '<p class="muted">No prescription yet.</p>' : careTeamTimes
        ? `<p class="ct-notice">${icon('info')}<span>In this study the care team sets ${esc(first)}'s call times.</span></p>`
        : `<form class="ct-stack" id="pc-times">
          <div class="ct-form-grid">
            ${slots.map((s) => `<label class="ct-field"><span class="ct-field__label">${esc(SLOT_LABEL[s] || s)}</span>
              <input class="ct-input tabular" type="time" min="05:00" name="${esc(s)}" value="${esc(times[s] || '')}" required></label>`).join('')}
          </div>
          <div><button type="submit" class="ct-btn ct-btn--secondary">${icon('clock')}Save call times</button></div>
          <p class="small muted">The nurse sees a note when times change. ${esc(first)} can also call in at any time with "Patient calls in".</p>
        </form>`}
    </div>`;
  // Empty time fields show the care team's default for that slot.
  const form = host.querySelector('#pc-times');
  if (form) for (const inp of form.querySelectorAll('input[type="time"]')) if (!inp.value) inp.value = defaultTimes[inp.name] || '';
}

async function act(fn) {
  busyNow = true;
  try { await fn(); } catch (err) { toast(err.message, 'error'); } finally {
    busyNow = false;
    window.dispatchEvent(new Event('ct:refresh'));
  }
}

function onSubmit(e) {
  e.preventDefault();
  if (!patient) return;
  const id = encodeURIComponent(patient.id);
  if (e.target.id === 'pc-share') {
    const name = e.target.elements.name.value.trim();
    const relation = e.target.elements.relation.value.trim();
    act(async () => { await post(`/api/patients/${id}/sharing`, { name, relation }); e.target.reset(); toast(`Report shared with ${name}`); });
  } else if (e.target.id === 'pc-times') {
    const times = {};
    for (const inp of e.target.querySelectorAll('input[type="time"]')) times[inp.name] = inp.value;
    act(async () => { await api(`/api/patients/${id}/call-times`, { method: 'PUT', body: { times } }); toast('Call times saved'); });
  }
}

function onClick(e) {
  const b = e.target.closest('[data-revoke]');
  if (!b || !patient) return;
  const r = (patient.sharing || []).find((x) => x.id === b.dataset.revoke);
  act(async () => {
    await post(`/api/patients/${encodeURIComponent(patient.id)}/sharing/${encodeURIComponent(b.dataset.revoke)}/revoke`);
    toast(`Stopped sharing with ${r ? r.name : 'them'}`);
  });
}
