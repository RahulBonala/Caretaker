'use strict';
// What happens to the state when a patient uses the phone lens. A dose check-in on the lens is
// the dose call itself, answered through the phone's camera screen and microphone: the same
// questions, the same rules, and a dose logged only after the read-back yes. Everything a patient
// shows or says is written down as self reported.
const M = require('./model');
const flow = require('./flow');

const userError = (msg) => Object.assign(new Error(msg), { userError: true });
// The prescriptions a nurse has checked and that are still running.
const liveRx = (p) => (r) => r.patientId === p.id && r.verified && r.status !== 'cancelled' && r.status !== 'converted';

function selfReport(d, r) {
  const list = (d.selfReports = d.selfReports || []);
  // For a young child, what the phone hears and sees comes from the parent or carer holding it.
  const row = { id: M.nextId(d, 'sr'), at: d.clock, ...r, ...(M.carerAnswers(M.patient(d, r.patientId)) ? { byCarer: true } : {}) };
  list.push(row);
  if (list.length > 300) list.shift();
  return row;
}

function lensStart(d, p, offline = false) {
  const c = flow.startNext(d, p.id);
  if (c.status !== 'ringing') throw userError('A call is already open for this patient. Finish it on the Patient phone first.');
  flow.answer(d, c);
  c.lens = true;
  c.lensOffline = !!offline;
  c.transcript.push({ who: 'system', text: offline ? 'Answered on the phone lens with no network. Sent when the phone was back online.' : 'Answered on the phone lens.', at: d.clock });
  return c;
}
// When a lens check-in ends, what was said and how it ended is written down as self reported.
function lensDone(d, c) {
  if (!c || !c.lens || c.status !== 'ended' || c.lensReported) return null;
  c.lensReported = true;
  const sl = M.slot(d, c.slotId);
  const rx = sl ? M.rxOf(d, sl.prescriptionId) : null;
  return selfReport(d, { patientId: c.patientId, kind: 'checkin', via: 'lens', offline: !!c.lensOffline, result: c.outcome, slot: sl ? sl.slot : null,
    medicine: rx ? rx.medicine : null, logged: !!(sl && sl.status === 'taken'), callId: c.id,
    words: c.transcript.filter((t) => t.who === 'patient' && t.text).map((t) => String(t.text).slice(0, 120)).slice(0, 8) });
}
// The same check-in answered with no network: the answers were kept on the phone and arrive
// together. They go through the call flow one by one, exactly as if they had been said live.
function lensCheckin(d, p, ev) {
  let c;
  try { c = lensStart(d, p, !!ev.offline); } catch (err) { return { result: 'none', message: err.message }; }
  for (const text of (Array.isArray(ev.replies) ? ev.replies : []).slice(0, 6)) {
    if (c.status === 'ended') break;
    flow.reply(d, c, { text: String(text || '').slice(0, 300), via: ev.spoken ? 'voice' : 'typed' });
  }
  if (c.status !== 'ended') flow.hangUp(d, c);
  lensDone(d, c);
  const sl = M.slot(d, c.slotId);
  const rx = sl ? M.rxOf(d, sl.prescriptionId) : null;
  return { result: c.outcome, callId: c.id, slot: sl ? sl.slot : null, medicine: rx ? rx.medicine : null, logged: !!(sl && sl.status === 'taken'), status: sl ? sl.status : null };
}

module.exports = { liveRx, selfReport, lensStart, lensDone, lensCheckin };
