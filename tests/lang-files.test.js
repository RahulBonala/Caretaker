'use strict';
// Every language file must carry every call line, intent list and app wording key that English has,
// so a missing translation fails here instead of showing English inside another language.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'server', 'lang');
const en = JSON.parse(fs.readFileSync(path.join(dir, 'en.json'), 'utf8'));

for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  const L = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  test(`${file} is complete`, () => {
    for (const k of ['code', 'name', 'nativeName', 'speechCode', 'aliases', 'slots', 'keywords', 'numbers', 'samples', 'ui', 'two']) assert.ok(L[k] !== undefined, `${file} is missing ${k}`);
    assert.equal(L.lines, undefined, `${file} still has lines: spoken lines live in server/script/dose-call.js`);
    for (const k of Object.keys(en.keywords)) assert.ok(Array.isArray(L.keywords[k]) && L.keywords[k].length, `${file} has no keywords for ${k}`);
    for (const k of Object.keys(en.ui)) assert.ok(L.ui[k], `${file} is missing app wording ${k}`);
    for (const k of Object.keys(en.slots)) assert.ok(L.slots[k], `${file} is missing slot ${k}`);
  });
}

// The dose call script: every line in every language, the English placeholders kept, and short.
const script = require('../server/script/dose-call');
test('the dose call script has every line in all 11 languages, Telugu first', () => {
  const codes = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', ''));
  assert.equal(script.ORDER[0], 'te');
  assert.deepEqual([...script.ORDER].sort(), codes.sort());
  for (const c of codes) assert.equal(script.review[c], 'native speaker review pending');
  for (const [id, entry] of Object.entries(script.lines)) {
    const placeholders = entry.en.match(/\{\w+\}/g) || [];
    for (const c of codes) {
      assert.ok(entry[c], `line ${id} has no ${c}`);
      for (const ph of placeholders) assert.ok(entry[c].includes(ph), `line ${id} in ${c} drops ${ph}`);
      for (const sentence of entry[c].split(/(?<=[.?\u0964])\s+/)) {
        assert.ok(sentence.split(/\s+/).length < 15, `line ${id} in ${c} has a sentence of 15 words or more`);
      }
    }
  }
});

test('one question per turn: no line asks two questions', () => {
  for (const [id, entry] of Object.entries(script.lines)) assert.ok((entry.en.match(/\?/g) || []).length <= 1, `line ${id} asks more than one question`);
});
