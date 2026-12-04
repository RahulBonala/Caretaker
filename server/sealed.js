'use strict';
// Which fields of the stored state are personal, and sealing them for storage.
// Encrypted one by one: patient name, phone numbers, medicine names and free text (notes,
// the patient's own words, call transcripts and flag reasons). IDs, times, statuses and counts
// stay readable so the state can still be inspected and migrated.
// seal(db) returns a sealed deep copy for saving; the in-memory state stays plain.
// open(db) decrypts in place, accepts fields saved before encryption, and returns how many such
// plain fields it found, so the caller can save them again encrypted.
const { encrypt, decrypt, isEncrypted } = require('./crypto');

// [collection, fields]. A field may be a path into a nested object ('family.name') or into each
// item of a nested list ('sharing[].name').
const FIELDS = [
  ['patients', ['name', 'phone', 'notes', 'family.name', 'family.phone', 'family.note', 'sharing[].name', 'sharing[].contact']],
  ['prescriptions', ['medicine']],
  ['slots', ['medicine']],
  ['doseLogs', ['medicine', 'words', 'confirmWords']],
  ['doseEvents', ['medicine', 'words']],
  ['flags', ['reason', 'words', 'why', 'note']],
  ['misheard', ['text']],
  ['calls', ['stopWords', 'pendingTaken.words', 'transcript[].text', 'transcript[].en', 'transcript[].heard', 'turn.say[].text', 'turn.say[].en']],
  ['readings', ['words']],
];

// Calls fn(obj, key) for every object that holds the field at this path.
function each(obj, path, fn) {
  if (!obj || typeof obj !== 'object') return;
  const [head, ...rest] = path.split('.');
  if (head.endsWith('[]')) {
    const list = obj[head.slice(0, -2)];
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (rest.length) each(item, rest.join('.'), fn);
    }
    return;
  }
  if (!rest.length) { if (typeof obj[head] === 'string' && obj[head] !== '') fn(obj, head); return; }
  each(obj[head], rest.join('.'), fn);
}

function walk(db, fn) {
  for (const [collection, fields] of FIELDS) {
    for (const item of (db && db[collection]) || []) {
      for (const f of fields) each(item, f, fn);
    }
  }
}

function seal(db) {
  const copy = JSON.parse(JSON.stringify(db));
  walk(copy, (o, k) => { if (!isEncrypted(o[k])) o[k] = encrypt(o[k]); });
  return copy;
}

function open(db) {
  let plain = 0;
  walk(db, (o, k) => {
    if (isEncrypted(o[k])) o[k] = decrypt(o[k]);
    else plain += 1;
  });
  return plain;
}

module.exports = { seal, open, FIELDS };
