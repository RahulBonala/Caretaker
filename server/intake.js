'use strict';
// Prescription upload: text (from Sarvam Document AI or typed) to an editable draft, and the
// reviewed draft to a patient that waits for a nurse, exactly like the hospital desk.
// Rule: never invent. A value that is not in the prescription text stays blank for a person to fill.
const T = require('./time');
const M = require('./model');
const lang = require('./lang');
const R = require('./routines');

const WORD_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, sixty: 60, ninety: 90 };
const FORM_RE = /^(?:tab(?:let)?s?|cap(?:sule)?s?|syp|syr(?:up)?|inj(?:ection)?|oint(?:ment)?|drops?|susp(?:ension)?)\.?\s+/i;
const STRENGTH_RE = /(\d+(?:\.\d+)?)\s*(mg|mcg|ml|g|iu|%)(?![a-z])/i;
const HEADER_RE = /^(?:patient|pt\.?|name|age|sex|date|rx|diagnosis|dx|advice|address|phone|mobile|reg(?:istration)?|ip|op|uhid)\b/i;

// "1-0-1" style: morning, afternoon, night.
function patternSlots(line) {
  const m = line.match(/\b([0-9](?:\.5|\/2)?)\s*-\s*([0-9](?:\.5|\/2)?)\s*-\s*([0-9](?:\.5|\/2)?)\b/);
  if (!m) return null;
  const n = (x) => (x.includes('/') || x.includes('.') ? 0.5 : Number(x));
  const vals = [n(m[1]), n(m[2]), n(m[3])];
  const slots = [];
  if (vals[0] > 0) slots.push('breakfast');
  if (vals[1] > 0) slots.push('lunch');
  if (vals[2] > 0) slots.push('dinner');
  const nonzero = vals.filter((v) => v > 0);
  const count = nonzero.length && nonzero.every((v) => v === nonzero[0]) && Number.isInteger(nonzero[0]) ? nonzero[0] : null;
  return { slots, count, raw: m[0] };
}

function wordSlots(t) {
  const slots = new Set();
  if (/\b(breakfast|morning|am)\b/.test(t)) slots.add('breakfast');
  if (/\b(lunch|afternoon|noon)\b/.test(t)) slots.add('lunch');
  if (/\b(dinner|evening|supper)\b/.test(t)) slots.add('dinner');
  if (/\b(night|bedtime|nightly|hs)\b/.test(t)) slots.add('night');
  return T.SLOT_ORDER.filter((s) => slots.has(s));
}

function clockTimes(line) {
  const out = [];
  const re = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?![a-z])|\b(\d{1,2}):(\d{2})\b/gi;
  let m;
  while ((m = re.exec(line))) {
    let h; let mi;
    if (m[3]) {
      h = Number(m[1]) % 12 + (/^p/i.test(m[3]) ? 12 : 0);
      mi = Number(m[2] || 0);
    } else { h = Number(m[4]); mi = Number(m[5]); }
    if (h < 24 && mi < 60) out.push(`${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`);
  }
  return [...new Set(out)];
}

function daysOf(t) {
  let m = t.match(/(\d+)\s*(?:days?|d)\b/);
  if (m) return Number(m[1]);
  if ((m = t.match(/(\d+)\s*weeks?\b/))) return Number(m[1]) * 7;
  if ((m = t.match(/(\d+)\s*months?\b/))) return Number(m[1]) * 30;
  return null;
}

function doseCountOf(t) {
  const m = t.match(/\b(\d+)\s*(?:tabs?|tablets?|caps?|capsules?|puffs?|drops?)\b/);
  return m ? Number(m[1]) : null;
}

const emptyItem = () => ({ medicine: '', strength: '', doseCount: null, slots: [], times: [], days: null, type: 'call', kind: 'medicine', relation: 'after', note: '' });

// One line of a prescription to an item, or null if the line is not a medicine or care task.
function parseItemLine(raw) {
  let line = raw.replace(/^\s*(?:\d+\s*[.)]|[-*•])\s*/, '').trim();
  if (!line || HEADER_RE.test(line) || /^dr\.?\s/i.test(line)) return null;
  const routine = R.isRoutine(line);
  const hasForm = FORM_RE.test(line);
  const strength = line.match(STRENGTH_RE);
  if (!routine && !hasForm && !strength) return null;
  const item = emptyItem();
  const lower = line.toLowerCase().replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|fifteen|twenty|thirty|sixty|ninety)\b/g, (w) => WORD_NUM[w]);
  const pat = patternSlots(lower);
  const times = clockTimes(lower);
  // Words like "morning" are read after the 1-0-1 pattern and the clock times are taken out.
  let rest = lower;
  if (pat) rest = rest.replace(pat.raw, ' ');
  rest = rest.replace(/\b\d{1,2}(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.)(?![a-z])|\b\d{1,2}:\d{2}\b/g, ' ');
  item.slots = [...new Set([...(pat ? pat.slots : []), ...wordSlots(rest)])];
  item.slots = T.SLOT_ORDER.filter((s) => item.slots.includes(s));
  item.times = times;
  if (/\bbefore\b/.test(rest)) item.relation = 'before';
  item.days = daysOf(rest);
  item.doseCount = (pat && pat.count) || doseCountOf(rest);
  if (strength) item.strength = `${strength[1]} ${strength[2]}`.replace(/ %$/, '%');
  // The name: after the dosage form, up to the strength, a number or a timing word.
  let name = line.replace(FORM_RE, '');
  const cut = name.search(/\d|\b(after|before|at|for|apply|once|twice|thrice|daily|every|each|morning|night|evening|bedtime|x)\b/i);
  if (cut > 0) name = name.slice(0, cut);
  name = name.replace(/[,;:(]+\s*$/, '').replace(/\s+/g, ' ').trim();
  if (/^[?\s.]*$/.test(name)) name = '';
  item.medicine = name;
  if (routine) {
    item.kind = 'routine';
    item.type = 'notify';
  }
  return item;
}

// The whole text to a draft. Header lines give the patient, hospital and doctor.
function parsePrescriptionText(text) {
  const draft = { patientName: '', hospital: '', doctor: '', items: [] };
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m;
    if (!draft.patientName && (m = line.match(/^(?:patient(?:'s)?\s*name|patient|pt\.?\s*name|name)\s*[:\-]\s*(.+)$/i))) {
      draft.patientName = m[1].split(/\s{2,}|\b(?:age|sex|gender|date)\b|,/i)[0].trim();
      continue;
    }
    if (!draft.doctor && (m = line.match(/\b(dr\.?\s+[a-z][a-z. ]*[a-z])/i))) {
      draft.doctor = m[1].replace(/\s+/g, ' ').trim();
      if (/^dr\.?\s/i.test(line)) continue;
    }
    if (!draft.hospital && /\b(hospital|clinic|medical cent(?:re|er)|nursing home|health cent(?:re|er))\b/i.test(line)) {
      draft.hospital = line.split(/,|\|/).find((part) => /\b(hospital|clinic|medical|nursing|health)\b/i.test(part)).trim();
      continue;
    }
    const item = parseItemLine(line);
    if (item) draft.items.push(item);
  }
  return finishDraft(draft);
}

// Marks what a person must still fill or check, and enforces notify-only tasks.
function finishDraft(draft) {
  for (const it of draft.items) {
    if (R.isNotifyOnly(it.medicine)) { it.type = 'notify'; it.kind = 'routine'; }
    const blank = [];
    if (!it.medicine) blank.push('medicine');
    if (!it.slots.length && !it.times.length) blank.push('timing');
    if (it.type === 'call') {
      if (!it.days) blank.push('days');
      if (!it.doseCount) blank.push('doseCount');
    }
    it.blank = blank;
  }
  return draft;
}

// ---- model output: copy only what the source text supports
const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();
function inText(value, text) {
  const v = squash(value);
  return !!v && ` ${squash(text)} `.includes(` ${v} `);
}
function numberInText(n, text) {
  if (!(Number(n) > 0)) return false;
  const words = Object.keys(WORD_NUM).filter((w) => WORD_NUM[w] === Number(n));
  const t = ` ${squash(text)} `;
  return t.includes(` ${Number(n)} `) || new RegExp(`\\D${Number(n)}\\D`).test(text) || words.some((w) => t.includes(` ${w} `));
}

// A day count must be written as days, weeks or months in the text, not just any number.
function daysInText(n, text) {
  const d = Number(n);
  if (!(d > 0)) return false;
  const t = String(text || '').toLowerCase().replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|fifteen|twenty|thirty|sixty|ninety)\b/g, (w) => WORD_NUM[w]);
  const re = /(\d+)\s*(days?|d\b|weeks?|months?)/g;
  let m;
  while ((m = re.exec(t))) {
    const mult = /^w/.test(m[2]) ? 7 : /^m/.test(m[2]) ? 30 : 1;
    if (Number(m[1]) * mult === d) return true;
  }
  return false;
}

// Turns a model's JSON into a draft. Any name, strength or number that is not in the source text
// is dropped, so a person fills it in.
function groundDraft(raw, text) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const keep = (v) => (typeof v === 'string' && inText(v, text) ? v.trim() : '');
  const draft = { patientName: keep(r.patientName), hospital: keep(r.hospital), doctor: keep(r.doctor), items: [] };
  for (const x of Array.isArray(r.items) ? r.items : []) {
    if (!x || typeof x !== 'object') continue;
    const it = emptyItem();
    it.medicine = keep(x.medicine);
    it.strength = typeof x.strength === 'string' && STRENGTH_RE.test(x.strength) && numberInText(x.strength.match(STRENGTH_RE)[1], text) ? x.strength.trim() : '';
    it.doseCount = numberInText(x.doseCount, text) ? Number(x.doseCount) : null;
    it.days = daysInText(x.days, text) ? Number(x.days) : null;
    for (const tm of Array.isArray(x.timing) ? x.timing : []) {
      if (tm && T.SLOT_ORDER.includes(tm.slot) && !it.slots.includes(tm.slot)) it.slots.push(tm.slot);
      if (tm && /^\d{2}:\d{2}$/.test(tm.time || '') && numberInText(Number(tm.time.slice(0, 2)) % 12 || 12, text) && !it.times.includes(tm.time)) it.times.push(tm.time);
    }
    it.slots = T.SLOT_ORDER.filter((s) => it.slots.includes(s));
    it.note = typeof x.note === 'string' ? x.note.slice(0, 200) : '';
    if (R.isRoutine(it.medicine)) { it.kind = 'routine'; it.type = 'notify'; }
    draft.items.push(it);
  }
  return finishDraft(draft);
}

// ---- save: the same patient record the desk makes, waiting for a nurse
const bad = (msg) => Object.assign(new Error(msg), { userError: true });

function createPatient(d, b) {
  const name = String(b.name || '').trim();
  if (!name) throw bad('Name is required');
  if (!lang.codes().includes(b.lang)) throw bad('Choose a language');
  const consent = b.consent || {};
  if (!consent.calls || !consent.stopInfo) throw bad('Both consent boxes must be ticked');
  const recordedBy = String(consent.recordedBy || '').trim();
  if (!recordedBy) throw bad('Enter the name of the nurse recording consent');
  const p = {
    id: M.nextId(d, 'pat'), name, age: Number(b.age) || null, lang: b.lang,
    phoneType: b.phoneType === 'smart' ? 'smart' : 'keypad', phone: String(b.phone || '').trim(),
    notes: String(b.notes || '').trim(), shareWithFamily: !!b.shareWithFamily,
    family: { name: String((b.family && b.family.name) || '').trim(), relation: String((b.family && b.family.relation) || '').trim(),
      phone: String((b.family && b.family.phone) || '').trim(), note: '' },
    consent: { calls: true, stopInfo: true, language: b.lang, recordedBy, at: d.clock },
    verified: false, callsStopped: false, createdAt: d.clock,
  };
  d.patients.push(p);
  return p;
}

// A clock time belongs to the meal slot it is nearest to, and keeps its own time.
function slotForTime(hhmm) {
  if (hhmm < '11:00') return 'breakfast';
  if (hhmm < '16:00') return 'lunch';
  if (hhmm < '21:30') return 'dinner';
  return 'night';
}

function cleanItem(x, i) {
  const it = x && typeof x === 'object' ? x : {};
  const title = String(it.medicine || it.title || '').trim();
  const where = title || `Item ${i + 1}`;
  if (!title) throw bad(`${where}: enter the medicine or task name`);
  const slots = (Array.isArray(it.slots) ? it.slots : []).filter((s) => T.SLOT_ORDER.includes(s));
  const times = [...new Set((Array.isArray(it.times) ? it.times : []).map(String).filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)))];
  if (!slots.length && !times.length) throw bad(`${where}: choose at least one time`);
  let type = it.type === 'notify' ? 'notify' : 'call';
  if (R.isNotifyOnly(title)) type = 'notify';
  const days = it.days === null || it.days === undefined || it.days === '' ? null : Math.round(Number(it.days));
  if (days !== null && !(days >= 1 && days <= 365)) throw bad(`${where}: days must be between 1 and 365`);
  const doseCount = it.doseCount === null || it.doseCount === undefined || it.doseCount === '' ? null : Number(it.doseCount);
  if (type === 'call') {
    if (days === null) throw bad(`${where}: enter the number of days`);
    if (!(doseCount > 0 && doseCount <= 10)) throw bad(`${where}: enter how many to take each time`);
  }
  return { title, strength: String(it.strength || '').trim(), doseCount, slots, times, days, type,
    kind: it.kind === 'routine' || R.isRoutine(title) ? 'routine' : 'medicine', relation: it.relation === 'before' ? 'before' : 'after', note: String(it.note || '').trim().slice(0, 200) };
}

// Saves a reviewed draft: the patient (unverified), one prescription per call item, and the
// notify-only routines. Nothing is called until a nurse verifies, as on the desk.
function saveReviewed(d, body) {
  const b = body || {};
  const items = (Array.isArray(b.items) ? b.items : []).map(cleanItem);
  if (!items.length) throw bad('Add at least one medicine or care task');
  const p = createPatient(d, b.patient ? { ...b.patient, consent: b.consent } : b);
  const hospital = String((b.patient && b.patient.hospital) || b.hospital || '').trim();
  if (hospital) p.hospital = hospital;
  const doctor = String((b.patient && b.patient.doctor) || b.doctor || '').trim();
  if (doctor) p.doctor = doctor;
  p.source = 'upload';
  const prescriptions = [];
  const routines = [];
  for (const it of items) {
    if (it.type === 'call') {
      const timed = {};
      const slots = new Set(it.slots);
      for (const t of it.times) { const s = slotForTime(t); slots.add(s); timed[s] = t; }
      const rx = { id: M.nextId(d, 'rx'), patientId: p.id, medicine: it.title, dose: it.strength,
        slots: T.SLOT_ORDER.filter((s) => slots.has(s)), days: it.days, relation: it.relation,
        startDate: T.dateOf(d.clock), tablets: it.doseCount, verified: false, createdAt: d.clock, source: 'upload' };
      if (Object.keys(timed).length) rx.times = timed;
      d.prescriptions.push(rx);
      prescriptions.push(rx);
    } else {
      routines.push(R.addRoutine(d, p.id, it));
    }
  }
  return { patient: p, prescriptions, routines };
}

module.exports = { parsePrescriptionText, parseItemLine, groundDraft, finishDraft, saveReviewed, createPatient, slotForTime, cleanItem };
