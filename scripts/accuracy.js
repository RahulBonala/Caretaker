'use strict';
// Runs tests/accuracy/phrases.js through the real intent engine and prints the headline numbers.
// Usage: node scripts/accuracy.js            (summary + misses)
//        node scripts/accuracy.js --all      (every row)
const { parse } = require('../server/intents');
const rows = require('../tests/accuracy/phrases');

const showAll = process.argv.includes('--all');
let correct = 0, falseTaken = 0;
const misses = [];
const byLang = {};

for (const [lang, phrase, expected] of rows) {
  const got = parse(phrase, { lang }).intent;
  const ok = got === expected;
  const L = (byLang[lang] ||= { n: 0, ok: 0 });
  L.n++; if (ok) { L.ok++; correct++; }
  // The safety number: logged as "taken" when the person did not plainly say they took it.
  if (got === 'taken' && expected !== 'taken') falseTaken++;
  if (!ok) misses.push({ lang, phrase, expected, got });
  if (showAll) console.log(`${ok ? 'ok  ' : 'MISS'} [${lang}] ${phrase}  ->  ${got}${ok ? '' : `  (expected ${expected})`}`);
}

const pct = (a, b) => ((100 * a) / b).toFixed(1) + '%';
console.log(`\nPhrases tested: ${rows.length}`);
console.log(`Correct intent: ${correct}/${rows.length} (${pct(correct, rows.length)})`);
console.log(`False "taken" (the dangerous error): ${falseTaken}`);
console.log('\nBy language:');
for (const [l, v] of Object.entries(byLang)) console.log(`  ${l}: ${v.ok}/${v.n} (${pct(v.ok, v.n)})`);
if (misses.length) {
  console.log('\nMisses:');
  for (const m of misses) console.log(`  [${m.lang}] "${m.phrase}"  expected ${m.expected}, got ${m.got}`);
}
process.exitCode = falseTaken > 0 ? 1 : 0;
