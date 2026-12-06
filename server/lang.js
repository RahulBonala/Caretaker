'use strict';
// Languages are plain config files in server/lang/*.json. Adding a language means adding a file.
const fs = require('fs');
const path = require('path');

const script = require('./script/dose-call');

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
  return template.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])));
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

// One call line in the patient's language, with the English version for the care team.
function line(code, lineId, vars = {}) {
  const L = get(code);
  const entry = script.lines[lineId];
  if (!entry) throw new Error(`No line ${lineId} in the dose call script`);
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

module.exports = { get, codes, line, lineIds, fill, publicInfo, all: langs, script };
