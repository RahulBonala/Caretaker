'use strict';
// Reads one photo or PDF from the command line with the same reader the app uses (server/vision),
// and prints every step: who was asked and how long each took, what was copied off the page, what
// the code made of it, the score with its reasons, and the warnings. Nothing is saved and nothing
// reaches a patient. It is the quickest way to see how a real sheet, strip or report is read.
//
//   npm run analyze -- sheet.jpg                         asks what the photo is, then reads it
//   npm run analyze -- page1.jpg page2.jpg --kind sheet --patient "Lakshmi Devi"
//   npm run analyze -- strip.jpg --kind pack --reader both
//   npm run analyze -- report.pdf --kind report --json
//   npm run analyze -- --sample neuro                    no key needed: a named sample reading
//   npm run analyze -- --prompt sheet                    the reading steps a model is given
//
// --kind    auto (default), sheet, pack or report
// --reader  auto (default: the table in server/vision/models.js), gemini, chatgpt or both
// Keys are read from the environment, or from a .env file in the project folder when there is one.
const fs = require('fs');
const path = require('path');

const KINDS = ['auto', 'sheet', 'pack', 'report'];
const READERS = ['auto', 'gemini', 'chatgpt', 'both'];
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.pdf': 'application/pdf' };
const MAX_FILE_MB = 15;
const WRONG = { medicine_pack: 'pack', lab_report: 'report', prescription: 'sheet' };

const USAGE = 'Usage: npm run analyze -- <photo or PDF> [more pages] [--kind auto|sheet|pack|report] [--reader auto|gemini|chatgpt|both]\n'
  + '                          [--patient "Name"] [--today YYYY-MM-DD] [--json]\n'
  + '       npm run analyze -- --sample <name> [--kind sheet|pack|report]\n'
  + '       npm run analyze -- --prompt sheet|pack|report';
// A request the script cannot act on: the reason is printed with how to ask, and nothing is read.
class Usage extends Error {}
function usage(problem) { throw new Usage(problem || ''); }

function parseArgs(argv) {
  const out = { files: [], kind: 'auto', reader: 'auto', patient: '', today: new Date().toISOString().slice(0, 10), json: false, sample: '', prompt: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const value = () => { i += 1; if (argv[i] === undefined) usage(`${a} needs a value.`); return argv[i]; };
    if (a === '--help' || a === '-h') usage();
    else if (a === '--json') out.json = true;
    else if (a === '--kind') out.kind = value();
    else if (a === '--reader') out.reader = value();
    else if (a === '--patient') out.patient = value();
    else if (a === '--today') out.today = value();
    else if (a === '--sample') out.sample = value();
    else if (a === '--prompt') out.prompt = value();
    else if (a.startsWith('--')) usage(`Unknown option ${a}.`);
    else out.files.push(a);
  }
  if (!KINDS.includes(out.kind)) usage(`--kind must be one of: ${KINDS.join(', ')}.`);
  if (!READERS.includes(out.reader)) usage(`--reader must be one of: ${READERS.join(', ')}.`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out.today)) usage('--today must look like 2026-12-18.');
  return out;
}

// A file from the disk as the data URL a browser would send.
function dataUrl(file) {
  const mime = MIME[path.extname(file).toLowerCase()];
  if (!mime) usage(`${file}: only JPG, PNG, WEBP and PDF files can be read.`);
  if (!fs.existsSync(file)) usage(`${file}: no such file.`);
  const bytes = fs.readFileSync(file);
  if (bytes.length > MAX_FILE_MB * 1024 * 1024) usage(`${file} is larger than ${MAX_FILE_MB} MB. Make it smaller first.`);
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

// Which readers are asked, set through the same settings the server reads.
function chooseReader(reader) {
  if (reader === 'both') process.env.VISION_SECOND_OPINION = 'always';
  if (reader === 'gemini' || reader === 'chatgpt') {
    process.env.VISION_FIRST = reader;
    process.env.VISION_SECOND_OPINION = 'never';
    for (const k of reader === 'gemini' ? ['OPENAI_API_KEY', 'Chatgpt_api_key'] : ['GEMINI_API_KEY', 'Gemini_api_key']) delete process.env[k];
  }
}

const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
let print = console.log;
const say = (...lines) => print(lines.join('\n'));
const rule = (title) => say('', title, '-'.repeat(title.length));
const band = (x) => `[${x.band_label || x.bandLabel || x.label} ${x.score}]`;
const list = (xs, indent = '  ') => xs.map((x) => `${indent}- ${x}`).join('\n');

function printSteps(r) {
  rule('Who was asked');
  if (!r.steps.length) say(r.mode === 'fixture' ? '  Nobody: this is a named sample reading.' : '  Nobody answered.');
  for (const s of r.steps) say(`  ${s.stage}${s.model ? ` (${s.model})` : ''}: ${s.ok ? 'answered' : `no answer${s.error ? `, ${s.error}` : ''}`} in ${secs(s.ms)}`);
  say(`  Read by: ${r.provider}. Mode: ${r.mode}.`);
}

function printSheet(r) {
  const h = r.header;
  rule('The top of the sheet');
  say(`  Hospital or clinic: ${h.hospital || 'not read'}${h.hospitalLatin && h.hospitalLatin !== h.hospital ? ` (${h.hospitalLatin})` : ''}`,
    `  Doctor: ${h.doctor || (h.doctors.length ? `not clear which of ${h.doctors.join(', ')}` : 'not read')}`,
    `  Date: ${h.date || 'not read'}${h.validDays ? `, valid for ${h.validDays} days` : ''}`,
    `  Written for: ${[h.patientName, h.age, h.sex].filter(Boolean).join(', ') || 'not read'}`);
  if (r.problems.length) say(`  Photo problems: ${r.problems.join(', ')}`);
  if (r.transcript.length) { rule('Copied off the page, before any reading'); say(list(r.transcript)); }
  rule(`Lines (${r.items.length})`);
  r.items.forEach((item, n) => {
    const v = r.review[n];
    say(`  ${v.no || n + 1}. ${band(v)} ${v.meaning}`, `       kind: ${v.schedule}${item.high_risk_flag ? ', high-risk medicine' : ''}${item.raw_text ? `; as written: ${item.raw_text}` : ''}`);
    if (v.reasons.length) say(list(v.reasons, '       '));
    if (v.alternatives.length) say(`       the name could also be: ${v.alternatives.join(', ')}`);
    if (v.note) say(`       reader's note: ${v.note}`);
  });
  if (r.warnings.length) { rule('Warnings for the whole sheet'); say(list(r.warnings.map((w) => `${w.level}: ${w.text}`))); }
  rule('Score for the sheet');
  say(`  ${band(r.sheet)} ${r.sheet.clear} clear, ${r.sheet.check} to check, ${r.sheet.hard} hard to read.`, r.sheet.reasons.length ? list(r.sheet.reasons) : '  A nurse checks every line whatever the score.');
}

function printPacks(r, vision, today) {
  if (r.problems.length) say(`  Photo problems: ${r.problems.join(', ')}`);
  rule(`Packs in the photo (${r.packs.length})`);
  if (!r.packs.length) say('  No pack could be read. Show the side with the printed name.');
  r.packs.forEach((p, n) => {
    const c = vision.checkPack(p, [], today, p.facts);
    say(`  ${n + 1}. ${band(c)} ${c.printed || 'no printed name read'}`,
      `       ${[c.type, c.side && `${c.side} side`, c.partial && 'part of the name is missing'].filter(Boolean).join(', ')}`,
      `       expiry: ${c.expiryStatus.text || 'not read'} (${c.expiryDoubt ? 'unsure' : c.expiryStatus.status})${c.batch ? `, batch ${c.batch}` : ''}`);
    if (c.reasons.length) say(list(c.reasons, '       '));
    if (c.note) say(`       reader's note: ${c.note}`);
  });
  say('', '  In the app each pack is then compared with the patient\'s checked prescription.');
}

function printReport(r) {
  const h = r.header;
  rule('The top of the report');
  say(`  ${[h.title, h.lab].filter(Boolean).join(', ') || 'Lab and title not read'}`,
    `  For: ${[h.patientName, h.age, h.sex].filter(Boolean).join(', ') || 'not read'}. Sample taken: ${h.collected || 'not read'}. Reported: ${h.reported || 'not read'}.`);
  rule(`Results (${r.summary.total}, ${r.summary.outside} outside the printed range${r.summary.critical ? `, ${r.summary.critical} marked critical` : ''})`);
  let panel = null;
  for (const row of r.results) {
    if (row.panel !== panel) { panel = row.panel; say(`  ${panel || 'Results'}`); }
    say(`    ${row.outside ? '!' : ' '} ${row.test}: ${row.value} ${row.unit}`.trimEnd() + `${row.range ? `  (range ${row.range})` : ''}${row.outside ? `  ${row.outside.replace('_', ' ')}, marked by the ${row.markedBy}` : ''}`);
  }
  say('', `  ${band(r.summary)} ${r.summary.reasons.join('. ') || 'Rows are copied as printed. What they mean is for the doctor.'}`);
}

async function read(argv, envFile) {
  const args = parseArgs(argv);
  // The settings are in place before the reader is loaded: it looks at them as it starts.
  if (envFile && typeof process.loadEnvFile === 'function' && fs.existsSync(envFile)) process.loadEnvFile(envFile);
  chooseReader(args.reader);
  const vision = require('../server/adapters/vision');
  const protocol = require('../server/vision/protocol');

  if (args.prompt) {
    if (!protocol.SYSTEM[args.prompt]) usage('--prompt must be sheet, pack or report.');
    say(protocol.SYSTEM[args.prompt], '', protocol.ask(args.prompt));
    return 0;
  }
  if (!args.files.length && !args.sample) usage('Give a photo or a PDF to read, or --sample <name>.');
  const pages = args.files.map(dataUrl);
  if (pages.length && !vision.canRead() && !args.sample) {
    usage('No reader key is set, so a real photo cannot be read. Set GEMINI_API_KEY or OPENAI_API_KEY (and SARVAM_API_KEY for the OCR step)\n'
      + 'in the environment or in a .env file, or try a named sample: npm run analyze -- --sample neuro');
  }

  const as = {
    sheet: () => vision.scanPrescription({ images: pages, fixture: args.sample || undefined, patientName: args.patient, today: args.today }),
    pack: () => vision.readPack({ image: pages[0], fixture: args.sample || undefined }),
    report: () => vision.readReport({ images: pages, fixture: args.sample || undefined }),
  };
  // auto: a PDF is a report. A photo is read as a sheet first, and the reader says in its first
  // step what the photo really is. A photo of something else is then read the right way.
  let kind = args.kind !== 'auto' ? args.kind : args.sample ? (vision.REPORTS[args.sample] ? 'report' : vision.FIXTURES[args.sample] ? 'sheet' : 'pack')
    : args.files.some((f) => /\.pdf$/i.test(f)) ? 'report' : 'sheet';
  let r = await as[kind]();
  const really = WRONG[r.kind];
  if (args.kind === 'auto' && r.mode === 'live' && really && really !== kind) {
    if (!args.json) say(`The reader says this is a ${r.kind.replace('_', ' ')}: reading it that way.`);
    kind = really;
    r = await as[kind]();
  }

  if (args.json) { say(JSON.stringify({ readAs: kind, ...r }, null, 2)); return r.mode === 'unread' ? 1 : 0; }
  say(`Care Taker reader: ${args.sample ? `sample "${args.sample}"` : args.files.join(', ')} read as a ${{ sheet: 'prescription sheet', pack: 'medicine pack', report: 'lab report' }[kind]}`);
  printSteps(r);
  if (r.mode === 'unread') { say('', 'Nothing could be read. In the app this photo would go to the nurse as it is, never swapped for a sample.'); return 1; }
  if (r.kind && WRONG[r.kind] !== kind) say('', `The reader says this photo is ${r.kind === 'other' ? 'not a prescription, a pack or a report' : `a ${r.kind.replace('_', ' ')}`}. In the app it is sent to the right place, not guessed at.`);
  if (kind === 'sheet') printSheet(r);
  else if (kind === 'pack') printPacks(r, vision, args.today);
  else printReport(r);
  say('', 'A reading is a draft. Nothing here starts a call or logs a dose: a nurse confirms each line first.');
  return 0;
}

// Runs one request and returns the exit code: 0 read, 1 nothing could be read, 2 the request was wrong.
// envFile: the settings file to read first (false for none, as the tests ask).
async function run(argv, { out = console.log, err = console.error, envFile = path.join(__dirname, '..', '.env') } = {}) {
  print = out;
  try { return await read(argv, envFile); } catch (e) {
    if (!(e instanceof Usage)) { err(`Could not read it: ${e.message}`); return 1; }
    err(`${e.message ? `${e.message}\n\n` : ''}${USAGE}`);
    return e.message ? 2 : 0;
  }
}

if (require.main === module) run(process.argv.slice(2)).then((code) => { process.exitCode = code; });
module.exports = { run };
