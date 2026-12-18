// Nurse board: verify patients, work through flags (most urgent first), watch the measures, review misheard replies.
import { api, post, esc, icon, toast, busy, config, langTag, empty, skeleton, errorBox, flagStatus, when, hm, progress, store, setClock, clockIso, waitLabel, paint } from '../lib.js';

let el;
let cfg;
let showClosed = store('ct.nurse.closed') === '1';
let loaded = false;
let failCount = 0;
let prevMetrics = null;
let prevFlags = null;
let prevPatients = null;

export async function mount(root) {
  el = root;
  loaded = false;
  failCount = 0;
  prevMetrics = null;
  prevFlags = null;
  prevPatients = null;
  el.innerHTML = `
  <div class="ct-stack--lg">
    <div class="ct-row ct-row--between">
      <div><h1>Nurse board</h1><p class="muted">Verify new patients and call back anyone who needs a person.</p></div>
      <div class="ct-row">
        <span class="ct-tag" id="nb-storage-mode" hidden>Ephemeral demo mode</span>
        <button class="ct-btn ct-btn--danger" id="nb-reset" type="button">${icon('refresh')}Reset sample data</button>
      </div>
    </div>
    <section class="ct-card" aria-labelledby="nb-m-title">
      <div class="ct-card__head"><h2 id="nb-m-title" class="ct-section-title">${icon('chart')}Measures</h2><p>All patients, live</p></div>
      <div class="ct-metrics ct-metrics--quad" id="nb-metrics" aria-busy="true">${skeleton(4)}</div>
    </section>
    <div class="ct-grid">
      <section class="ct-card ct-col-7" aria-labelledby="nb-f-title">
        <div class="ct-card__head"><h2 id="nb-f-title" class="ct-section-title">${icon('flag')}Flags</h2>
          <label class="ct-check"><input type="checkbox" id="nb-closed" ${showClosed ? 'checked' : ''}><span>Show closed</span></label></div>
        <p class="small muted">Urgent first, then stopped early, not reachable, missed.</p>
        <ul class="ct-flag-list" id="nb-flags" aria-busy="true"><li>${skeleton(3)}</li></ul>
      </section>
      <div class="ct-col-5 ct-stack--lg">
        <section class="ct-card" aria-labelledby="nb-v-title">
          <div class="ct-card__head"><h2 id="nb-v-title" class="ct-section-title">${icon('shield')}Waiting for verification</h2></div>
          <div id="nb-verify" aria-busy="true">${skeleton(2)}</div>
        </section>
        <section class="ct-card" aria-labelledby="nb-h-title">
          <div class="ct-card__head"><h2 id="nb-h-title" class="ct-section-title">${icon('ear')}Misheard replies</h2><p>Add common ones as keywords</p></div>
          <ul class="ct-list" id="nb-misheard" aria-busy="true"><li>${skeleton(2)}</li></ul>
        </section>
      </div>
    </div>
    <section class="ct-card" aria-labelledby="nb-p-title">
      <div class="ct-card__head"><h2 id="nb-p-title" class="ct-section-title">${icon('user')}Patients</h2></div>
      <div class="ct-table-wrap"><table class="ct-table">
        <thead><tr><th scope="col">Patient</th><th scope="col">Language</th><th scope="col">Course</th><th scope="col">Next call</th><th scope="col">Open flags</th><th scope="col">Family view</th></tr></thead>
        <tbody id="nb-patients" aria-busy="true"><tr><td colspan="6">${skeleton(3)}</td></tr></tbody></table></div>
    </section>
    <section class="ct-card" aria-labelledby="nb-c-title">
      <div class="ct-card__head"><h2 id="nb-c-title" class="ct-section-title">${icon('list')}Tablet counts</h2><p>Asked about once a week, after a confirmed dose</p></div>
      <p class="small muted">Tablets given is the full course unless you enter what the pharmacy gave. A count that does not fit the doses logged comes to Flags.</p>
      <div class="ct-table-wrap"><table class="ct-table">
        <thead><tr><th scope="col">Patient</th><th scope="col">Tablets given</th><th scope="col">Last count</th><th scope="col">Next call</th></tr></thead>
        <tbody id="nb-counts" aria-busy="true"><tr><td colspan="4">${skeleton(2)}</td></tr></tbody></table></div>
    </section>
  </div>`;

  el.querySelector('#nb-closed').addEventListener('change', (e) => { showClosed = e.target.checked; store('ct.nurse.closed', showClosed ? '1' : '0'); refresh(); });
  el.querySelector('#nb-reset').addEventListener('click', async (e) => {
    if (!window.confirm('Reset all data to the sample patients? This deletes every change.')) return;
    await busy(e.currentTarget, () => post('/api/reset'));
    toast('Sample data restored');
    window.dispatchEvent(new Event('ct:refresh'));
  });
  el.addEventListener('click', onClick);
  el.addEventListener('change', onChange);
  refresh();
}

export function unmount() { el = null; }

async function onClick(e) {
  if (e.target.closest('button[data-retry]')) { refresh(); return; }
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const { act, id } = b.dataset;
  try {
    if (act === 'close') {
      await busy(b, () => post(`/api/flags/${id}/close`, { note: 'Called back' }));
      toast('Flag closed: called back');
    } else if (act === 'verify') {
      await busy(b, () => post(`/api/verify/${id}`, { nurse: 'Nurse on duty' }));
      toast('Verified. Dose calls are scheduled.');
    } else if (act === 'cancel-rx') {
      await busy(b, () => post(`/api/prescriptions/${id}/cancel`, { by: 'Nurse on duty' }));
      toast('Prescription cancelled and future slots wiped.');
    } else if (act === 'convert-rx') {
      await busy(b, () => post(`/api/prescriptions/${id}/convert`));
      toast('Cloned to draft_unverified. Verify above before calls start.');
    } else if (act === 'given-reset') {
      await busy(b, () => api(`/api/prescriptions/${id}`, { method: 'PATCH', body: { tabletsGiven: null } }));
      toast('Tablets given: back to the full course');
    } else if (act === 'suggest') {
      const m = await busy(b, () => post(`/api/misheard/${id}/suggest`));
      toast(`Suggested: ${m.suggestion}. Check before adding a keyword.`);
    }
    refresh();
  } catch (err) {
    toast(err.status === 503 ? 'key not set: LLM_API_KEY' : err.message, 'error');
  }
}

async function onChange(e) {
  const given = e.target.closest('input[data-given]');
  if (given) return saveGiven(given);
  const ask = e.target.closest('input[data-count-next]');
  if (ask) {
    try {
      await api(`/api/prescriptions/${ask.dataset.countNext}`, { method: 'PATCH', body: { countNext: ask.checked } });
      toast(ask.checked ? 'The next call will ask for a tablet count' : 'Tablet count on the next call cancelled');
    } catch (err) { ask.checked = !ask.checked; toast(err.message, 'error'); }
    refresh();
    return;
  }
  const t = e.target.closest('input[data-share]');
  if (!t) return;
  await api(`/api/patients/${t.dataset.share}`, { method: 'PATCH', body: { shareWithFamily: t.checked } });
  toast(t.checked ? 'Family view turned on' : 'Family view turned off');
}

export async function refresh() {
  if (!el || !el.querySelector('#nb-flags')) return;
  try {
    if (!cfg) cfg = await config();
    const modeTag = el.querySelector('#nb-storage-mode');
    if (modeTag && cfg.storage && cfg.storage.ephemeral) modeTag.hidden = false;
    const [m, flags, patients, misheard] = await Promise.all([
      api('/api/measures'),
      api(`/api/flags${showClosed ? '' : '?status=open'}`),
      api('/api/patients'),
      api('/api/misheard'),
      clockIso() ? Promise.resolve() : api('/api/clock').then(setClock),
    ]);
    if (!el) return;
    failCount = 0;
    const firstLoad = !loaded;
    loaded = true;
    for (const sel of ['#nb-metrics', '#nb-flags', '#nb-verify', '#nb-misheard', '#nb-patients', '#nb-counts']) {
      const node = el.querySelector(sel);
      if (node) {
        node.removeAttribute('aria-busy');
        if (firstLoad) node.classList.add('ct-loaded-fade');
      }
    }
    renderMetrics(m);
    const phoneByPid = new Map(patients.map((p) => [p.id, p.phone || '']));
    const newFlagIds = prevFlags ? new Set(flags.filter((f) => !prevFlags.has(f.id)).map((f) => f.id)) : new Set();
    prevFlags = new Set(flags.map((f) => f.id));
    paint(el.querySelector('#nb-flags'), flags.length ? flags.map((f) => flagItem(f, newFlagIds.has(f.id), phoneByPid.get(f.patientId))).join('') : `<li>${empty('No open flags. Everyone is on track.')}</li>`, { fade: false });

    const waiting = patients.filter((p) => !p.verified || (p.prescriptions && p.prescriptions.some((r) => !r.verified || r.status === 'draft_unverified')));
    paint(el.querySelector('#nb-verify'), waiting.length ? `<ul class="ct-list">${waiting.map(verifyItem).join('')}</ul>` : empty('Nobody is waiting.', 'shield'));

    paint(el.querySelector('#nb-misheard'), misheard.length ? misheard.slice(0, 8).map((x) => `<li>
        <span><span class="ct-quote">${esc(x.text)}</span><br><span class="small muted">${esc(x.patientName || '')}, ${esc(x.lang)}, ${x.confidence !== null && x.confidence !== undefined ? `confidence ${Number(x.confidence).toFixed(2)}, ` : ''}${esc(x.reason || '')}, ${when(x.at)}</span>
        ${x.suggestion ? `<br><span class="small">Suggested intent: <strong>${esc(x.suggestion)}</strong></span>` : ''}</span>
        <button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="suggest" data-id="${esc(x.id)}" ${cfg.keys.llm ? '' : 'title="key not set"'}>Suggest intent${cfg.keys.llm ? '' : ' (key not set)'}</button></li>`).join('')
      : `<li>${empty('No misheard replies.', 'ear')}</li>`);

    const nextPatients = new Map();
    paint(el.querySelector('#nb-patients'), patients.filter((p) => p.verified).map((p) => {
      const l = cfg.langs.find((x) => x.code === p.lang);
      const rx = p.prescriptions[0];
      const rowKey = `${p.nextDue}:${p.openFlags}:${p.shareWithFamily}:${rx ? `${rx.prescriptionId}:${rx.status}:${rx.taken}` : 0}`;
      const changed = prevPatients && prevPatients.has(p.id) && prevPatients.get(p.id) !== rowKey;
      nextPatients.set(p.id, rowKey);
      const rxActions = rx && rx.status !== 'cancelled'
        ? `<div class="ct-row"><button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="convert-rx" data-id="${esc(rx.prescriptionId)}">Convert to draft</button><button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="cancel-rx" data-id="${esc(rx.prescriptionId)}">Cancel Rx</button></div>`
        : '';
      const courseCell = !rx ? 'None'
        : rx.status === 'cancelled' ? `<span class="ct-status ct-status--missed">${icon('stop')}Cancelled (${esc(rx.medicine)})</span>`
          : `${progress(rx.day, rx.days, `Day ${rx.day} of ${rx.days}`, `${rx.taken} doses confirmed`)}${rxActions}`;
      return `<tr class="${changed ? 'ct-row-changed' : ''}">
        <td data-label="Patient"><strong>${esc(p.name)}</strong>${p.age ? `, ${esc(p.age)}` : ''}<br><span class="small muted">${p.phoneType === 'keypad' ? 'Keypad phone' : 'Smartphone'}</span></td>
        <td data-label="Language">${esc(l ? l.name : p.lang)} ${langTag(l)}</td>
        <td data-label="Course">${courseCell}</td>
        <td data-label="Next call" class="tabular">${p.callsStopped ? 'Calls stopped' : p.nextDue ? esc(hm(p.nextDue)) : 'Course done'}</td>
        <td data-label="Open flags" class="tabular">${p.openFlags}</td>
        <td data-label="Family view"><label class="ct-check"><input type="checkbox" data-share="${esc(p.id)}" ${p.shareWithFamily ? 'checked' : ''}><span>Shared</span></label></td></tr>`;
    }).join(''), { fade: false });
    prevPatients = nextPatients;
    paint(el.querySelector('#nb-counts'), countRows(patients), { fade: false });
  } catch (err) {
    failCount += 1;
    if (!loaded && el && failCount >= 3) {
      for (const sel of ['#nb-metrics', '#nb-flags', '#nb-verify', '#nb-misheard', '#nb-patients', '#nb-counts']) {
        const node = el.querySelector(sel);
        if (node) node.removeAttribute('aria-busy');
      }
      paint(el.querySelector('#nb-counts'), `<tr><td colspan="4">${errorBox()}</td></tr>`);
      paint(el.querySelector('#nb-metrics'), errorBox());
      paint(el.querySelector('#nb-flags'), `<li>${errorBox()}</li>`);
      paint(el.querySelector('#nb-verify'), errorBox());
      paint(el.querySelector('#nb-misheard'), `<li>${errorBox()}</li>`);
      paint(el.querySelector('#nb-patients'), `<tr><td colspan="6">${errorBox()}</td></tr>`);
    } else if (failCount >= 3) {
      toast('Could not load. Check your connection.', 'error');
    }
  }
}

function renderMetrics(m) {
  const next = {};
  const tile = (key, value, label, target = '', state = '') => {
    const str = String(value);
    next[key] = str;
    const pop = prevMetrics && prevMetrics[key] !== undefined && prevMetrics[key] !== str ? ' ct-metric--pop' : '';
    return `<div class="ct-metric ${state}${pop}"><span class="ct-metric__value">${esc(value)}</span><span class="ct-metric__label">${esc(label)}</span>${target ? `<span class="ct-metric__target">${target}</span>` : ''}</div>`;
  };
  paint(el.querySelector('#nb-metrics'), [
    tile('logsWithoutYes', m.logsWithoutYes, 'Doses logged without a yes', `${icon(m.logsWithoutYes ? 'alert' : 'check')}Must be 0`, m.logsWithoutYes ? 'ct-metric--bad' : 'ct-metric--ok'),
    tile('takenPct', `${m.takenPct}%`, `Doses confirmed (${m.taken} of ${m.dosesResolved})`),
    tile('missed', m.missed, 'Not confirmed'),
    tile('openFlags', m.openFlags, 'Open flags', m.flagsByType.urgent ? `${icon('alert')}${m.flagsByType.urgent} urgent` : '', m.flagsByType.urgent ? 'ct-metric--bad' : ''),
    tile('answerPct', m.answerPct === null ? 'None' : `${m.answerPct}%`, `Calls answered (${m.answered} of ${m.calls})`),
    tile('misheard', m.misheard, 'Misheard replies'),
    tile('activePatients', m.activePatients, 'Patients on calls'),
    tile('awaitingVerify', m.awaitingVerify, 'Waiting for verification'),
  ].join(''));
  prevMetrics = next;
}

function flagItem(f, isNew = false, phone = '') {
  const closed = f.status === 'closed';
  const words = f.words ? `<blockquote class="ct-quote" lang="und">${esc(f.words)}</blockquote>` : '';
  const why = f.why ? `<p>Reason given: <span class="ct-quote">${esc(f.why)}</span></p>` : '';
  const wait = !closed ? waitLabel(f.createdAt) : '';
  const telHref = phone ? `tel:${phone.replace(/\s+/g, '')}` : '';
  const callLink = !closed && telHref
    ? `<a class="ct-btn ct-btn--secondary ct-btn--sm" href="${esc(telHref)}" aria-label="Call ${esc(f.patientName || 'patient')}">${icon('phone')}Call ${esc((f.patientName || 'patient').split(' ')[0])}</a>`
    : '';
  const sevBadge = f.severity ? `<span class="ct-tag">${esc(f.severity)}</span>` : '';
  return `<li class="ct-flag-item ${f.type === 'urgent' && !closed ? 'ct-flag-item--urgent' : ''} ${closed ? 'ct-flag-item--closed' : ''}${isNew ? ' ct-flag-item--enter' : ''}">
    <div class="ct-flag-item__head">${flagStatus(f)}${sevBadge}<span class="ct-flag-item__name">${esc(f.patientName || '')}</span>${wait ? `<span class="ct-tag tabular">${esc(wait)}</span>` : ''}<span class="small muted">${when(f.createdAt)}</span></div>
    <div class="ct-flag-item__body"><p>${esc(f.reason)}</p>${words}${why}${countFacts(f)}
      ${closed ? `<p class="small muted">${esc(f.note || 'Closed')} by ${esc(f.closedBy || 'nurse')}, ${when(f.closedAt)}</p>` : ''}</div>
    <div class="ct-flag-item__action">${closed ? '' : `${callLink}<button class="ct-btn ct-btn--secondary ct-btn--sm" type="button" data-act="close" data-id="${esc(f.id)}">${icon('check')}Called back</button>`}</div>
  </li>`;
}

// A tablet count flag: the sums behind it, the patient's answer to "when", and words for the call back.
function countFacts(f) {
  const c = f.count;
  if (!c) return '';
  const expected = c.least === c.most ? `${c.most}` : `${c.least} to ${c.most}`;
  const notLogged = c.unsure ? `, ${c.unsure} not logged` : '';
  return `<dl class="ct-dl">
      <dt>Said left</dt><dd class="tabular">${esc(c.left)}</dd>
      <dt>Expected</dt><dd class="tabular">${esc(expected)}</dd>
      <dt>Worked out from</dt><dd class="tabular">${esc(c.given)} given, ${esc(c.taken)} dose${c.taken === 1 ? '' : 's'} logged as taken${esc(notLogged)}${c.per > 1 ? `, ${esc(c.per)} tablets a dose` : ''}</dd>
      ${c.kind === 'more' ? `<dt>When missed</dt><dd>${c.when ? `<span class="ct-quote" lang="und">${esc(c.when)}</span>` : 'Not said'}</dd>` : ''}
    </dl>
    ${f.say ? `<div class="ct-notice">${icon('phone')}<p><strong>On the call back:</strong> "${esc(f.say)}"</p></div>` : ''}`;
}

// One row per verified course: tablets given, the last count, and "ask on the next call".
function countRows(patients) {
  const rows = [];
  for (const p of patients.filter((x) => x.verified)) {
    for (const rx of p.prescriptions.filter((x) => x.verified)) {
      const who = `${p.name}, ${rx.medicine}`;
      const last = rx.lastCount;
      const lastCell = !last ? '<span class="muted">Not counted yet</span>'
        : last.left === null ? `No number heard, ${when(last.at)}`
          : `<span class="tabular">${esc(last.left)} left</span>, ${when(last.at)}<br><span class="small muted">${last.left > last.most || last.left < last.least ? 'Did not fit: see Flags' : 'Fitted the doses logged'}</span>`;
      rows.push(`<tr>
        <td data-label="Patient"><strong>${esc(p.name)}</strong><br><span class="small muted">${esc(rx.medicine)} ${esc(rx.dose || '')}</span></td>
        <td data-label="Tablets given"><div class="ct-row ct-row--nowrap">
          <input class="ct-input ct-input--num tabular" type="number" inputmode="numeric" min="1" max="1000" step="1" value="${esc(rx.tabletsGiven)}" data-given="${esc(rx.prescriptionId)}" aria-label="Tablets given, ${esc(who)}" aria-describedby="nb-given-${esc(rx.prescriptionId)}">
          ${rx.tabletsGivenSet ? `<button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="given-reset" data-id="${esc(rx.prescriptionId)}" aria-label="Use the full course for ${esc(who)}">Full course</button>` : ''}</div>
          <span class="small muted" id="nb-given-${esc(rx.prescriptionId)}">${rx.tabletsGivenSet ? 'Entered by a nurse' : 'Full course'}</span></td>
        <td data-label="Last count">${lastCell}</td>
        <td data-label="Next call"><label class="ct-check"><input type="checkbox" data-count-next="${esc(rx.prescriptionId)}" ${rx.countNext ? 'checked' : ''}><span>Ask the count</span></label></td></tr>`);
    }
  }
  return rows.length ? rows.join('') : `<tr><td colspan="4">${empty('No courses to count yet.', 'list')}</td></tr>`;
}

async function saveGiven(input) {
  const n = Number(input.value);
  if (!Number.isInteger(n) || n < 1 || n > 1000) {
    input.setAttribute('aria-invalid', 'true');
    toast('Tablets given is a whole number from 1 to 1000', 'error');
    return;
  }
  input.removeAttribute('aria-invalid');
  try {
    await api(`/api/prescriptions/${input.dataset.given}`, { method: 'PATCH', body: { tabletsGiven: n } });
    toast(`Tablets given saved: ${n}`);
  } catch (err) { toast(err.message, 'error'); }
  refresh();
}

function verifyItem(p) {
  const l = cfg.langs.find((x) => x.code === p.lang);
  const rx = (p.prescriptions || []).find((r) => !r.verified || r.status === 'draft_unverified') || p.prescriptions[0];
  const consentOk = p.consent && p.consent.calls && p.consent.stopInfo;
  const riskBadge = rx && rx.highRiskFlag ? ` <span class="ct-status ct-status--urgent">${icon('alert')}High risk</span>` : '';
  const riskNote = rx && rx.highRiskReason ? `<div class="small muted">${esc(rx.highRiskReason)}</div>` : '';
  return `<li><div class="ct-stack">
      <div><strong>${esc(p.name)}</strong>${p.age ? `, ${esc(p.age)}` : ''}, ${esc(l ? l.name : p.lang)} ${langTag(l)}${riskBadge}</div>
      <div class="small">${rx ? `${esc(rx.medicine)} ${esc(rx.dose)}, ${esc(rx.slots.join(', '))}, ${rx.days} days` : 'No prescription'}</div>
      ${riskNote}
      <div class="small muted">${consentOk ? `${icon('shield')} Consent recorded by ${esc(p.consent.recordedBy)}, ${when(p.consent.at)}` : 'Consent missing'}</div>
    </div>
    <button class="ct-btn ct-btn--primary" type="button" data-act="verify" data-id="${esc(p.id)}" ${consentOk && rx ? '' : 'disabled'}>Verify</button></li>`;
}
