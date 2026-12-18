// Doctor: course completion for every patient and every flag with the patient's own words.
import { api, fillSelect, esc, toast, icon, config, empty, skeleton, errorBox, progress, flagStatus, when, langTag, paint, busy, status, severityStatus, SLOT_LABEL, dateLong, dayName, reportLine, reportedBy, reportSummary, resultsTable } from '../lib.js';

let el;
let cfg;
let loaded = false;
let failCount = 0;
let prevCourses = null;
let prevVitals = null;
let prevFlags = null;
// The visit pack: one patient, everything for the next visit. Rows of an opened report are fetched once.
let visitPid = null;
const visitRows = new Map();
let visitOpen = null;

export async function mount(root, params) {
  el = root;
  visitPid = (params && params.get('visit')) || visitPid;
  visitOpen = null;
  rangesReady = false;
  loaded = false;
  failCount = 0;
  prevCourses = null;
  prevVitals = null;
  prevFlags = null;
  el.innerHTML = `
  <div class="ct-stack--lg">
    <div class="ct-row ct-row--between">
      <div><h1>Doctor</h1><p class="muted">Course completion and what patients said, for the next review.</p></div>
      <button type="button" class="ct-btn ct-btn--secondary" id="dr-print">${icon('calendar')}Print or save this week</button>
    </div>
    <section class="ct-card" id="dr-visit" aria-labelledby="dr-visit-title">
      <div class="ct-card__head"><h2 class="ct-section-title" id="dr-visit-title">${icon('file')}Visit pack</h2><p>One patient: the medicines, the sheets they came from, the week, and the reports</p></div>
      <div class="ct-docadd">
        <label class="ct-field ct-field--picker"><span class="ct-field__label">Patient</span><select class="ct-select" id="dr-visit-patient"></select></label>
        <button type="button" class="ct-btn ct-btn--secondary" id="dr-visit-print">${icon('calendar')}Print or save this pack</button>
      </div>
      <div class="ct-visit" id="dr-visit-body" aria-busy="true">${skeleton(4)}</div>
    </section>
    <section class="ct-card">
      <div class="ct-card__head"><h2 class="ct-section-title">${icon('chart')}Course completion</h2><p>Confirmed doses out of all doses in the course</p></div>
      <div class="ct-table-wrap"><table class="ct-table">
        <thead><tr><th scope="col">Patient</th><th scope="col">Medicine</th><th scope="col">Completion</th><th scope="col">Confirmed when due</th><th scope="col">Not confirmed</th></tr></thead>
        <tbody id="dr-rows" aria-busy="true"><tr><td colspan="5">${skeleton(3)}</td></tr></tbody></table></div>
    </section>
    <section class="ct-card">
      <div class="ct-card__head"><h2 class="ct-section-title">${icon('gauge')}Devices and vitals</h2><p>Last 7 days, against the ranges you set</p></div>
      <div class="ct-table-wrap"><table class="ct-table">
        <thead><tr><th scope="col">Patient</th><th scope="col">Devices</th><th scope="col">Last blood pressure</th><th scope="col">Last sugar</th><th scope="col">Steps a day</th><th scope="col">Outside range</th></tr></thead>
        <tbody id="dr-vitals" aria-busy="true"><tr><td colspan="6">${skeleton(3)}</td></tr></tbody></table></div>
    </section>
    <section class="ct-card">
      <div class="ct-card__head"><h2 class="ct-section-title">${icon('shield')}Alert ranges</h2><p>A reading outside these goes to the nurse. Care Taker gives no advice.</p></div>
      <form class="ct-stack" id="dr-ranges">
        <label class="ct-field ct-dr-patient"><span class="ct-field__label">Patient</span><select class="ct-select" id="dr-r-patient"></select></label>
        <div class="ct-form-grid ct-form-grid--3" id="dr-r-fields" aria-busy="true">${skeleton(3)}</div>
        <div class="ct-row"><button class="ct-btn ct-btn--primary" type="submit">Save ranges</button><span class="small muted" id="dr-r-note" aria-live="polite"></span></div>
      </form>
    </section>
    <section class="ct-card">
      <div class="ct-card__head"><h2 class="ct-section-title">${icon('flag')}Flags with the patient's words</h2></div>
      <ul class="ct-flag-list" id="dr-flags" aria-busy="true"><li>${skeleton(3)}</li></ul>
    </section>
  </div>`;
  el.querySelector('#dr-print').addEventListener('click', () => window.print());
  // Printing the pack prints only the pack: the rest of the page steps aside while it prints.
  el.querySelector('#dr-visit-print').addEventListener('click', () => {
    document.body.dataset.print = 'visit';
    window.addEventListener('afterprint', () => { delete document.body.dataset.print; }, { once: true });
    window.print();
  });
  el.querySelector('#dr-visit-patient').addEventListener('change', (e) => { visitPid = e.target.value; visitOpen = null; refresh(); });
  el.addEventListener('click', async (e) => {
    if (e.target.closest('button[data-retry]')) { refresh(); return; }
    const b = e.target.closest('button[data-visit-doc]');
    if (!b) return;
    const id = b.dataset.visitDoc;
    visitOpen = visitOpen === id ? null : id;
    if (visitOpen && !visitRows.has(id)) {
      try { const full = await busy(b, () => api(`/api/documents/${id}`)); visitRows.set(id, (full.read && full.read.results) || []); } catch (err) { toast(err.message, 'error'); visitOpen = null; }
    }
    refresh();
  });
  refresh();
}
export function unmount() { el = null; delete document.body.dataset.print; }

// ---- the visit pack ---------------------------------------------------------------------------
const slotWords = (m) => m.slots.map((x) => (SLOT_LABEL[x] || x).replace(/^After /, m.relation === 'before' ? 'Before ' : 'After ')).join(', ');
const part = (title, body) => (body ? `<section class="ct-visit__part"><h3>${esc(title)}</h3>${body}</section>` : '');
function visitHtml(v) {
  const meds = v.medicines.length ? `<div class="ct-table-wrap"><table class="ct-table">
      <thead><tr><th scope="col">Medicine</th><th scope="col">When</th><th scope="col">Course</th><th scope="col">Confirmed</th><th scope="col">From</th></tr></thead>
      <tbody>${v.medicines.map((m) => `<tr><td data-label="Medicine"><strong>${esc(m.medicine)}</strong> ${esc(m.dose)}${m.highRisk ? ` <span class="ct-status ct-status--urgent">${icon('alert')}High risk</span>` : ''}</td>
        <td data-label="When">${esc(slotWords(m))}</td><td data-label="Course" class="tabular">Day ${esc(m.day)} of ${esc(m.days)}</td>
        <td data-label="Confirmed" class="tabular">${esc(m.taken ?? 0)} taken, ${esc(m.missed ?? 0)} not confirmed</td>
        <td data-label="From">${esc([m.doctor, m.hospital].filter(Boolean).join(', ') || 'Entered at the desk')}<br><span class="small muted">${m.verifiedBy ? `Checked by ${esc(m.verifiedBy)}` : 'Checked by a nurse'}</span></td></tr>`).join('')}</tbody></table></div>`
    : '<p class="muted">No medicine has been checked by a nurse yet.</p>';
  const waiting = v.waiting.length ? `<p class="small">${icon('clock')} Waiting for a nurse to check: ${esc(v.waiting.map((m) => `${m.medicine} ${m.dose}`.trim()).join(', '))}.</p>` : '';
  const quiet = v.noCalls.length ? `<ul class="ct-list ct-list--top">${v.noCalls.map((x) => `<li><span><strong>${esc(x.name)} ${esc(x.dose)}</strong><br><span class="small muted">${esc(x.when)}${x.instructions ? `. On the sheet: ${esc(x.instructions)}` : ''}${x.doctor || x.hospital ? `. ${esc([x.doctor, x.hospital].filter(Boolean).join(', '))}` : ''}</span></span></li>`).join('')}</ul>` : '';
  const sheets = v.sheets.length ? `<ul class="ct-list ct-list--top">${v.sheets.map((x) => `<li><span><strong>${esc([x.hospital, x.doctor].filter(Boolean).join(', ') || 'Sheet with no letterhead read')}</strong>
      <br><span class="small muted">${x.date ? `Dated ${esc(dateLong(x.date))}` : 'No date read'}, ${x.lines} ${x.lines === 1 ? 'line' : 'lines'}, scanned ${when(x.at)}</span>
      ${[x.complaints ? `Complaints as written: ${x.complaints}` : '', x.diagnosis ? `Diagnosis as written: ${x.diagnosis}` : '', x.testsAdvised.length ? `Tests advised: ${x.testsAdvised.join(', ')}` : '', x.followUp ? `Follow-up: ${x.followUp}` : ''].filter(Boolean).map((t) => `<br><span class="small">${esc(t)}</span>`).join('')}</span>
      ${x.checked ? status('taken', 'Checked by a nurse') : status('later', 'Waiting for a nurse')}</li>`).join('')}</ul>` : '';
  const week = `<div class="ct-week">${v.week.map((d) => `<div class="ct-week__day"><span class="small muted">${esc(dayName(d.date))}</span><strong class="tabular">${d.taken}/${d.taken + d.missed + d.open}</strong></div>`).join('')}</div>
    <p class="small muted">Doses confirmed out of doses due, each day. This week: ${v.weekTotals.taken} of ${v.weekTotals.due} confirmed${v.weekTotals.missed ? `, ${v.weekTotals.missed} not confirmed` : ''}.</p>`;
  const flags = v.flags.length ? `<ul class="ct-flag-list">${v.flags.map((f) => `<li class="ct-flag-item"><div class="ct-flag-item__head">${f.severity ? severityStatus(f.severity) : ''}<span class="ct-flag-item__name">${esc(f.label || f.type)}</span><span class="small muted">${when(f.at)}</span></div>
      <div class="ct-flag-item__body"><p>${esc(f.reason)}</p>${f.words ? `<blockquote class="ct-quote" lang="und">${esc(f.words)}</blockquote>` : ''}</div></li>`).join('')}</ul>` : '';
  const said = v.selfReports.length ? `<ul class="ct-list ct-list--top">${v.selfReports.map((r) => { const line = reportLine(r); return `<li><span class="small">${esc(line.text)} <span class="muted">${when(r.at)}</span></span>${status(line.status, reportedBy(r))}</li>`; }).join('')}</ul>` : '';
  const last = v.readings || {};
  const vitals = [last.bp ? `Blood pressure ${last.bp.value.sys}/${last.bp.value.dia}, ${dateLong(String(last.bp.at).slice(0, 10))}` : '', last.glucose ? `Sugar ${last.glucose.value.mgdl} mg/dL, ${dateLong(String(last.glucose.at).slice(0, 10))}` : '',
    last.heartRate ? `Heart rate ${last.heartRate.value.bpm}` : '', last.spo2 ? `Oxygen ${last.spo2.value.pct}%` : ''].filter(Boolean);
  const reports = v.documents.length ? `<ul class="ct-doclist">${v.documents.map((d) => {
    const h = (d.read && d.read.header) || {};
    const out = (d.read && d.read.outside) || [];
    const open = visitOpen === d.id;
    const readOk = d.read && d.read.mode !== 'unread';
    return `<li class="ct-doc"><div class="ct-doc__head"><span><strong>${esc(d.title)}</strong> <span class="ct-tag">${esc(d.kindLabel)}</span><br><span class="small muted">${esc([h.lab, h.collected ? `sample taken ${dateLong(h.collected)}` : `added ${dateLong(String(d.at).slice(0, 10))}`, d.sample ? 'sample report' : ''].filter(Boolean).join(', '))}</span></span></div>
      <p class="small">${esc(reportSummary(d))}${d.nameDoubt ? ` <strong>The name on it reads ${esc(d.nameDoubt)}.</strong>` : ''}</p>
      ${open ? resultsTable(visitRows.get(d.id) || []) : out.length ? resultsTable(out, { caption: 'Results outside the range printed on the report' }) : ''}
      <div class="ct-row">${readOk ? `<button class="ct-btn ct-btn--secondary ct-btn--sm" type="button" data-visit-doc="${esc(d.id)}" aria-expanded="${open}">${open ? 'Show only the marked results' : `Show all ${d.read.summary.total} results`}</button>` : ''}
        ${d.hasFile ? `<a class="ct-btn ct-btn--ghost ct-btn--sm" href="/api/documents/${esc(d.id)}/file" target="_blank" rel="noopener">Open the file</a>` : ''}</div></li>`;
  }).join('')}</ul>` : '<p class="muted">No reports are kept for this patient.</p>';
  return `<header class="ct-visit__head"><div><p class="ct-visit__name">${esc(v.patient.name)}${v.patient.age ? `, ${esc(v.patient.age)}` : ''}</p>
      <p class="small muted">As of ${when(v.at)}. What the patient reported is marked as self reported. Results are copied as printed: the app does not interpret them.</p></div></header>
    ${part('Medicines a nurse has checked', `${meds}${waiting}`)}
    ${part('Medicines with no calls', quiet)}
    ${part('Prescription sheets', sheets)}
    ${part('The last 7 days', week)}
    ${part('Open with the care team', flags)}
    ${part('Shown or said on the phone lens', said)}
    ${part('Latest readings', vitals.length ? `<p>${esc(vitals.join('. '))}.</p>` : '')}
    ${part('Reports and documents', reports)}`;
}
async function drawVisit(patients) {
  const sel = el.querySelector('#dr-visit-patient');
  if (!visitPid || !patients.some((p) => p.id === visitPid)) visitPid = (patients.find((p) => p.verified) || patients[0] || {}).id || null;
  fillSelect(sel, patients.map((p) => ({ value: p.id, label: p.name })), visitPid);
  const box = el.querySelector('#dr-visit-body');
  if (!visitPid) { paint(box, empty('No patients yet.', 'user')); return; }
  const v = await api(`/api/visit/${encodeURIComponent(visitPid)}`);
  if (el) paint(box, visitHtml(v), { fade: false });
}

const RANGE_FIELDS = [
  ['bpSysMax', 'Systolic, upper'], ['bpDiaMax', 'Diastolic, upper'], ['bpSysMin', 'Systolic, lower'], ['bpDiaMin', 'Diastolic, lower'],
  ['glucoseFastingMax', 'Sugar fasting, upper'], ['glucoseAfterMealMax', 'Sugar after meal, upper'], ['glucoseMin', 'Sugar, lower'],
  ['heartRateMax', 'Heart rate, upper'], ['heartRateMin', 'Heart rate, lower'], ['spo2Min', 'Oxygen %, lower'], ['stepsGoal', 'Steps goal a day'],
];
let rangesReady = false;

function renderRangeFields(h) {
  if (!el || !h) return;
  const box = el.querySelector('#dr-r-fields');
  box.removeAttribute('aria-busy');
  box.innerHTML = RANGE_FIELDS.map(([k, label]) => `<label class="ct-field"><span class="ct-field__label">${esc(label)}</span><input class="ct-input tabular" name="${k}" type="number" inputmode="numeric" value="${esc(h.ranges[k])}"></label>`).join('');
  el.querySelector('#dr-r-note').textContent = `Set by ${h.rangesSetBy}`;
}

async function loadRanges(patientId) {
  const h = await api(`/api/health/${encodeURIComponent(patientId)}`);
  renderRangeFields(h);
}

function setupRanges(patients, initialHealth) {
  const sel = el.querySelector('#dr-r-patient');
  fillSelect(sel, patients.map((p) => ({ value: p.id, label: p.name })));
  sel.addEventListener('change', () => loadRanges(sel.value));
  el.querySelector('#dr-ranges').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = { doctor: 'Dr. Rao' };
    for (const i of e.currentTarget.querySelectorAll('input')) body[i.name] = i.value;
    try {
      await api(`/api/ranges/${encodeURIComponent(sel.value)}`, { method: 'PUT', body });
      toast('Ranges saved. New readings are checked against them.');
      loadRanges(sel.value);
    } catch (err) { el.querySelector('#dr-r-note').textContent = err.message; }
  });
  if (initialHealth) renderRangeFields(initialHealth);
  else if (patients[0]) loadRanges(patients[0].id);
  rangesReady = true;
}

export async function refresh() {
  if (!el || !el.querySelector('#dr-rows')) return;
  try {
    const patientsPromise = api('/api/patients');
    const healthPromise = patientsPromise.then((pts) =>
      Promise.all(pts.filter((x) => x.verified).map((p) => api(`/api/health/${encodeURIComponent(p.id)}`)))
    );
    const [c, patients, flags, health] = await Promise.all([config(), patientsPromise, api('/api/flags'), healthPromise]);
    cfg = c;
    if (!el) return;
    failCount = 0;
    const firstLoad = !loaded;
    loaded = true;
    for (const sel of ['#dr-rows', '#dr-vitals', '#dr-r-fields', '#dr-flags']) {
      const node = el.querySelector(sel);
      if (node) {
        node.removeAttribute('aria-busy');
        if (firstLoad) node.classList.add('ct-loaded-fade');
      }
    }
    await drawVisit(patients);
    if (!el) return;
    const rows = [];
    const nextCourses = new Map();
    const courseItems = [];
    for (const p of patients.filter((x) => x.verified)) {
      const pFlags = flags.filter((f) => f.patientId === p.id);
      const stopped = p.callsStopped || pFlags.some((f) => f.type === 'stoppedEarly');
      const flagQuote = pFlags.find((f) => f.why || f.words);
      const quoteText = (flagQuote && (flagQuote.why || flagQuote.words)) || (p.latestQuote && p.latestQuote.words) || '';
      const quoteAt = (flagQuote && flagQuote.createdAt) || (p.latestQuote && p.latestQuote.at) || '';
      for (const rx of p.prescriptions) {
        const share = rx.adherencePct !== null ? rx.adherencePct : rx.completionPct;
        courseItems.push({ p, rx, stopped, share, quoteText, quoteAt });
      }
    }
    courseItems.sort((a, b) => (a.stopped === b.stopped ? 0 : a.stopped ? -1 : 1)
      || a.share - b.share
      || a.rx.completionPct - b.rx.completionPct
      || a.p.name.localeCompare(b.p.name));

    for (const { p, rx, stopped, quoteText, quoteAt } of courseItems) {
      const l = cfg.langs.find((x) => x.code === p.lang);
      const cKey = `${rx.taken}:${rx.missed}:${rx.completionPct}:${stopped}:${quoteText}`;
      const changed = prevCourses && prevCourses.has(rx.prescriptionId) && prevCourses.get(rx.prescriptionId) !== cKey;
      nextCourses.set(rx.prescriptionId, cKey);
      const quoteHtml = quoteText
        ? `<div class="small muted">Latest words (${quoteAt ? when(quoteAt) : 'recorded'}): <span class="ct-quote">${esc(quoteText)}</span></div>`
        : '';
      rows.push(`<tr class="${changed ? 'ct-row-changed' : ''}">
        <td data-label="Patient"><strong>${esc(p.name)}</strong>${p.age ? `, ${esc(p.age)}` : ''}${stopped ? ` <span class="ct-status ct-status--stopped">${icon('stop')}Stopped early</span>` : ''}<br><span class="small muted">${esc(l ? l.name : p.lang)}</span> ${langTag(l)}${quoteHtml}</td>
        <td data-label="Medicine">${esc(rx.medicine)} ${esc(rx.dose)}<br><span class="small muted">Day ${rx.day} of ${rx.days}</span></td>
        <td data-label="Completion">${progress(rx.taken, rx.totalDoses, `${rx.completionPct}%`, `${rx.taken} of ${rx.totalDoses} doses`)}</td>
        <td data-label="Confirmed when due" class="tabular">${rx.adherencePct === null ? 'No doses due yet' : `${rx.adherencePct}%`}</td>
        <td data-label="Not confirmed" class="tabular">${rx.missed}</td></tr>`);
    }
    prevCourses = nextCourses;
    const verified = patients.filter((x) => x.verified);
    if (!rangesReady) setupRanges(verified, health[0]);
    else fillSelect(el.querySelector('#dr-r-patient'), verified.map((p) => ({ value: p.id, label: p.name })));
    const nextVitals = new Map();
    paint(el.querySelector('#dr-vitals'), health.map((h) => {
      const steps = h.week.filter((d) => d.steps !== null);
      const avg = steps.length ? Math.round(steps.reduce((a, d) => a + d.steps, 0) / steps.length) : null;
      const out = h.bpWeek.concat(h.glucoseWeek).filter((x) => x.outOfRange).length;
      const vKey = `${h.last.bp ? h.last.bp.at : ''}:${h.last.glucose ? h.last.glucose.at : ''}:${avg}:${out}`;
      const changed = prevVitals && prevVitals.has(h.patient.id) && prevVitals.get(h.patient.id) !== vKey;
      nextVitals.set(h.patient.id, vKey);
      const v = (r, txt) => (r ? `<span class="tabular">${esc(txt)}</span><br><span class="small muted">${when(r.at)}</span>` : '<span class="muted">None</span>');
      return `<tr class="${changed ? 'ct-row-changed' : ''}">
        <td data-label="Patient"><strong>${esc(h.patient.name)}</strong></td>
        <td data-label="Devices">${h.devices.length ? esc(h.devices.map((d) => d.name).join(', ')) : '<span class="muted">None</span>'}</td>
        <td data-label="Last blood pressure">${v(h.last.bp, h.last.bp ? `${h.last.bp.value.sys}/${h.last.bp.value.dia}` : '')}</td>
        <td data-label="Last sugar">${v(h.last.glucose, h.last.glucose ? `${h.last.glucose.value.mgdl} mg/dL` : '')}</td>
        <td data-label="Steps a day" class="tabular">${avg === null ? '<span class="muted">None</span>' : `${avg.toLocaleString('en-IN')}<br><span class="small muted">goal ${h.ranges.stepsGoal.toLocaleString('en-IN')}</span>`}</td>
        <td data-label="Outside range">${out ? `<span class="ct-status ct-status--later">${icon('alert')}${out} this week</span>` : `<span class="ct-status ct-status--taken">${icon('check')}None</span>`}</td></tr>`;
    }).join(''));
    prevVitals = nextVitals;
    paint(el.querySelector('#dr-rows'), rows.join('') || `<tr><td colspan="5">${empty('No verified patients.', 'user')}</td></tr>`);
    const newFlagIds = prevFlags ? new Set(flags.filter((f) => !prevFlags.has(f.id)).map((f) => f.id)) : new Set();
    prevFlags = new Set(flags.map((f) => f.id));
    paint(el.querySelector('#dr-flags'), flags.length ? flags.map((f) => `<li class="ct-flag-item ${f.status === 'closed' ? 'ct-flag-item--closed' : ''}${newFlagIds.has(f.id) ? ' ct-flag-item--enter' : ''}">
        <div class="ct-flag-item__head">${flagStatus(f)}<span class="ct-flag-item__name">${esc(f.patientName || '')}</span><span class="small muted">${when(f.createdAt)}, ${f.status}</span></div>
        <div class="ct-flag-item__body"><p>${esc(f.reason)}</p>
          ${f.words ? `<blockquote class="ct-quote">${esc(f.words)}</blockquote>` : '<p class="small muted">No words recorded</p>'}
          ${f.why ? `<p>Reason given: <span class="ct-quote">${esc(f.why)}</span></p>` : ''}</div></li>`).join('')
      : `<li>${empty('No flags.')}</li>`);
  } catch (err) {
    failCount += 1;
    if (!loaded && el && failCount >= 3) {
      for (const sel of ['#dr-rows', '#dr-vitals', '#dr-r-fields', '#dr-flags']) {
        const node = el.querySelector(sel);
        if (node) node.removeAttribute('aria-busy');
      }
      paint(el.querySelector('#dr-visit-body'), errorBox());
      paint(el.querySelector('#dr-rows'), `<tr><td colspan="5">${errorBox()}</td></tr>`);
      paint(el.querySelector('#dr-vitals'), `<tr><td colspan="6">${errorBox()}</td></tr>`);
      paint(el.querySelector('#dr-r-fields'), errorBox());
      paint(el.querySelector('#dr-flags'), `<li>${errorBox()}</li>`);
    } else if (failCount >= 3) {
      toast('Could not load. Check your connection.', 'error');
    }
  }
}
