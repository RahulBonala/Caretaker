// Nurse board: verify patients, work through flags (most urgent first), watch the measures, review misheard replies.
import { api, post, esc, icon, toast, busy, config, langTag, empty, skeleton, errorBox, flagStatus, when, hm, progress, store, setClock, clockIso, waitLabel, paint, severityStatus, SLOT_LABEL, readBy, reportLine, reportedBy, status,
  sheetPages, onSheetClick, rxRow, sheetScore, warningList, hasStop, bandChip, lineBand, dateLong, reportSummary, resultsTable, fileToKeep, fillSelect, SAMPLE_REPORTS } from '../lib.js';
import { tick, burst, holdToConfirm, goNext } from '../feedback.js';
import { scrollToSection } from '../motion.js';

let el;
let cfg;
let showClosed = store('ct.nurse.closed') === '1';
let loaded = false;
let failCount = 0;
let prevMetrics = null;
let prevFlags = null;
let prevPatients = null;
// What the nurse has typed while checking a draft, kept across refreshes: { [rxId]: { medicine, dose, days, slots, relation } }.
const draftEdits = new Map();
// The flag being closed and what has been chosen for it so far.
let closing = null;
// Photos of sheets, fetched once each: { [scanId]: scan }.
const scans = new Map();
let outcomes = null;
let lastPatients = [];
// A refresh that began before the nurse's last action would paint what is no longer true, so each
// action moves this on and a refresh that began under an older number is dropped.
let writeGen = 0;
// What the nurse has just confirmed, shown with a tick until she moves on: { patientId, name, count, listed }.
let finished = null;
// How this visit began: from the desk's "Save and send for verification" the board opens at one
// patient, and once that patient is confirmed it goes on to their phone (then=phone).
let flow = { patient: null, then: null };
let moveOn = null;
// The nurse's answer about reminders for the things on a sheet that are put on: { [scanId]: 'yes' | 'no' }.
const remindAsk = new Map();
// Sheets whose whole-sheet doubt the nurse has ticked, and what was typed over a letterhead: { [scanId]: { hospital, doctor } }.
const sheetAcks = new Set();
const headEdits = new Map();
// Documents kept with patients, the one whose results are open, and rows fetched once each.
let docs = [];
let docOpen = null;
const docRows = new Map();
let docArmed = null;      // the document whose Remove was pressed once
let docArmTimer = 0;

export async function mount(root, params) {
  el = root;
  loaded = false;
  writeGen = 0;
  finished = null;
  flow = { patient: (params && params.get('patient')) || null, then: (params && params.get('then')) || null };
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
        <button class="ct-btn ct-btn--secondary" id="nb-reset" type="button">${icon('refresh')}Hold to reset sample data</button>
      </div>
    </div>
    <section class="ct-card" aria-labelledby="nb-m-title">
      <div class="ct-card__head"><h2 id="nb-m-title" class="ct-section-title">${icon('chart')}Measures</h2><p>All patients, live</p></div>
      <div class="ct-metrics ct-metrics--quad" id="nb-metrics" aria-busy="true">${skeleton(4)}</div>
    </section>
    <section class="ct-card" aria-labelledby="nb-v-title">
      <div class="ct-card__head"><h2 id="nb-v-title" class="ct-section-title">${icon('shield')}Waiting for verification</h2><p>No call is made until a nurse confirms</p></div>
      <div id="nb-verify" aria-busy="true">${skeleton(2)}</div>
    </section>
    <div class="ct-grid">
      <section class="ct-card ct-col-7" aria-labelledby="nb-f-title">
        <div class="ct-card__head"><h2 id="nb-f-title" class="ct-section-title">${icon('flag')}Flags</h2>
          <label class="ct-check"><input type="checkbox" id="nb-closed" ${showClosed ? 'checked' : ''}><span>Show closed</span></label></div>
        <p class="small muted">Most severe first, then the longest wait. A flag closes only with what was done.</p>
        <div class="ct-sevbar" id="nb-sev" aria-live="polite"></div>
        <ul class="ct-flag-list" id="nb-flags" aria-busy="true"><li>${skeleton(3)}</li></ul>
      </section>
      <div class="ct-col-5 ct-stack--lg">
        <section class="ct-card" aria-labelledby="nb-s-title">
          <div class="ct-card__head"><h2 id="nb-s-title" class="ct-section-title">${icon('camera')}From the phone lens</h2><p>Self reported by patients</p></div>
          <ul class="ct-list ct-list--top" id="nb-reports" aria-busy="true"><li>${skeleton(2)}</li></ul>
        </section>
        <section class="ct-card" aria-labelledby="nb-h-title">
          <div class="ct-card__head"><h2 id="nb-h-title" class="ct-section-title">${icon('ear')}Misheard replies</h2><p>Add common ones as keywords</p></div>
          <ul class="ct-list" id="nb-misheard" aria-busy="true"><li>${skeleton(2)}</li></ul>
        </section>
      </div>
    </div>
    <section class="ct-card" aria-labelledby="nb-d-title">
      <div class="ct-card__head"><h2 id="nb-d-title" class="ct-section-title">${icon('file')}Reports and documents</h2><p>Kept with the patient for the next doctor visit</p></div>
      <div class="ct-docadd">
        <label class="ct-field ct-field--picker"><span class="ct-field__label">Patient</span><select class="ct-select" id="nb-d-patient"></select></label>
        <button class="ct-btn ct-btn--secondary" type="button" data-act="doc-add">${icon('file')}Add a report (PDF or photo)</button>
        <input class="ct-scan__file" id="nb-d-file" type="file" accept="application/pdf,image/*" tabindex="-1" aria-hidden="true">
        ${SAMPLE_REPORTS.map((x) => `<button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="doc-sample" data-id="${esc(x.key)}">Sample: ${esc(x.label)}</button>`).join('')}
      </div>
      <p class="small muted">The results are copied as printed. Rows outside the range printed on the report are marked. What they mean is for the doctor to say.</p>
      <ul class="ct-doclist" id="nb-docs" aria-busy="true"><li>${skeleton(2)}</li></ul>
    </section>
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
    <dialog class="ct-dialog" id="nb-check" aria-labelledby="nb-check-title"></dialog>
  </div>`;

  el.querySelector('#nb-closed').addEventListener('change', (e) => { showClosed = e.target.checked; store('ct.nurse.closed', showClosed ? '1' : '0'); refresh(); });
  // Reset wipes everything added since the samples: it needs a hold, or two presses.
  holdToConfirm(el.querySelector('#nb-reset'), async (btn) => {
    try { await busy(btn, () => post('/api/reset')); } catch (err) { toast(err.message, 'error'); return; }
    finished = null;
    toast('Sample data restored');
    window.dispatchEvent(new Event('ct:refresh'));
  });
  el.addEventListener('click', onClick);
  el.addEventListener('change', onChange);
  el.addEventListener('input', onInput);
  closing = null;
  refresh();
}

export function unmount() { clearTimeout(moveOn); clearTimeout(docArmTimer); docArmed = null; el = null; }

// Before a draft with a hard-to-read or high-risk line can start calls, the nurse ticks each such
// line as checked against the photo. Resolves true only when every line is ticked.
const FROM_PATIENT = ['patient_scan', 'lens_scan'];
const mustCheck = (rx) => !!rx.scanId && ((rx.unclear || []).length > 0 || rx.highRiskFlag || FROM_PATIENT.includes(rx.source) || (rx.confidence !== null && Number(rx.confidence) < 0.85));
const slotsNow = (rx) => (draftEdits.get(rx.prescriptionId) || {}).slots || rx.slots || [];
// The number of days as it stands: what the nurse typed, else what the sheet said. null when the
// sheet gave none and nothing has been typed yet.
function daysNow(rx) {
  const typed = (draftEdits.get(rx.prescriptionId) || {}).days;
  if (typed !== undefined) return String(typed).trim() === '' ? null : Number(typed);
  return rx.daysNeeded ? null : rx.days;
}
// What stops a draft from being confirmed here, said before the server has to say it: no time of
// day chosen, no number of days, or a doubt about the whole sheet that has not been ticked.
// Returns true when stopped.
function stopped(list) {
  const noTimes = list.find((rx) => !slotsNow(rx).length);
  if (noTimes) {
    toast(`Choose the times of day for ${noTimes.medicine} first. The sheet does not say them.`, 'error');
    const first = el.querySelector(`[data-edit="slot"][data-rx="${CSS.escape(noTimes.prescriptionId)}"]`);
    if (first) first.focus();
    return true;
  }
  const noDays = list.find((rx) => !(daysNow(rx) >= 1));
  if (noDays) {
    toast(`Enter the number of days for ${noDays.medicine} first. The sheet does not say.`, 'error');
    const field = el.querySelector(`[data-edit="days"][data-rx="${CSS.escape(noDays.prescriptionId)}"]`);
    if (field) field.focus();
    return true;
  }
  const doubt = [...new Set(list.map((rx) => rx.scanId).filter(Boolean))].map((id) => scans.get(id)).find((x) => x && hasStop(x.warnings) && !x.confirmed && !sheetAcks.has(x.id));
  if (doubt) {
    toast('Tick the box under the warning on this sheet first.', 'error');
    const tick = el.querySelector(`[data-ack-sheet="${CSS.escape(doubt.id)}"]`);
    if (tick) tick.focus();
    return true;
  }
  return false;
}
const ackSheetFor = (list) => list.some((rx) => rx.scanId && sheetAcks.has(rx.scanId));
function meaningNow(rx) {
  const e = draftEdits.get(rx.prescriptionId) || {};
  const slots = e.slots || rx.slots;
  const rel = rx.relation === 'before' ? 'before' : 'after';
  const when = cfg.slots.filter((x) => slots.includes(x)).map((x) => (x === 'night' ? 'at bedtime' : `${rel} ${x}`));
  const list = when.length < 2 ? when.join('') : `${when.slice(0, -1).join(', ')} and ${when[when.length - 1]}`;
  const days = daysNow(rx);
  const name = `${e.medicine !== undefined ? e.medicine : rx.medicine} ${e.dose !== undefined ? e.dose : rx.dose || ''}`.trim();
  // Something put on is said by how often and when, never by a meal.
  if (rx.optional) return `${name}: ${[(rx.often || '').toLowerCase(), whenPutOn(rx)].filter(Boolean).join(', ')}, ${days >= 1 ? `for ${days} days` : 'days not entered'}.`;
  return `${name}: ${list || 'no times chosen'}, ${days >= 1 ? `for ${days} days` : 'days not entered'}.`;
}
function askCheck(list) {
  const dlg = el.querySelector('#nb-check');
  const sent = (rx) => FROM_PATIENT.includes(rx.source);
  const why = (rx) => [rx.highRiskFlag ? 'high-risk medicine' : '', (rx.unclearWords || []).length ? `the ${rx.unclearWords.join(' and ')} ${rx.unclearWords.length === 1 ? 'was' : 'were'} hard to read` : '',
    sent(rx) ? 'the patient photographed this sheet at home' : '',
    !rx.highRiskFlag && !(rx.unclearWords || []).length && !sent(rx) ? 'the whole line was hard to read' : ''].filter(Boolean).join(', ');
  dlg.innerHTML = `<form method="dialog" class="ct-dialog__body">
      <h2 id="nb-check-title">Check ${list.length === 1 ? 'this line' : `these ${list.length} lines`} against the photo</h2>
      <p class="muted">Calls start only after ${list.length === 1 ? 'it is' : 'each one is'} ticked. Your name and the time are kept with it.</p>
      ${list.length > 2 ? `<label class="ct-check ct-checklist__all"><input type="checkbox" data-ack-all><span><strong>I have checked all ${list.length} against the photo</strong></span></label>` : ''}
      <ul class="ct-checklist">${list.map((rx) => `<li><label class="ct-check"><input type="checkbox" data-ack><span><strong>${esc(meaningNow(rx))}</strong>
        <span class="small muted">Why it is here: ${esc(why(rx))}.${rx.readNote ? ` ${esc(rx.readNote)}` : ''}</span></span></label></li>`).join('')}</ul>
      <div class="ct-dialog__foot"><button class="ct-btn ct-btn--ghost" type="button" data-back>Go back to the photo</button>
        <button class="ct-btn ct-btn--primary" type="submit" value="ok" disabled>${icon('check')}Checked: start calls</button></div></form>`;
  return new Promise((resolve) => {
    const ok = dlg.querySelector('button[type="submit"]');
    const sync = (e) => {
      const boxes = [...dlg.querySelectorAll('[data-ack]')];
      const all = dlg.querySelector('[data-ack-all]');
      if (all && e && e.target === all) boxes.forEach((x) => { x.checked = all.checked; });
      else if (all) all.checked = boxes.every((x) => x.checked);
      ok.disabled = boxes.some((x) => !x.checked);
    };
    dlg.addEventListener('change', sync);
    dlg.querySelector('[data-back]').addEventListener('click', () => dlg.close('back'));
    dlg.addEventListener('close', () => { dlg.removeEventListener('change', sync); resolve(dlg.returnValue === 'ok'); }, { once: true });
    dlg.returnValue = 'back';
    dlg.showModal();
  });
}
const draftsById = (ids) => lastPatients.flatMap((p) => p.prescriptions || []).filter((r) => ids.includes(r.prescriptionId));
// What was just confirmed stays on the board with a tick, and shows at once: the list already on
// the page is marked as checked and drawn again, before the next refresh comes back. When the
// visit came from the desk for this patient and nothing of theirs is left to check, the patient's
// phone opens next by itself.
function confirmed(list, listed, noReminders = false) {
  if (!list.length) return;
  const ids = new Set(list.map((r) => r.prescriptionId));
  const p = lastPatients.find((x) => (x.prescriptions || []).some((r) => ids.has(r.prescriptionId)));
  if (!p) return;
  for (const r of p.prescriptions) {
    if (!ids.has(r.prescriptionId)) continue;
    r.verified = true;
    r.status = r.optional && noReminders ? 'listed' : 'active';
  }
  p.verified = true;
  const left = p.prescriptions.filter((r) => r.status === 'draft_unverified').length;
  const prior = finished && finished.patientId === p.id ? finished : { count: 0, listed: 0 };
  finished = { patientId: p.id, name: p.name, count: prior.count + list.length, listed: prior.listed + listed, left, going: false, fresh: true };
  clearTimeout(moveOn);
  if (!left && flow.then === 'phone' && flow.patient === p.id) {
    finished.going = true;
    moveOn = setTimeout(() => { if (el && finished && finished.going) goNext(`#phone?patient=${encodeURIComponent(p.id)}`); }, 2400);
  }
  drawVerify();
}
function doneCard() {
  if (!finished) return '';
  const calls = finished.count - finished.listed;
  const what = [calls ? `${calls} confirmed: calls are scheduled` : '', finished.listed ? `${finished.listed} listed for the patient with no reminders` : ''].filter(Boolean).join(', ');
  return `<div class="ct-done" role="status">
      <div class="ct-done__what">${tick()}<p><strong>${esc(finished.name)}: verified.</strong> ${esc(what)}.${finished.left ? ` ${finished.left} still to check below.` : ''}${finished.going ? ' Opening the patient\'s phone.' : ''}</p></div>
      <div class="ct-row">${finished.going ? '<button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="stay">Stay on this board</button>' : ''}
        <a class="ct-btn ct-btn--primary ct-btn--sm" href="#phone?patient=${esc(encodeURIComponent(finished.patientId))}">${icon('phone')}Ring ${esc(finished.name.split(' ')[0])} now</a></div></div>`;
}
// The sheets waiting for a nurse, with what was just confirmed above them.
function drawVerify() {
  if (!el) return;
  const waiting = lastPatients.filter((p) => !p.verified || (p.prescriptions && p.prescriptions.some((r) => !r.verified || r.status === 'draft_unverified')));
  // The patient this visit is for comes first.
  const first = (a, b) => (a.id === flow.patient ? -1 : b.id === flow.patient ? 1 : 0);
  const sheets = waiting.filter(hasSheet).sort(first);
  const plain = waiting.filter((p) => !hasSheet(p)).sort(first);
  const box = el.querySelector('#nb-verify');
  paint(box, `${doneCard()}${waiting.length
    ? `${sheets.map(sheetItem).join('')}${plain.length ? `<ul class="ct-list">${plain.map(verifyItem).join('')}</ul>` : ''}`
    : `<p class="muted ct-verify__none">${icon('check')}<span>Nobody is waiting. A new sheet shows here with its photo, ready to check.</span></p>`}`, { fade: false });
  if (finished && finished.fresh) { finished.fresh = false; burst(box.querySelector('.ct-done__what')); }
  // Opened for one patient: the page goes to their sheet once it is drawn (after the route has
  // settled at the top, so the two do not fight).
  if (flow.patient && !flow.shown && box.querySelector('.ct-verify, .ct-done')) {
    flow.shown = true;
    setTimeout(() => { if (el) scrollToSection(box.closest('section') || box); }, 250);
  }
}

async function onClick(e) {
  if (e.target.closest('button[data-retry]')) { refresh(); return; }
  if (onSheetClick(e)) return;
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const { act, id } = b.dataset;
  try {
    if (act === 'stay') { clearTimeout(moveOn); if (finished) finished.going = false; drawVerify(); }
    else if (act === 'close') {
      // Closing asks what was done first; the flag stays open until that is chosen.
      closing = closing && closing.id === id ? null : { id, outcome: 'called_patient', reason: '' };
    } else if (act === 'close-save') {
      if (!closing || closing.id !== id) return;
      if (closing.outcome === 'no_action_needed' && !closing.reason.trim()) { toast('Say why no action is needed', 'error'); return; }
      const done = closing;
      await busy(b, () => post(`/api/flags/${id}/close`, { outcome: done.outcome, reason: done.reason, nurse: 'Nurse on duty' }));
      closing = null;
      toast(`Flag closed: ${(outcomes && outcomes[done.outcome]) || 'done'}`);
    } else if (act === 'confirm-rx') {
      const mine = draftsById([id]);
      if (stopped(mine)) return;
      const need = mine.filter(mustCheck);
      if (need.length && !(await askCheck(need))) return;
      writeGen += 1;
      await busy(b, () => post(`/api/verify/${id}`, { nurse: 'Nurse on duty', edits: editsFor(id), ack: need.length > 0, ackSheet: ackSheetFor(mine), remind: b.dataset.remind === 'no' ? false : undefined }));
      writeGen += 1;
      draftEdits.delete(id);
      for (const rx of mine) scans.delete(rx.scanId);
      confirmed(mine, b.dataset.remind === 'no' ? mine.filter((r) => r.optional).length : 0, b.dataset.remind === 'no');
      toast(b.dataset.remind === 'no' ? 'Checked and listed for the patient. No reminders for it.' : 'Confirmed. Calls for it are scheduled.');
    } else if (act === 'reject-rx') {
      await busy(b, () => post(`/api/prescriptions/${id}/cancel`, { by: 'Nurse on duty' }));
      draftEdits.delete(id);
      toast('Draft removed. No calls were made for it.');
    } else if (act === 'confirm-all') {
      const ids = b.dataset.ids.split(',').filter(Boolean);
      const mine = draftsById(ids);
      // One answer about reminders covers everything on the sheet that is put on. With no
      // reminders those lines are only listed, so their times and days are not asked for.
      const remind = remindAsk.get(b.dataset.sheet || '') !== 'no';
      if (stopped(remind ? mine : mine.filter((r) => !r.optional))) return;
      const need = mine.filter(mustCheck);
      if (need.length && !(await askCheck(need))) return;
      writeGen += 1;
      await busy(b, () => post('/api/verify-many', { ids, nurse: 'Nurse on duty', edits: Object.fromEntries(ids.map((rid) => [rid, editsFor(rid)]).filter(([, v]) => v)), ack: true, ackSheet: ackSheetFor(mine), remind }));
      writeGen += 1;
      for (const rid of ids) draftEdits.delete(rid);
      for (const rx of mine) scans.delete(rx.scanId);
      confirmed(mine, remind ? 0 : mine.filter((r) => r.optional).length, !remind);
      toast(`${ids.length} confirmed. Calls are scheduled.`);
    } else if (act === 'alt') {
      // One tap puts another reading of the name into the field; the nurse still confirms it.
      const cur = draftEdits.get(id) || {};
      draftEdits.set(id, { ...cur, medicine: b.dataset.name });
    } else if (act === 'save-head') {
      const e2 = headEdits.get(id) || {};
      await busy(b, () => api(`/api/scans/${id}`, { method: 'PATCH', body: { ...e2, nurse: 'Nurse on duty' } }));
      headEdits.delete(id);
      scans.delete(id);
      toast('Saved. Calls about these medicines will use this name.');
    } else if (act === 'check-sheet') {
      const scan = scans.get(id);
      if (scan && hasStop(scan.warnings) && !scan.confirmed && !sheetAcks.has(id)) { toast('Tick the box under the warning first.', 'error'); return; }
      await busy(b, () => post(`/api/scans/${id}/check`, { nurse: 'Nurse on duty', ackSheet: sheetAcks.has(id) }));
      scans.delete(id);
      toast('Checked. The list is now on the patient\'s phone. No calls are made for it.');
    } else if (act === 'doc-add') {
      el.querySelector('#nb-d-file').click();
      return;
    } else if (act === 'doc-sample') {
      const pid = el.querySelector('#nb-d-patient').value;
      if (!pid) { toast('Choose the patient first.', 'error'); return; }
      const d = await busy(b, () => post('/api/documents', { patientId: pid, fixture: id, source: 'desk', by: 'Nurse on duty' }));
      toast(d.duplicate ? 'That report is already kept for this patient.' : 'Report kept with the patient.');
    } else if (act === 'doc-open') {
      docOpen = docOpen === id ? null : id;
      if (docOpen && !docRows.has(id)) { const full = await busy(b, () => api(`/api/documents/${id}`)); docRows.set(id, (full.read && full.read.results) || []); }
    } else if (act === 'doc-read') {
      const d = await busy(b, () => post(`/api/documents/${id}/read`));
      docRows.delete(id);
      toast(d.read && d.read.mode !== 'unread' ? 'Read. The results are below.' : 'The app still could not read this file. Open it to see it.', d.read && d.read.mode !== 'unread' ? 'ok' : 'error');
    } else if (act === 'doc-remove') {
      // A removed document cannot be brought back, so one press only arms the button: the second
      // press, within four seconds, removes it.
      if (docArmed !== id) {
        docArmed = id;
        clearTimeout(docArmTimer);
        docArmTimer = setTimeout(() => { docArmed = null; refresh(); }, 4000);
        refresh();
        return;
      }
      docArmed = null;
      clearTimeout(docArmTimer);
      await busy(b, () => api(`/api/documents/${id}`, { method: 'DELETE', body: { by: 'Nurse on duty' } }));
      docRows.delete(id);
      if (docOpen === id) docOpen = null;
      toast('Document removed.');
    } else if (act === 'verify') {
      writeGen += 1;
      await busy(b, () => post(`/api/verify/${id}`, { nurse: 'Nurse on duty' }));
      writeGen += 1;
      const who = lastPatients.find((x) => x.id === id);
      if (who) confirmed((who.prescriptions || []).filter((r) => !r.verified || r.status === 'draft_unverified').map((r) => ({ ...r, patientId: who.id })), 0);
      toast('Verified. Dose calls are scheduled.');
    } else if (act === 'cancel-rx') {
      await busy(b, () => post(`/api/prescriptions/${id}/cancel`, { by: 'Nurse on duty' }));
      toast('Prescription cancelled. No more calls for it.');
    } else if (act === 'convert-rx') {
      await busy(b, () => post(`/api/prescriptions/${id}/convert`));
      toast('Copied to a draft. Check it under Waiting for verification before calls start.');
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

// Typing while checking a draft or closing a flag is kept here, so a refresh never loses it.
function onInput(e) {
  const h = e.target.closest('[data-head]');
  if (h) { headEdits.set(h.dataset.scan, { ...(headEdits.get(h.dataset.scan) || {}), [h.dataset.head]: h.value }); return; }
  const f = e.target.closest('[data-edit]');
  if (f) {
    const cur = draftEdits.get(f.dataset.rx) || {};
    if (f.dataset.edit === 'slot') {
      const box = f.closest('.ct-verify__slots');
      cur.slots = [...box.querySelectorAll('input:checked')].map((i) => i.value);
      box.classList.toggle('ct-verify__slots--needed', !cur.slots.length);
    } else cur[f.dataset.edit] = f.value;
    draftEdits.set(f.dataset.rx, cur);
    // The line under the field that says days are missing goes as soon as they are typed.
    if (f.dataset.edit === 'days') { const why = el.querySelector(`#nb-e-days-why-${CSS.escape(f.dataset.rx)}`); if (why) why.hidden = f.value.trim() !== ''; }
    return;
  }
  const o = e.target.closest('[data-outcome]');
  if (o && closing) closing[o.dataset.outcome] = o.value;
}
function editsFor(id) {
  const e = draftEdits.get(id);
  if (!e) return undefined;
  const out = { ...e };
  if (out.days !== undefined) out.days = Number(out.days);
  return out;
}

async function onChange(e) {
  const want = e.target.closest('input[data-remind]');
  if (want) { remindAsk.set(want.dataset.remind, want.value); return; }
  const tick = e.target.closest('[data-ack-sheet]');
  if (tick) { if (tick.checked) sheetAcks.add(tick.dataset.ackSheet); else sheetAcks.delete(tick.dataset.ackSheet); return; }
  if (e.target.id === 'nb-d-file') return addDocument(e.target);
  if (e.target.closest('[data-head]')) { onInput(e); refresh(); return; }
  if (e.target.closest('[data-edit], [data-outcome]')) { onInput(e); if (e.target.closest('[data-outcome="outcome"], [data-edit="slot"]')) refresh(); return; }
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
  const gen = writeGen;
  try {
    if (!cfg) cfg = await config();
    const modeTag = el.querySelector('#nb-storage-mode');
    if (modeTag && cfg.storage && cfg.storage.ephemeral) modeTag.hidden = false;
    if (!outcomes) outcomes = await api('/api/flags/outcomes');
    const [m, flags, patients, misheard, reports, documents] = await Promise.all([
      api('/api/measures'),
      api(`/api/flags${showClosed ? '' : '?status=open'}`),
      api('/api/patients'),
      api('/api/misheard'),
      api('/api/selfreports?limit=6'),
      api('/api/documents'),
      clockIso() ? Promise.resolve() : api('/api/clock').then(setClock),
    ]);
    if (!el || gen !== writeGen) return;
    lastPatients = patients;
    docs = documents;
    failCount = 0;
    const firstLoad = !loaded;
    loaded = true;
    for (const sel of ['#nb-metrics', '#nb-flags', '#nb-verify', '#nb-misheard', '#nb-patients', '#nb-counts', '#nb-reports', '#nb-docs']) {
      const node = el.querySelector(sel);
      if (node) {
        node.removeAttribute('aria-busy');
        if (firstLoad) node.classList.add('ct-loaded-fade');
      }
    }
    paint(el.querySelector('#nb-reports'), reports.length ? reports.map((r) => {
      const line = reportLine(r);
      return `<li><span><strong>${esc(r.patientName)}</strong> <span class="small muted">${when(r.at)}${r.offline ? ', sent after being offline' : ''}</span><br><span class="small">${esc(line.text)}</span></span>${status(line.status, reportedBy(r))}</li>`;
    }).join('') : `<li>${empty('Nothing from the phone lens yet.', 'camera')}</li>`, { fade: false });
    renderMetrics(m);
    fillSelect(el.querySelector('#nb-d-patient'), patients.map((p) => ({ value: p.id, label: p.name })));
    paint(el.querySelector('#nb-docs'), docs.length ? docs.map(docItem).join('') : `<li>${empty('No reports kept yet. Add one above, or a patient can send one from the Lens.', 'file')}</li>`, { fade: false });
    // Photos for the sheets being checked and for questions sent with a photo, fetched once each.
    const wanted = new Set([
      ...patients.flatMap((p) => (p.prescriptions || []).filter((r) => r.status === 'draft_unverified' && r.scanId).map((r) => r.scanId)),
      ...flags.filter((f) => f.scanId && f.status === 'open').map((f) => f.scanId),
    ]);
    await Promise.all([...wanted].filter((id) => !scans.has(id)).map((id) => api(`/api/scans/${id}`).then((x) => scans.set(id, x)).catch(() => {})));
    if (!el || gen !== writeGen) return;
    const open = flags.filter((f) => f.status === 'open');
    const count = (sev) => open.filter((f) => f.severity === sev).length;
    paint(el.querySelector('#nb-sev'), open.length ? ['critical', 'high', 'medium', 'low'].filter((x) => count(x)).map((x) => `<span>${severityStatus(x)} <strong class="tabular">${count(x)}</strong></span>`).join('') : '', { fade: false });
    const phoneByPid = new Map(patients.map((p) => [p.id, p.phone || '']));
    const newFlagIds = prevFlags ? new Set(flags.filter((f) => !prevFlags.has(f.id)).map((f) => f.id)) : new Set();
    prevFlags = new Set(flags.map((f) => f.id));
    paint(el.querySelector('#nb-flags'), flags.length ? flags.map((f) => flagItem(f, newFlagIds.has(f.id), phoneByPid.get(f.patientId))).join('') : `<li>${empty('No open flags. Everyone is on track.')}</li>`, { fade: false });

    drawVerify();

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
      for (const sel of ['#nb-metrics', '#nb-flags', '#nb-verify', '#nb-misheard', '#nb-patients', '#nb-counts', '#nb-docs']) {
        const node = el.querySelector(sel);
        if (node) node.removeAttribute('aria-busy');
      }
      paint(el.querySelector('#nb-docs'), `<li>${errorBox()}</li>`);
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
  const meds = !closed && f.medicines && f.medicines.length ? `<p class="ct-flag-item__meds">On: ${esc(f.medicines.join(', '))}</p>` : '';
  const shot = f.scanId && scans.get(f.scanId);
  const photo = !closed && shot && shot.image
    ? `<div class="ct-flag-item__photo${f.type === 'sheet' ? ' ct-flag-item__photo--wide' : ''}">${sheetPages(shot.images || [shot.image], 'Photo the patient sent', 'Deleted when this flag is closed')}</div>` : '';
  const extra = closed ? '' : f.type === 'sheet' ? sheetFlag(f, shot) : f.type === 'report' ? reportFlag(f) : '';
  const isClosing = !closed && closing && closing.id === f.id;
  const form = isClosing ? `<div class="ct-outcome">
      <label>What was done<select class="ct-select" data-outcome="outcome">${Object.entries(outcomes || {}).map(([k, v]) => `<option value="${esc(k)}" ${closing.outcome === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label>${closing.outcome === 'no_action_needed' ? 'Why (needed)' : 'Note (optional)'}<input class="ct-input" data-outcome="reason" id="nb-reason-${esc(f.id)}" value="${esc(closing.reason)}" autocomplete="off"></label>
      <button class="ct-btn ct-btn--primary ct-btn--sm" type="button" data-act="close-save" data-id="${esc(f.id)}">${icon('check')}Close flag</button></div>` : '';
  const done = closed ? `<p class="small muted">${esc(f.note || 'Closed')}${f.outcomeReason ? `: ${esc(f.outcomeReason)}` : ''}, by ${esc(f.closedBy || 'nurse')}, ${when(f.closedAt)}</p>` : '';
  const edge = closed ? 'ct-flag-item--closed' : f.severity === 'critical' ? 'ct-flag-item--critical' : f.type === 'urgent' ? 'ct-flag-item--urgent' : '';
  return `<li class="ct-flag-item ${edge}${isNew ? ' ct-flag-item--enter' : ''}">
    <div class="ct-flag-item__head">${f.severity ? severityStatus(f.severity) : ''}${f.severity && f.type === 'urgent' ? '' : flagStatus(f)}<span class="ct-flag-item__name">${esc(f.patientName || '')}</span>${wait ? `<span class="ct-tag tabular">${esc(wait)}</span>` : ''}<span class="small muted">${when(f.createdAt)}</span></div>
    <div class="ct-flag-item__body"><p>${esc(f.reason)}</p>${words}${why}${photo}${meds}${countFacts(f)}${done}</div>
    <div class="ct-flag-item__action">${closed ? '' : `${callLink}<button class="ct-btn ct-btn--secondary ct-btn--sm" type="button" data-act="close" data-id="${esc(f.id)}" aria-expanded="${isClosing ? 'true' : 'false'}">${icon('check')}${isClosing ? 'Keep open' : 'Close'}</button>`}</div>
    ${extra ? `<div class="ct-flag-item__wide">${extra}</div>` : ''}
    ${form}
  </li>`;
}

// A prescription a patient sent that has no line to confirm one by one: the list that was read,
// and one button that says the list is right. A photo nobody could read says where to enter it.
function sheetFlag(f, scan) {
  if (!scan) return '';
  const lines = (scan.items || []).filter((i) => i.drug_name);
  if (!lines.length) return `<div class="ct-notice">${icon('info')}<p class="small">Read the medicines from the photo and add them at the <a href="#desk">Hospital desk</a> for this patient. Then close this flag.</p></div>`;
  return `${warningList(scan.warnings, { ack: `data-ack-sheet="${esc(scan.id)}"`, acked: sheetAcks.has(scan.id), ackText: 'I have checked this against the photo and it is right' })}
    <ul class="ct-rxrows">${lines.map(rxRow).join('')}</ul>
    <div class="ct-row"><button class="ct-btn ct-btn--primary ct-btn--sm" type="button" data-act="check-sheet" data-id="${esc(scan.id)}">${icon('check')}The list is right: show it to the patient</button>
      <span class="small muted">No calls are made for these.</span></div>`;
}
// A report with rows outside their printed range: the rows, and the file itself.
function reportFlag(f) {
  const doc = docs.find((x) => x.id === f.documentId);
  if (!doc) return '';
  const rows = (doc.read && doc.read.outside) || [];
  return `${rows.length ? resultsTable(rows, { caption: 'Results outside the range printed on the report' }) : ''}
    <p class="small">${doc.hasFile ? `<a href="/api/documents/${esc(doc.id)}/file" target="_blank" rel="noopener">Open the file</a>. ` : ''}All its results are under Reports and documents, below.</p>`;
}

// One kept document: what it is, what the report shows, and its results when opened.
function docItem(doc) {
  const open = docOpen === doc.id;
  const read = doc.read && doc.read.mode !== 'unread';
  const h = (doc.read && doc.read.header) || {};
  const facts = [h.lab, h.collected ? `sample taken ${dateLong(h.collected)}` : '', doc.sample ? 'sample report' : ''].filter(Boolean).join(', ');
  const rows = open ? (docRows.get(doc.id) || []) : [];
  const out = (doc.read && doc.read.summary && doc.read.summary.outside) || 0;
  return `<li class="ct-doc${open ? ' is-open' : ''}">
    <div class="ct-doc__head"><span><strong>${esc(doc.title)}</strong> <span class="ct-tag">${esc(doc.kindLabel)}</span><br>
        <span class="small muted">${esc(doc.patientName)}, added ${when(doc.at)} by ${esc(doc.by)}${doc.source !== 'desk' ? ', from the patient\'s phone' : ''}${facts ? `. ${esc(facts.charAt(0).toUpperCase() + facts.slice(1))}` : ''}</span></span>
      ${read ? (out ? `<span class="ct-status ct-status--later">${icon('question')}${out} outside range</span>` : `<span class="ct-status ct-status--taken">${icon('check')}None outside range</span>`) : `<span class="ct-status ct-status--pending">${icon('pending')}Not read</span>`}</div>
    <p class="small">${esc(reportSummary(doc))}${doc.nameDoubt ? ` <strong>The name on it reads ${esc(doc.nameDoubt)}: check it is this patient's.</strong>` : ''}${doc.read && doc.read.mode === 'fixture' ? ' Sample reading.' : ''}</p>
    <div class="ct-row">
      ${read ? `<button class="ct-btn ct-btn--secondary ct-btn--sm" type="button" data-act="doc-open" data-id="${esc(doc.id)}" aria-expanded="${open}">${open ? 'Hide the results' : 'Show all results'}</button>` : `<button class="ct-btn ct-btn--secondary ct-btn--sm" type="button" data-act="doc-read" data-id="${esc(doc.id)}">Try to read it again</button>`}
      ${doc.hasFile ? `<a class="ct-btn ct-btn--ghost ct-btn--sm" href="/api/documents/${esc(doc.id)}/file" target="_blank" rel="noopener">Open the file</a>` : ''}
      <a class="ct-btn ct-btn--ghost ct-btn--sm" href="#doctor?visit=${esc(doc.patientId)}&section=dr-visit">Visit pack</a>
      <button class="ct-btn ct-btn--ghost ct-btn--sm${docArmed === doc.id ? ' ct-hold is-armed' : ''}" type="button" data-act="doc-remove" data-id="${esc(doc.id)}" aria-label="${docArmed === doc.id ? `Press again to remove ${esc(doc.title)}. It cannot be undone` : `Remove ${esc(doc.title)}`}">${docArmed === doc.id ? 'Press again to remove' : 'Remove'}</button>
    </div>
    ${open ? (rows.length ? resultsTable(rows) : '<p class="small muted">No rows to show.</p>') : ''}</li>`;
}
async function addDocument(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  const pid = el.querySelector('#nb-d-patient').value;
  if (!pid) { toast('Choose the patient first.', 'error'); return; }
  const btn = el.querySelector('[data-act="doc-add"]');
  try {
    const d = await busy(btn, async () => post('/api/documents', { patientId: pid, file: await fileToKeep(file), name: file.name, source: 'desk', by: 'Nurse on duty' }));
    toast(d.duplicate ? 'That file is already kept for this patient.' : d.read && d.read.mode !== 'unread' ? `Kept. ${reportSummary(d)}` : 'Kept as a file. The app could not read the results from it.');
  } catch (err) { toast(err.message, 'error'); }
  refresh();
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
      <div class="small">${rx ? `${esc(rx.medicine)} ${esc(rx.dose)}, ${esc(rx.slots.join(', ') || 'times to choose')}, ${rx.daysNeeded ? 'days to enter' : `${rx.days} days`}` : 'No prescription'}</div>
      ${riskNote}
      <div class="small muted">${consentOk ? `${icon('shield')} Consent recorded by ${esc(p.consent.recordedBy)}, ${when(p.consent.at)}` : 'Consent missing'}</div>
    </div>
    <button class="ct-btn ct-btn--primary" type="button" data-act="verify" data-id="${esc(p.id)}" ${consentOk && rx ? '' : 'disabled'}>Verify</button></li>`;
}

// ---- a scanned sheet: the photo beside what was read, one medicine at a time ----------------
const hasSheet = (p) => (p.prescriptions || []).some((r) => r.status === 'draft_unverified' && r.scanId);

function draftRow(rx) {
  const e = draftEdits.get(rx.prescriptionId) || {};
  const val = (k, v) => esc(e[k] !== undefined ? e[k] : v);
  const slots = slotsNow(rx);
  const band = lineBand(rx);
  const low = band !== 'clear' || (rx.unclear || []).length > 0;
  const id = esc(rx.prescriptionId);
  const lowField = (k) => ((rx.unclear || []).includes(k) || (!(rx.unclear || []).length && low) ? 'ct-input--low' : '');
  const noTimes = !slots.length;
  const noDays = !(daysNow(rx) >= 1);
  const tags = [
    rx.highRiskFlag ? `<span class="ct-status ct-status--urgent">${icon('alert')}High risk</span>` : '',
    rx.score !== null || rx.confidence !== null ? bandChip(band, rx.score ?? Math.round(Number(rx.confidence) * 100)) : '',
  ].join(' ');
  const why = (rx.reasons || []).length ? rx.reasons : (rx.unclearWords || []).length ? [`Not sure of the ${rx.unclearWords.join(' and ')}`] : [];
  const others = (rx.alternatives || []).filter((n) => n && n !== (e.medicine !== undefined ? e.medicine : rx.medicine));
  return `<div class="ct-verify__rx ${rx.highRiskFlag ? 'ct-verify__rx--risk' : band === 'hard' ? 'ct-verify__rx--hard' : low ? 'ct-verify__rx--low' : ''}">
    <div class="ct-verify__foot"><span class="small muted">${rx.lineNo ? `Line ${esc(rx.lineNo)}. ` : ''}${rx.rawText ? `As written: <em>${esc(rx.rawText)}</em>` : 'Typed at the desk'}</span><span>${tags}</span></div>
    ${rx.meaning ? `<p><span class="small muted">Read as</span> ${esc(rx.meaning)}</p>` : ''}
    ${rx.instructions ? `<p class="small"><span class="muted">On the sheet:</span> ${esc(rx.instructions)}</p>` : ''}
    ${why.length ? `<ul class="ct-rxrow__why">${why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    ${rx.readNote ? `<p class="small ct-verify__note">${icon('question')}<span>${esc(rx.readNote)}</span></p>` : ''}
    ${rx.highRiskReason ? `<p class="small ct-verify__note ct-verify__note--risk">${icon('alert')}<span>${esc(rx.highRiskReason)}</span></p>` : ''}
    ${others.length ? `<p class="ct-row small"><span class="muted">The name could also be:</span>${others.map((n) => `<button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="alt" data-id="${id}" data-name="${esc(n)}">Use ${esc(n)}</button>`).join('')}</p>` : ''}
    <div class="ct-verify__fields">
      <label>Medicine<input class="ct-input ${lowField('drug_name')}" data-edit="medicine" data-rx="${id}" id="nb-e-med-${id}" value="${val('medicine', rx.medicine)}" autocomplete="off"></label>
      <label>Dose<input class="ct-input ${lowField('strength')}" data-edit="dose" data-rx="${id}" id="nb-e-dose-${id}" value="${val('dose', rx.dose)}" autocomplete="off"></label>
      <label>Days<input class="ct-input ${lowField('duration_days')}" data-edit="days" data-rx="${id}" id="nb-e-days-${id}" type="number" min="1" max="365" inputmode="numeric" value="${val('days', rx.daysNeeded ? '' : rx.days)}"${noDays ? ' aria-describedby="nb-e-days-why-' + id + '"' : ''}></label>
    </div>
    ${noDays ? `<p class="small ct-verify__note ct-verify__note--risk" id="nb-e-days-why-${id}">${icon('clock')}<span>The sheet gives no number of days for this medicine. Enter the days above: nothing is guessed.</span></p>` : ''}
    <div class="ct-verify__slots${noTimes ? ' ct-verify__slots--needed' : ''}" role="group" aria-label="Times of day for ${esc(rx.medicine)}">${cfg.slots.map((x) => `<label class="ct-choice"><input type="checkbox" data-edit="slot" data-rx="${id}" id="nb-e-${esc(x)}-${id}" value="${esc(x)}" ${slots.includes(x) ? 'checked' : ''}><span>${esc(SLOT_LABEL[x].replace(/^After /, rx.relation === 'before' ? 'Before ' : 'After '))}</span></label>`).join('')}</div>
    ${noTimes ? `<p class="small ct-verify__note ct-verify__note--risk">${icon('clock')}<span>The sheet gives no time of day for this medicine. Choose the times above: nothing is guessed.</span></p>` : ''}
    <div class="ct-verify__foot"><button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="reject-rx" data-id="${id}">Not on the sheet: remove</button>
      <button class="ct-btn ct-btn--secondary ct-btn--sm" type="button" data-act="confirm-rx" data-id="${id}">${icon('check')}Confirm this one</button></div>
  </div>`;
}

// The printed top of the sheet, for the nurse to check: the hospital name is said on every call.
function headStrip(scan) {
  const h = scan.header || {};
  const e = headEdits.get(scan.id) || {};
  const val = (k) => esc(e[k] !== undefined ? e[k] : h[k] || '');
  const changed = Object.keys(e).some((k) => String(e[k]).trim() !== String(h[k] || ''));
  const id = esc(scan.id);
  const doubt = (h.doubt || []).filter((k) => h.other && h.other[k]).map((k) => `The two readers read the ${k === 'patientName' ? 'patient name' : k} differently: ${h[k]} or ${h.other[k]}.`);
  const facts = [h.date ? `Dated ${dateLong(h.date)}` : 'No date read', h.validDays ? `valid for ${h.validDays} days` : '', h.patientName ? `written for ${h.patientName}` : ''].filter(Boolean).join(', ');
  const picked = (h.doctors || []).length > 1 && !h.doctor;
  return `<div class="ct-letterhead">
    <p class="ct-letterhead__title">From the top of the sheet</p>
    <div class="ct-form-grid">
      <label class="ct-field"><span class="ct-field__label">Hospital or clinic</span><input class="ct-input ${(h.doubt || []).includes('hospital') || !h.hospital ? 'ct-input--low' : ''}" id="nb-h-hospital-${id}" data-head="hospital" data-scan="${id}" value="${val('hospital')}" autocomplete="off" placeholder="Not read from the sheet"></label>
      <label class="ct-field"><span class="ct-field__label">Doctor</span><input class="ct-input ${(h.doubt || []).includes('doctor') || picked ? 'ct-input--low' : ''}" id="nb-h-doctor-${id}" data-head="doctor" data-scan="${id}" value="${val('doctor')}" autocomplete="off" placeholder="${picked ? `One of: ${esc(h.doctors.join(', '))}` : 'Not read from the sheet'}" ${(h.doctors || []).length ? `list="nb-h-doctors-${id}"` : ''}>
        ${(h.doctors || []).length ? `<datalist id="nb-h-doctors-${id}">${h.doctors.map((d) => `<option value="${esc(d)}"></option>`).join('')}</datalist>` : ''}</label>
    </div>
    <p class="small">${esc(facts)}. Calls about these medicines say they are from <strong>${esc(e.hospital !== undefined ? e.hospital || 'the usual hospital name' : h.hospital || 'the usual hospital name')}</strong>.</p>
    ${doubt.map((d) => `<p class="small ct-verify__note">${icon('question')}<span>${esc(d)}</span></p>`).join('')}
    ${changed ? `<div class="ct-row"><button class="ct-btn ct-btn--secondary ct-btn--sm" type="button" data-act="save-head" data-id="${id}">Save the corrected name</button><span class="small muted">The change is kept with your name.</span></div>` : ''}
  </div>`;
}

// Things put on the skin or hair: no dose to check, so each is one short row saying how often and
// when, and one question covers them all: does the patient want reminders for these?
function putOnCard(list, scanId) {
  if (!list.length) return '';
  const sid = esc(scanId || '');
  const no = remindAsk.get(scanId || '') === 'no';
  const row = (rx) => {
    const e = draftEdits.get(rx.prescriptionId) || {};
    const name = e.medicine !== undefined ? e.medicine : rx.medicine;
    const id = esc(rx.prescriptionId);
    const others = (rx.alternatives || []).filter((n) => n && n !== name);
    const band = lineBand(rx);
    return `<li class="ct-puton__item"><div class="ct-stack--sm">
        <p><strong>${esc(name)}${rx.dose ? ` ${esc(rx.dose)}` : ''}</strong>${rx.form && !new RegExp(rx.form.split(' ').pop(), 'i').test(name) ? ` <span class="small muted">${esc(rx.form)}</span>` : ''}</p>
        <p class="small">${esc([rx.often, whenPutOn(rx), rx.daysNeeded ? '' : `for ${rx.days} days`].filter(Boolean).join(', '))}</p>
        ${rx.daysNeeded ? `<label class="ct-puton__days small">For how many days? The sheet does not say.<input class="ct-input ct-input--low" data-edit="days" data-rx="${id}" type="number" min="1" max="365" inputmode="numeric" value="${esc(e.days !== undefined ? e.days : '')}"></label>` : ''}
        ${rx.instructions ? `<p class="small muted">On the sheet: ${esc(rx.instructions)}</p>` : ''}
        ${others.length ? `<p class="ct-row small"><span class="muted">Could also be:</span>${others.map((n) => `<button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="alt" data-id="${id}" data-name="${esc(n)}">Use ${esc(n)}</button>`).join('')}</p>` : ''}
      </div>
      <div class="ct-row">${rx.score !== null && rx.score !== undefined ? bandChip(band, rx.score) : ''}<button class="ct-btn ct-btn--ghost ct-btn--sm" type="button" data-act="reject-rx" data-id="${id}">Remove</button></div></li>`;
  };
  return `<section class="ct-puton" aria-label="Put on the skin or hair">
      <div class="ct-puton__head"><h3>Put on the skin or hair: ${list.length}</h3><span class="small muted">Nothing to swallow, so no dose: how often, and when</span></div>
      <ul class="ct-puton__list">${list.map(row).join('')}</ul>
      <fieldset class="ct-fieldset"><legend>Does the patient want reminders for ${list.length === 1 ? 'this' : 'these'}?</legend>
        <div class="ct-choices">
          <label class="ct-choice"><input type="radio" name="remind-${sid}" data-remind="${sid}" value="yes" ${no ? '' : 'checked'}><span>Yes, remind them</span></label>
          <label class="ct-choice"><input type="radio" name="remind-${sid}" data-remind="${sid}" value="no" ${no ? 'checked' : ''}><span>No, only list them</span></label>
        </div>
        <span class="small muted">Ask the patient. They can switch each one on or off later on their own phone.</span></fieldset>
    </section>`;
}
const PUT_ON_WHEN = { breakfast: 'in the morning', lunch: 'in the afternoon', dinner: 'in the evening', night: 'at night' };
const whenPutOn = (rx) => { const w = (rx.slots || []).map((x) => PUT_ON_WHEN[x]).filter(Boolean); return w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`; };

function sheetItem(p) {
  const l = cfg.langs.find((x) => x.code === p.lang);
  const drafts = p.prescriptions.filter((r) => r.status === 'draft_unverified');
  const taken = drafts.filter((r) => !r.optional);
  const putOn = drafts.filter((r) => r.optional);
  const scan = scans.get((drafts.find((r) => r.scanId) || {}).scanId);
  const consentOk = p.consent && p.consent.calls && p.consent.stopInfo;
  const quiet = scan ? (scan.items || []).filter((i) => i.drug_name && i.schedule && !['timed', 'applied'].includes(i.schedule)) : [];
  const noCalls = quiet.length
    ? `<details class="ct-samples"><summary>${quiet.length} on this sheet with no calls: only when needed, or put on the skin or hair</summary><ul class="ct-rxrows">${quiet.map(rxRow).join('')}</ul>
        <p class="small muted">These are shown to the patient once every medicine above is confirmed.</p></details>` : '';
  const from = scan ? `${scan.source === 'nurse_scan' ? 'Photographed at the desk' : 'Sent from the patient\'s phone'} by ${esc(scan.by || '')}, ${when(scan.at)}. ${esc(readBy(scan.mode, scan.provider))}.` : '';
  const photo = scan && scan.image
    ? sheetPages(scan.images || [scan.image], `Photo of the prescription sheet for ${p.name}`, 'Deleted once every line is checked')
    : `<div class="ct-sheet ct-sheet--gone">No photo for these drafts. Check them against the paper sheet.</div>`;
  const sample = scan && scan.mode === 'fixture' ? `<div class="ct-notice ct-notice--warn">${icon('info')}<p class="small"><strong>Sample reading.</strong> ${scan.sampleSheet ? 'This is a sample sheet with its reading written out by hand, so the demo runs the same every time.' : 'No reader key is set on this server, so these lines are a sample and not what the photo says. Compare each one with the photo, or remove them.'}</p></div>` : '';
  return `<article class="ct-verify" data-patient="${esc(p.id)}" aria-label="Prescription to check for ${esc(p.name)}">
    <div class="ct-verify__head">
      <div class="ct-verify__who"><strong>${esc(p.name)}</strong>${p.age ? `, ${esc(p.age)}` : ''}, ${esc(l ? l.name : p.lang)} ${langTag(l)}</div>
      <span class="ct-verify__consent ct-status ct-status--${consentOk ? 'taken' : 'urgent'}">${icon(consentOk ? 'shield' : 'alert')}${consentOk ? `Consent recorded by ${esc(p.consent.recordedBy)}` : 'Consent missing: record it at the desk first'}</span>
      <p class="small muted ct-verify__from">${from}</p>
    </div>
    <div class="ct-rxread">${photo}
      <div class="ct-stack">${sample}${scan ? headStrip(scan) : ''}
        ${scan ? warningList(scan.warnings, { ack: scan.confirmed ? '' : `data-ack-sheet="${esc(scan.id)}"`, acked: sheetAcks.has(scan.id), ackText: 'I have checked this against the photo and it is right' }) : ''}
        ${scan && scan.confirmed ? `<p class="ct-reading__line muted">${icon('check')}<span>Settled by ${esc(scan.confirmed.by)}, ${when(scan.confirmed.at)}.</span></p>` : ''}
        ${scan ? sheetScore(scan.sheet) : ''}
        ${taken.map(draftRow).join('')}${putOnCard(putOn, scan ? scan.id : '')}${noCalls}
        <div class="ct-verify__foot ct-actionbar"><span class="small"><strong>${drafts.length} ${drafts.length === 1 ? 'line' : 'lines'}</strong>${drafts.filter(mustCheck).length ? `<span class="muted">, ${drafts.filter(mustCheck).length} to look at twice</span>` : ''}</span>
          <button class="ct-btn ct-btn--primary" type="button" data-act="confirm-all" data-sheet="${esc(scan ? scan.id : '')}" data-ids="${esc(drafts.map((r) => r.prescriptionId).join(','))}" ${consentOk ? '' : 'disabled'}>${icon('check')}OK: confirm all ${drafts.length}${taken.length ? ' and start calls' : ''}</button></div>
      </div>
    </div>
  </article>`;
}
