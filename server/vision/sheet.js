'use strict';
// A prescription sheet after a reader has looked at it: each line put into the fixed 13-field
// form, the letterhead (hospital, doctor, date, patient), what each line means in plain words,
// and the checks a person would make before trusting it. Nothing here calls a model.
const { parseRx } = require('../rxparse');
const { tidy, plainDashes, dayFirstDate, daysBetween, sameName, similar, numbers, table } = require('./text');
const L = require('./lexicon');
const { scoreLine, scoreSheet, bandOf, missingOf, PAGE_WORDS, FIELD_WORDS, CLEAR } = require('./score');

const SCHEMA_KEYS = ['drug_name', 'raw_text', 'strength', 'unit', 'form', 'frequency_code', 'meal_timing', 'duration_days', 'is_sos_prn', 'confidence', 'high_risk_flag', 'high_risk_reason', 'needs_review'];
// Written in frequency_code when a line gives no time of day. The reader never makes one up.
const NO_TIMES = 'AS_DIRECTED';
const KNOWN_FREQ = ['OD', 'BD', 'BID', 'TDS', 'TID', 'QID', 'HS', 'SOS'];
const UNIT_RE = /(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)\s*(mg|mcg|ml|g|iu|units?|%)(?![a-z])/i;

const MEAL_TIMINGS = ['before', 'after', 'with_food'];
// A medicine name as text and nothing else: letters of any script, digits and the few marks names
// carry. Whatever a reader or a browser sends, nothing that could be markup is kept in a name.
const medName = (v) => tidy(v, 80).replace(/[^\p{L}\p{M}\p{N}\s.,&'()/+%-]/gu, '').replace(/\s+/g, ' ').trim();

function detectMealTiming(text) {
  const t = String(text || '');
  const low = t.toLowerCase();
  if (/\b(before\s*(?:food|meal|breakfast|lunch|dinner)|empty\s*stomach|ac)\b/.test(low) || /\bBF\b/.test(t)) return 'before';
  if (/\b(with\s*(?:food|meal|meals))\b/.test(low)) return 'with_food';
  return 'after';
}

function slotsFromItem(item) {
  const freq = String((item && item.frequency_code) || '').toUpperCase();
  if (freq === NO_TIMES) return [];
  const raw = String((item && item.raw_text) || '').toLowerCase();
  if (/^([0-9])-([0-9])-([0-9])/.test(freq)) {
    const [, m, a, n, late] = freq.match(/^([0-9])-([0-9])-([0-9])(?:-([0-9]))?/);
    const out = [];
    if (Number(m) > 0) out.push('breakfast');
    if (Number(a) > 0) out.push('lunch');
    if (Number(n) > 0) out.push(/\b(bedtime|hs)\b/.test(raw) && !late ? 'night' : 'dinner');
    if (Number(late) > 0) out.push('night');
    if (out.length) return out;
  }
  if (freq === 'TDS' || freq === 'TID') return ['breakfast', 'lunch', 'dinner'];
  if (freq === 'BD' || freq === 'BID') return ['breakfast', 'dinner'];
  if (freq === 'HS') return ['night'];
  if (freq === 'OD') return ['breakfast'];
  if (freq === 'QID') return ['breakfast', 'lunch', 'dinner', 'night'];
  const parsed = parseRx(raw);
  if (parsed && parsed.slots && parsed.slots.length) return parsed.slots;
  return ['breakfast', 'dinner'];
}

// One line in the fixed form. A typed or dictated line with no time words has always meant morning
// and night here. strict is for a sheet read from a photo: a line with no time of day keeps
// NO_TIMES instead, so no schedule is ever made up from a photo.
function normalizeVisionItem(raw = {}, { strict = false } = {}) {
  const rawText = tidy(raw.raw_text || raw.rawText || raw.text || '', 300);
  const parsed = rawText ? parseRx(rawText) : { medicine: null, dose: null, slots: [], days: null, relation: 'after' };
  const given = UNIT_RE.exec(String(raw.strength || '')) || [];
  const inText = UNIT_RE.exec(rawText) || [];
  // From a photo, a dose is only what the reader gave or a number with its unit in the line: a
  // bare number ("1 - 0") is a dose mark, and a missing unit is left missing, never taken as mg.
  const strengthMatch = given[1] || (raw.strength && String(raw.strength)) || (!strict && parsed.dose && parsed.dose.split(/\s+/)[0]) || inText[1] || '';
  const unitMatch = (raw.unit && String(raw.unit)) || given[2] || (!strict && parsed.dose && parsed.dose.split(/\s+/)[1]) || inText[2] || (strengthMatch && !strict ? 'mg' : '');
  const cleanStrength = tidy(strengthMatch, 20).replace(/\s+/g, '').replace(/\.0+$/, '');
  const cleanUnit = tidy(unitMatch, 10).toLowerCase();

  let drugName = medName(raw.drug_name || raw.medicine || parsed.medicine || '');
  drugName = drugName.replace(/^(?:(?:tab(?:let)?s?|cap(?:sule)?s?|syp|syr(?:up)?|inj(?:ection)?|drops?|oint(?:ment)?)\.?\s+|[tc]\.\s*)/i, '').trim();
  if (drugName) drugName = drugName.replace(/\b\w/g, (c) => c.toUpperCase());

  const freqGiven = plainDashes(raw.frequency_code || '').replace(/\s+/g, '').toUpperCase();
  const isSos = typeof raw.is_sos_prn === 'boolean' ? raw.is_sos_prn : L.SOS_RE.test(rawText) || freqGiven === 'SOS';
  const form = L.formOf(raw.form, raw.drug_name || raw.medicine || parsed.medicine || '', rawText);
  let frequencyCode = freqGiven;
  if (!/^\d-\d-\d(?:-\d)?$/.test(frequencyCode) && !KNOWN_FREQ.includes(frequencyCode)) {
    const f = L.frequencyOf(`${raw.frequency_code || ''} ${rawText}`);
    if (f.marks || (f.found && !isSos)) frequencyCode = f.code;
    else if (isSos) frequencyCode = 'SOS';
    else frequencyCode = strict ? NO_TIMES : '1-0-1';
  }
  const mealTiming = MEAL_TIMINGS.includes(raw.meal_timing) ? raw.meal_timing : raw.relation === 'before' ? 'before' : detectMealTiming(rawText);

  const rawDays = [raw.duration_days, raw.days, parsed.days, L.durationOf(rawText)].find((v) => v !== undefined && v !== null && v !== '');
  const durationDays = Number.isFinite(Number(rawDays)) && Number(rawDays) >= 1 ? Math.min(365, Math.round(Number(rawDays))) : null;

  const rawConf = typeof raw.confidence === 'number' && Number.isFinite(raw.confidence) ? raw.confidence : (drugName && cleanStrength && durationDays ? 0.9 : 0.65);
  const confidence = Math.max(0, Math.min(1, Number(rawConf.toFixed(2))));

  const risk = L.checkHighRisk(drugName, rawText, cleanStrength, cleanUnit);
  const highRiskFlag = Boolean(raw.high_risk_flag || risk.high_risk_flag);
  const highRiskReason = tidy(raw.high_risk_reason, 240) || risk.high_risk_reason || null;
  const needsReview = Boolean(raw.needs_review || highRiskFlag || isSos || confidence < 0.75 || !drugName || !cleanStrength || !durationDays);

  return {
    drug_name: drugName,
    raw_text: rawText || `${drugName} ${cleanStrength} ${cleanUnit}`.trim(),
    strength: cleanStrength,
    unit: cleanUnit,
    form,
    frequency_code: frequencyCode,
    meal_timing: mealTiming,
    duration_days: durationDays,
    is_sos_prn: isSos,
    confidence,
    high_risk_flag: highRiskFlag,
    high_risk_reason: highRiskReason,
    needs_review: needsReview,
  };
}

function parseMedicationLine(line, defaultConfidence = 0.9) {
  const clean = String(line || '').replace(/^\s*(?:\d+\s*[.)]|[-*])\s*/, '').trim();
  if (!clean) return null;
  return normalizeVisionItem({ raw_text: clean, confidence: defaultConfidence });
}
// A sheet has a handful of lines. Anything longer is not a prescription, and is cut here so that no
// later step has to work through it.
const MAX_LINES = 30;
const MAX_TEXT = 8000;
function parseTextToItems(text) {
  return String(text || '').slice(0, MAX_TEXT).split(/\r?\n|;/).map((l) => l.trim())
    .filter((l) => l && !/^(?:patient|name|age|date|dr\.?|hospital|diagnosis|dx)\s*:/i.test(l))
    .slice(0, MAX_LINES).map((l) => parseMedicationLine(l)).filter((x) => x && x.drug_name);
}

function applyComboRules(items) {
  const hay = (i) => `${i.drug_name} ${i.raw_text}`;
  if (!items.some((i) => L.THINNER_RE.test(hay(i))) || !items.some((i) => L.NSAID_RE.test(hay(i)))) return items;
  return items.map((i) => (L.NSAID_RE.test(hay(i)) ? { ...i, high_risk_flag: true, high_risk_reason: i.high_risk_reason || L.COMBO_REASON, needs_review: true } : i));
}

// The meal slots and before or after food for one item, in the app's own terms.
function scheduleOf(item) {
  const kind = item ? kindOfLine(item) : null;
  return { slots: kind === 'timed' ? slotsFromItem(item) : kind === 'applied' ? appliedSlots(item) : [], relation: item && item.meal_timing === 'before' ? 'before' : 'after' };
}
// When something put on is used: morning, afternoon, night. Not tied to a meal, and "night" is
// bedtime, when a night cream goes on.
function appliedSlots(item) {
  const m = /^(\d)-(\d)-(\d)(?:-(\d))?/.exec(String((item && item.frequency_code) || ''));
  if (!m) return slotsFromItem(item).map((x) => (x === 'dinner' ? 'night' : x)).filter((x, n, all) => all.indexOf(x) === n);
  return ['breakfast', 'lunch', 'night'].filter((_, n) => Number(m[n + 1]) > 0 || (n === 2 && Number(m[4]) > 0));
}
// How a line is handled:
//   timed        a draft a nurse checks, then calls at its times of day;
//   as_needed    only when needed (SOS): never called;
//   applied      put on the skin or hair at times the sheet gives (a cream at night, a face wash
//                morning and evening): a draft too, but reminders only if the patient wants them,
//                and in their own words ("used", never "taken");
//   as_directed  used with no time of day on the sheet: never called, and listed for the patient
//                with what the sheet says.
function kindOfLine(item) {
  if (item.is_sos_prn) return 'as_needed';
  if (L.isApplied(item.form)) return item.frequency_code !== NO_TIMES && slotsFromItem(item).length ? 'applied' : 'as_directed';
  return item.frequency_code === NO_TIMES && !L.isSwallowed(item.form) ? 'as_directed' : 'timed';
}
// "Twice a day": how often, for something that has no dose to state.
const OFTEN = ['', 'Once a day', 'Twice a day', '3 times a day', '4 times a day'];
const howOften = (item) => OFTEN[Math.min(4, appliedSlots(item).length)] || '';
const PART_OF_DAY = ['in the morning', 'in the afternoon', 'at night'];
// "morning and night" for 1-0-1: how a sheet's dose marks read for something that is not swallowed.
function partsOfDay(item) {
  const slots = appliedSlots(item);
  const parts = PART_OF_DAY.filter((_, n) => slots.includes(['breakfast', 'lunch', 'night'][n]));
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}
function meaningOf(item) {
  const what = `${item.drug_name || 'Medicine name not read'}${item.strength ? ` ${item.strength} ${item.unit || ''}`.trimEnd() : ''}`;
  const kind = kindOfLine(item);
  if (kind === 'as_needed') return `${what}: only when needed. Care Taker makes no calls for it.`;
  if (kind === 'applied') {
    const days = item.duration_days ? `, for ${item.duration_days} days` : '';
    return `${what}: ${howOften(item).toLowerCase()}, ${partsOfDay(item)}${days}. Reminders only if the patient wants them.`;
  }
  if (kind === 'as_directed') {
    const days = item.duration_days ? `, for ${item.duration_days} days` : '';
    return L.isApplied(item.form) ? `${what}: put on the skin or hair${days}. No time of day on the sheet, so Care Taker makes no calls for it.`
      : `${what}: no time of day on the sheet. Care Taker makes no calls for it.`;
  }
  const { slots, relation } = scheduleOf(item);
  // Drops, a spray or an inhaler are not tied to a meal: how often and when in the day is said.
  if (L.useOf(item.form) === 'used' && slots.length) {
    return `${what}: ${howOften(item).toLowerCase()}, ${partsOfDay(item)}${item.duration_days ? `, for ${item.duration_days} days` : ', days not read'}.`;
  }
  const when = slots.map((x) => (x === 'night' ? 'at bedtime' : `${relation} ${x}`));
  const list = when.length < 2 ? when.join('') : `${when.slice(0, -1).join(', ')} and ${when[when.length - 1]}`;
  return `${what}: ${list || 'no time of day on the sheet'}${item.duration_days ? `, for ${item.duration_days} days` : ', days not read'}.`;
}

// A line that comes back from the screen that showed it keeps its score and its reasons. What is
// plainly missing from the line is said whatever came back with it.
function finalScore(item, given, shape) {
  const missing = missingOf(item, shape).map((m) => m.why);
  const score = Math.max(0, Math.min(missing.length ? CLEAR - 1 : 99, Math.round((Number(item.confidence) || 0) * 100)));
  const band = bandOf(score);
  const said = (Array.isArray(given.reasons) ? given.reasons : []).map((x) => tidy(x, 120)).filter(Boolean);
  return { score, band: band.key, label: band.label, reasons: [...new Set([...said, ...missing])].slice(0, 6) };
}
// What a nurse is asked to look at twice on one line: the unsure fields, a note, the line in plain
// words, and its score with the reasons. given is what the reader said about the line, facts is
// what the checks found (two readers, OCR support, a crossed-out word).
function reviewOf(item, given = {}, facts = {}) {
  const kind = kindOfLine(item);
  const unclear = new Set((Array.isArray(given.unclear) ? given.unclear : []).filter((k) => FIELD_WORDS[k]));
  if (!item.drug_name) unclear.add('drug_name');
  if (L.isSwallowed(item.form) && (!item.strength || !item.unit)) unclear.add('strength');
  if (kind === 'timed' && !item.duration_days) unclear.add('duration_days');
  const freq = String(item.frequency_code || '').toUpperCase();
  if (kind === 'timed' && !/^\d-\d-\d/.test(freq) && !KNOWN_FREQ.includes(freq)) unclear.add('frequency_code');
  const note = given.note ? tidy(given.note, 240) : null;
  // final: the line was scored when it was read and has come back from the screen that showed it.
  // Its score is kept as it was, so checking a line twice never moves it.
  const shape = { swallowed: L.isSwallowed(item.form), timed: kind === 'timed' };
  const scored = facts.final ? finalScore(item, given, shape) : scoreLine(item, { ...facts, ...shape, unclear: [...unclear], knownName: !!L.known(item.drug_name).kind,
    struck: !!given.struck_out || !!facts.struck });
  const alternatives = [...new Set([...(facts.alternatives || []), ...(Array.isArray(given.alternatives) ? given.alternatives : [])].map((x) => tidy(x, 60)).filter((x) => x && similar(x, item.drug_name) < 1))].slice(0, 3);
  const no = Number.isInteger(Number(given.no)) && Number(given.no) > 0 ? Number(given.no) : null;
  const quantity = Number(given.quantity) > 0 ? Math.round(Number(given.quantity)) : null;
  return { unclear: [...unclear], unclear_words: [...unclear].map((k) => FIELD_WORDS[k]), note, meaning: meaningOf(item), schedule: kind,
    use: L.useOf(item.form), often: kind === 'applied' || (kind === 'timed' && L.useOf(item.form) === 'used') ? howOften(item) : null,
    score: scored.score, band: scored.band, band_label: scored.label, reasons: scored.reasons, alternatives, no, quantity, instructions: tidy(given.instructions, 160) || null };
}

// ---- the letterhead ---------------------------------------------------------------------------
// A name read off a sheet goes into spoken call lines and onto screens, so only letters (of any
// script), digits, spaces and a few marks are kept.
const cleanName = (v, max = 80) => tidy(v, max).replace(/[^\p{L}\p{M}\p{N}\s.,&'()/-]/gu, '').replace(/\s+/g, ' ').trim();
const hasLatin = (v) => /[a-z]{3}/i.test(String(v || ''));
// A hospital name is said aloud at the start of every call, so it stays short: 60 letters, 8 words.
const shortName = (v) => cleanName(v, 60).split(' ').slice(0, 8).join(' ');
// A letterhead often prints the name as a wordmark with its specialties in capitals beside it
// ("Viswasa DERMATOLOGY, TRICHOLOGY & COSMETIC DERMATOLOGY"). A call says the name, not the list:
// capitals that follow a name written in ordinary letters, and hold a specialty word, are left off.
const SPECIALTY_RE = /\b(?:[A-Z]+OLOGY|[A-Z]*PA?EDICS|[A-Z]*PA?EDIATRICS|COSMETIC|DENTAL|DENTISTRY|DIABET[A-Z]*|FERTILITY|IVF|ENT|ORTHO[A-Z]*|SURGERY|PSYCHIATRY|MATERNITY|EYE CARE|SKIN|HAIR|MULTI\s?SPECIALI?TY|SUPER\s?SPECIALI?TY)\b/;
const PLACE_RE = /^(?:CLINICS?|HOSPITALS?|CENTRE|CENTER|HOME|CARE|INSTITUTE|FOUNDATION|LABS?|LABORATORY|DIAGNOSTICS|POLYCLINIC|PHARMACY|MEDICALS?)[.,]?$/;
function nameOnly(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const caps = (w) => /[A-Z]/.test(w) && w === w.toUpperCase();
  const cut = words.findIndex((w, n) => n > 0 && caps(w) && words.slice(n).every((x) => caps(x) || /^[&,/+\-]+$/.test(x)));
  const tail = words.slice(cut).filter((w) => /[A-Z]{2}/.test(w) && w !== 'AND');
  // A short tail, or one that ends in what the place is, belongs to the name ("Meadow SKIN AND HAIR CLINIC").
  if (cut < 1 || words.slice(0, cut).every(caps) || tail.length < 3 || PLACE_RE.test(tail[tail.length - 1]) || !SPECIALTY_RE.test(tail.join(' '))) return String(text || '');
  return words.slice(0, cut).join(' ').replace(/[,&/+\-]+$/, '').trim();
}
function headerOf(raw = {}) {
  const hospital = shortName(nameOnly(raw.hospital));
  const latin = shortName(nameOnly(raw.hospital_latin || raw.hospitalLatin));
  const doctors = [...new Set((Array.isArray(raw.doctors) ? raw.doctors : []).map((d) => cleanName(d, 60)).filter((d) => d.length > 2))].slice(0, 6);
  const doctor = cleanName(raw.doctor, 60) || (doctors.length === 1 ? doctors[0] : '');
  const valid = Math.round(Number(raw.valid_days ?? raw.validDays));
  return {
    hospital: hospital.length > 2 ? hospital : '',
    hospitalLatin: hasLatin(latin) ? latin : hasLatin(hospital) ? hospital : '',
    doctor, doctors: doctor && !doctors.includes(doctor) ? [doctor, ...doctors] : doctors,
    date: dayFirstDate(raw.date) || null,
    patientName: cleanName(raw.patient_name || raw.patientName, 60),
    age: tidy(raw.age, 12), sex: tidy(raw.sex, 10),
    validDays: valid >= 1 && valid <= 365 ? valid : null,
  };
}
const niceDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const WRONG_KIND = table({
  lab_report: 'This looks like a lab report, not a prescription. Save it under Reports instead.',
  medicine_pack: 'This looks like a medicine pack, not a prescription. Use Show a medicine for it.',
  other: 'This does not look like a prescription sheet.',
});
const RETAKE = table({ blurred: 'Hold the phone steady and take it again.', glare: 'Turn the page away from the light and take it again.', dark: 'Take it again in better light.',
  cut_off: 'Take it again with the whole sheet in view.', covered: 'Move your hand off the page and take it again.', far_away: 'Take it again from closer.' });

// The checks a careful person makes on the whole sheet. level: stop (someone must say it is right
// before the sheet is saved), warn (shown to the nurse) or info.
function sheetChecks({ kind = 'prescription', problems = [], header = {}, items = [], reviews = [], patientName = '', today = '' } = {}) {
  const out = [];
  // The same thing is said once, however many lines it is true of.
  const add = (code, level, text) => { if (!out.some((w) => w.text === text)) out.push({ code, level, text }); };
  if (kind && kind !== 'prescription' && WRONG_KIND[kind]) add('wrong_kind', 'stop', WRONG_KIND[kind]);
  for (const p of problems.filter((x) => PAGE_WORDS[x])) add(p, 'warn', `${PAGE_WORDS[p]}.${RETAKE[p] ? ` ${RETAKE[p]}` : ''}`);
  if (header.patientName && patientName && sameName(header.patientName, patientName) === 'different') {
    add('name_differs', 'stop', `The sheet is written for ${header.patientName}. This patient is ${patientName}. Check that it is the right sheet.`);
  }
  if (header.date && today) {
    const age = daysBetween(header.date, today);
    if (age < -1) add('date_ahead', 'warn', `The date on the sheet reads ${niceDate(header.date)}, which has not come yet. Check the date.`);
    else if (header.validDays && age > header.validDays) add('sheet_old', 'warn', `The sheet is dated ${niceDate(header.date)} and says it is valid for ${header.validDays} days. That time has passed.`);
    else if (age > 30) add('sheet_old', 'warn', `The sheet is dated ${niceDate(header.date)}, ${age} days ago. Check that it is still the one to follow.`);
  }
  const nos = reviews.map((r) => r.no).filter(Boolean).sort((a, b) => a - b);
  if (nos.length > 1) {
    if (nos[0] > 1) add('page_missing', 'warn', `The lines are numbered from ${nos[0]}. ${nos[0] === 2 ? 'Line 1' : `Lines 1 to ${nos[0] - 1}`} may be on another page: add that page.`);
    const gaps = [];
    for (let n = nos[0]; n < nos[nos.length - 1]; n++) if (!nos.includes(n)) gaps.push(n);
    if (gaps.length && gaps.length <= 4) add('line_missing', 'warn', `No line ${gaps.join(', ')} was found. Check the sheet for ${gaps.length === 1 ? 'it' : 'them'}.`);
  }
  const blank = items.filter((i) => !i.drug_name).length;
  if (blank) add('line_unread', 'warn', `${blank} ${blank === 1 ? 'line' : 'lines'} could not be read at all. Check the sheet for ${blank === 1 ? 'it' : 'them'}.`);
  const timed = items.filter((i) => i.drug_name && !i.is_sos_prn);
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      const [a, b] = [timed[i], timed[j]];
      if (similar(a.drug_name, b.drug_name) >= 0.9) add('twice', 'warn', `${a.drug_name} is on the sheet twice. Check that both lines are meant.`);
      else if (L.isSwallowed(a.form) && L.isSwallowed(b.form) && L.sameIngredients(a.drug_name, b.drug_name)) {
        add('same_medicine', 'warn', `${a.drug_name} and ${b.drug_name} contain the same medicine (${L.ingredientsOf(a.drug_name).join(' and ')}). Check that both are meant.`);
      }
    }
  }
  if (items.length && !header.hospital) add('no_hospital', 'info', 'No hospital name was read from the sheet. Type it in, or calls will use the usual name.');
  if (!header.doctor && header.doctors && header.doctors.length > 1) add('many_doctors', 'info', 'The letterhead names more than one doctor. Choose who wrote this sheet.');
  return out;
}

// Does a line's strength look like any number on it? Used when two readers are compared.
const sameNumbers = (a, b) => { const x = numbers(a); const y = numbers(b); return x.length === y.length && x.every((v, i) => v === y[i]); };

module.exports = { SCHEMA_KEYS, NO_TIMES, MAX_LINES, normalizeVisionItem, parseMedicationLine, parseTextToItems, applyComboRules, slotsFromItem, scheduleOf,
  kindOfLine, meaningOf, reviewOf, headerOf, sheetChecks, scoreSheet, sameNumbers, cleanName, WRONG_KIND };
