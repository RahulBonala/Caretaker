'use strict';
// Languages are plain config files in server/lang/*.json. Adding a language means adding a file.
const fs = require('fs');
const path = require('path');

const script = require('./script/dose-call');
const T = require('./time');

const DIR = path.join(__dirname, 'lang');
const langs = {};
for (const file of fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()) {
  const data = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
  langs[data.code] = data;
}
const en = langs.en;

function get(code) { return langs[code] || en; }
function codes() { return Object.keys(langs); }

function fill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])))
    // English says "in 1 minute", never "in 1 minutes".
    .replace(/\b1 minutes\b/g, '1 minute');
}

// A value that differs by language (a tablet's colour, for example): { en, te, ... } or a plain
// English word. Words the script knows ("white", "oblong", "silver") are said in the call's language.
const known = (en) => (typeof en === 'string' ? script.words[en.toLowerCase()] : null);
function pick(v, code) {
  if (v && typeof v === 'object') return v[code] || (known(v.en) || {})[code] || v.en;
  return (known(v) || {})[code] || v;
}
function localVars(vars, code) {
  const out = {};
  for (const [k, v] of Object.entries(vars)) out[k] = pick(v, code);
  return out;
}

// Every spoken line lives in server/script/dose-call.js, one entry per line, every language.
function lineIds() { return Object.keys(script.lines); }

// A time said the way people say it: "8:30 pm" in English, "रात 8:30" in Hindi. Never "20:30".
function partOf(hour) {
  if (hour >= 4 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 16) return 'afternoon';
  if (hour >= 16 && hour < 19) return 'evening';
  return 'night';
}
function clockParts(iso) {
  const [h, m] = T.timeOf(iso).split(':').map(Number);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return { part: partOf(h), digits: m ? `${h12}:${String(m).padStart(2, '0')}` : String(h12), ampm: h < 12 ? 'am' : 'pm' };
}
function clock(iso, code) {
  const c = clockParts(iso);
  if (code === 'en' || !script.partOfDay[c.part][code]) return `${c.digits} ${c.ampm}`;
  return `${script.partOfDay[c.part][code]} ${c.digits}`;
}
// {time} and {day} for a line about a moment: one value per language, picked when the line is filled.
function timeVars(at, ref) {
  const c = clockParts(at);
  const out = { time: Object.fromEntries(codes().map((code) => [code, clock(at, code)])) };
  if (ref) {
    const which = T.dateOf(at) === T.dateOf(ref) ? 'today' : 'tomorrow';
    out.day = { ...script.days[which], en: script.enDayPart[which][c.part] };
  }
  return out;
}

// One call line in the patient's language, with the English version for the care team.
function line(code, lineId, given = {}) {
  const L = get(code);
  const entry = script.lines[lineId];
  if (!entry) throw new Error(`No line ${lineId} in the dose call script`);
  // { at } fills {time}; { at, ref } also fills {day}: today or tomorrow, as seen from ref.
  const { at, ref, ...rest } = given;
  const vars = at ? { ...rest, ...timeVars(at, ref) } : rest;
  const slotNative = vars.slot ? (L.slots[vars.slot] || en.slots[vars.slot]) : undefined;
  const slotEn = vars.slot ? en.slots[vars.slot] : undefined;
  // A dose of two or more tablets uses the plural line where the script has one.
  const many = Number(vars.count) > 1 && entry.many ? entry.many : {};
  const native = many[L.code] || entry[L.code] || entry.en;
  return {
    lineId,
    text: fill(native, { ...localVars(vars, L.code), slot: slotNative }),
    en: fill(many.en || entry.en, { ...localVars(vars, 'en'), slot: slotEn }),
    lang: L.code,
    // A fixed line never changes with the patient, the time or a number, so a recorded clip can say it.
    fixed: !/\{\w+\}/.test(native),
    // Kept so the line can be said again in another language with the same time.
    ...(at ? { timeAt: at } : {}),
    ...(ref ? { timeRef: ref } : {}),
  };
}

function publicInfo() {
  return codes().map((c) => {
    const L = langs[c];
    return { code: c, name: L.name, nativeName: L.nativeName, speechCode: L.speechCode,
      reviewed: !!L.reviewedByNativeSpeaker, leadWithKeypad: !!L.leadWithKeypad, review: script.review[c] || script.REVIEW, samples: L.samples || [], ask: line(c, 'askTaken', { slot: 'breakfast', medicine: 'Amoxiclav' }).text,
      aliases: L.aliases || [], ui: { ...en.ui, ...(L.ui || {}) } };
  });
}

module.exports = { get, codes, line, lineIds, fill, clock, publicInfo, all: langs, script };
