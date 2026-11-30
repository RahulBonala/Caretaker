'use strict';
// Languages are plain config files in server/lang/*.json. Adding a language means adding a file.
const fs = require('fs');
const path = require('path');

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

// One call line in the patient's language, with the English version for the care team.
function line(code, lineId, vars = {}) {
  const L = get(code);
  const slotNative = vars.slot ? (L.slots[vars.slot] || en.slots[vars.slot]) : undefined;
  const slotEn = vars.slot ? en.slots[vars.slot] : undefined;
  // Tablet colour and shape are stored as keys (white, oval) and spoken in the call language.
  const look = (table, key, from) => (key ? (((from.appearance || {})[table] || {})[key] || ((en.appearance || {})[table] || {})[key] || key) : undefined);
  const native = (L.lines && L.lines[lineId]) || en.lines[lineId] || lineId;
  const english = en.lines[lineId] || lineId;
  return {
    lineId,
    text: fill(native, { ...vars, slot: slotNative, colour: look('colours', vars.colour, L), shape: look('shapes', vars.shape, L) }),
    en: fill(english, { ...vars, slot: slotEn, colour: look('colours', vars.colour, en), shape: look('shapes', vars.shape, en) }),
    lang: L.code,
  };
}

function publicInfo() {
  return codes().map((c) => {
    const L = langs[c];
    return { code: c, name: L.name, nativeName: L.nativeName, speechCode: L.speechCode,
      reviewed: !!L.reviewedByNativeSpeaker, samples: L.samples || [], ask: line(c, 'askTaken', { slot: 'breakfast' }).text,
      appearance: L.appearance || en.appearance,
      aliases: L.aliases || [], ui: { ...en.ui, ...(L.ui || {}) } };
  });
}

module.exports = { get, codes, line, fill, publicInfo, all: langs };
