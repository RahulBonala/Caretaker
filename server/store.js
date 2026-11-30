'use strict';
// JSON file store. data/db.json is created and seeded on first start.
const fs = require('fs');
const path = require('path');
const { seed } = require('./seed');
const M = require('./model');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');
let db = null;

function load() {
  try {
    if (fs.existsSync(FILE)) db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (err) {
    console.warn('data/db.json could not be read, seeding again:', err.message);
    db = null;
  }
  if (!db) { db = seed(); save(); }
  migrate(db);
  return db;
}

// Files saved by older versions get the fields this version expects.
function migrate(d) {
  d.devices = d.devices || [];
  d.readings = d.readings || [];
  d.doseEvents = d.doseEvents || [];
  d.hospital = d.hospital || { name: 'Sample City Hospital' };
  for (const p of d.patients) {
    if (!p.sharing) {
      p.sharing = p.shareWithFamily && p.family && p.family.name
        ? [{ id: M.nextId(d, 'share'), name: p.family.name, relation: p.family.relation || '', contact: p.family.phone || '', addedAt: p.createdAt, addedBy: 'patient', revokedAt: null }]
        : [];
    }
    M.syncSharing(p);
    p.study = M.studyOf(p);
  }
  for (const l of d.doseLogs) l.source = l.source || M.SELF_REPORTED;
}

function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
  fs.renameSync(tmp, FILE);
}

function reset() { db = seed(); save(); return db; }
function get() { return db || load(); }

module.exports = { load, save, reset, get, FILE };
