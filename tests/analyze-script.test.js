'use strict';
// npm run analyze: the command-line door to the same reader the app uses. The outside services
// are stubbed, so no network is used and no key is needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const KEYS = ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'Gemini_api_key', 'Chatgpt_api_key', 'SARVAM_API_KEY', 'Sarvamapi', 'LLM_LIVE', 'VISION_FIRST', 'VISION_SECOND_OPINION'];
for (const k of KEYS) delete process.env[k];
Object.assign(process.env, { VISION_TIMEOUT_MS: '900', VISION_TOTAL_MS: '1500', VISION_REPORT_MS: '1500' });
const { run } = require('../scripts/analyze');
const models = require('../server/vision/models');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-analyze-'));
const file = (name, bytes) => { const p = path.join(dir, name); fs.writeFileSync(p, bytes); return p; };
const PHOTO = file('sheet.jpg', Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/', 'base64'));
const NOTES = file('notes.txt', 'not a photo');

// ---- the stub: each service answers as the test says, and every request is counted
const realFetch = global.fetch;
let calls = [];
let answer = {};
const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const geminiSays = (obj) => json({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });
const chatgptSays = (obj) => json({ choices: [{ message: { content: JSON.stringify(obj) } }] });
test.before(() => {
  global.fetch = async (url, init = {}) => {
    const who = String(url).includes('generativelanguage') ? 'gemini' : String(url).includes('openai.com') ? 'chatgpt' : 'other';
    calls.push({ who, body: JSON.parse(init.body) });
    if (!answer[who]) throw new Error(`unexpected request to ${url}`);
    return answer[who](calls[calls.length - 1]);
  };
});
test.after(() => { global.fetch = realFetch; fs.rmSync(dir, { recursive: true, force: true }); });
test.beforeEach(() => { calls = []; answer = {}; models.forget(); for (const k of KEYS) delete process.env[k]; });

// One run of the script: what it printed, what it complained about, and its exit code.
async function analyze(argv, env = {}) {
  Object.assign(process.env, env);
  const out = [];
  const err = [];
  const code = await run(argv, { out: (x) => out.push(x), err: (x) => err.push(x), envFile: false });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const BOTH = { GEMINI_API_KEY: 'test-gemini-key', OPENAI_API_KEY: 'test-openai-key' };
const SHEET = { kind: 'prescription', quality: { problems: ['glare'], note: null }, transcript: ['Viswasa Hospital', 'Tab. Aspirin 75 mg 0-1-0 x 30 days'],
  header: { hospital: 'Viswasa Hospital', hospital_latin: 'Viswasa Hospital', doctors: ['Dr. K. Rao'], doctor: 'Dr. K. Rao', date: '2026-12-15', patient_name: 'Lakshmi Devi', age: '67', sex: 'F', valid_days: 15 },
  items: [{ no: 1, raw_text: 'Tab. Aspirin 75 mg 0-1-0 x 30 days', drug_name: 'Aspirin', alternatives: [], form: 'tablet', strength: '75', unit: 'mg', frequency_code: '0-1-0', meal_timing: 'after',
    duration_days: 30, quantity: null, instructions: null, is_sos_prn: false, struck_out: false, confidence: 0.9, unclear: [], note: null }],
  notes: { complaints: null, diagnosis: null, vitals: null, tests_advised: [], follow_up: null } };
const PACKS = { kind: 'medicine_pack', quality: { problems: [], note: null }, transcript: ['Aspirin Gastro-resistant Tablets IP 75 mg'],
  packs: [{ pack_type: 'strip', side: 'back', brand: 'Ecosprin 75', composition: [{ name: 'Aspirin', strength: '75', unit: 'mg' }], likely: null, form: 'tablet', strength: '75', unit: 'mg',
    batch: 'AB1234', mfg: '08/2026', expiry: '07/2028', mrp: null, maker: null, units_total: null, units_left: null, hand_notes: null, partial: false, readable: true, confidence: 0.93, note: null }] };

test('a named sample needs no key: the sheet, its lines with their scores, and the name check are printed', async () => {
  const r = await analyze(['--sample', 'neuro', '--patient', 'Ramesh Kumar', '--today', '2026-12-18']);
  assert.equal(r.code, 0);
  assert.match(r.out, /Riverbend Hospitals/);
  assert.match(r.out, /\[Check \d+\] Inderal 10 mg: at bedtime, for 10 days\./);
  assert.match(r.out, /the name could also be: Inderal LA/);
  assert.match(r.out, /stop: The sheet is written for Lakshmi Devi\. This patient is Ramesh Kumar\./);
  assert.match(r.out, /Nobody: this is a named sample reading\./);
  assert.equal(calls.length, 0);
});

test('--json prints the whole reading for another program to use', async () => {
  const r = await analyze(['--sample', 'three', '--kind', 'pack', '--json']);
  const j = JSON.parse(r.out);
  assert.equal(r.code, 0);
  assert.equal(j.readAs, 'pack');
  assert.equal(j.kind, 'medicine_pack');
  assert.equal(j.packs.length, 3);
});

test('a real photo goes to both readers, and the steps say who answered', async () => {
  answer.gemini = () => geminiSays(SHEET);
  answer.chatgpt = () => chatgptSays(SHEET);
  const r = await analyze([PHOTO, '--kind', 'sheet', '--reader', 'both', '--patient', 'Lakshmi Devi', '--today', '2026-12-18'], BOTH);
  assert.equal(r.code, 0);
  assert.deepEqual(calls.map((c) => c.who).sort(), ['chatgpt', 'gemini']);
  assert.match(r.out, /gemini \([\w.-]+\): answered in/);
  assert.match(r.out, /chatgpt \([\w.-]+\): answered in/);
  assert.match(r.out, /Hospital or clinic: Viswasa Hospital/);
  assert.match(r.out, /Photo problems: glare/);
  assert.match(r.out, /\[Clear \d+\] Aspirin 75 mg: after lunch, for 30 days\./);
  assert.match(r.out, /Two readers read this line the same way/);
});

test('--reader gemini asks Gemini alone, even when it fails', async () => {
  answer.gemini = () => new Response('{}', { status: 500 });
  const r = await analyze([PHOTO, '--kind', 'sheet', '--reader', 'gemini'], BOTH);
  assert.equal(r.code, 1);
  assert.ok(calls.length > 0 && calls.every((c) => c.who === 'gemini'));
  assert.match(r.out, /gemini \([\w.-]+\): no answer, request failed with 500/);
  assert.match(r.out, /Nothing could be read\./);
});

test('with no kind given, a photo the reader calls a medicine pack is read again as a pack', async () => {
  answer.gemini = (call) => geminiSays(/medicine pack or packs/.test(JSON.stringify(call.body.contents)) ? PACKS : { kind: 'medicine_pack', quality: { problems: [], note: null }, transcript: [], items: [] });
  const r = await analyze([PHOTO, '--today', '2026-12-18'], { GEMINI_API_KEY: 'test-gemini-key' });
  assert.equal(r.code, 0);
  assert.equal(calls.length, 2);
  assert.match(r.out, /The reader says this is a medicine pack: reading it that way\./);
  assert.match(r.out, /\[Clear \d+\] Ecosprin 75 \(Aspirin 75 mg\)/);
  assert.match(r.out, /expiry: July 2028 \(ok\), batch AB1234/);
});

test('a request that cannot be acted on says why, reads nothing and exits with 2', async () => {
  const cases = [[[PHOTO], /No reader key is set/], [[NOTES], /only JPG, PNG, WEBP and PDF/], [[path.join(dir, 'missing.jpg')], /no such file/], [[PHOTO, '--kind', 'tablet'], /--kind must be one of/],
    [[PHOTO, '--reader'], /--reader needs a value/], [[PHOTO, '--speed'], /Unknown option --speed/], [[], /Give a photo or a PDF/], [['--prompt', 'label'], /--prompt must be sheet, pack or report/]];
  for (const [argv, why] of cases) {
    const r = await analyze(argv);
    assert.equal(r.code, 2, argv.join(' '));
    assert.match(r.err, why);
    assert.match(r.err, /Usage: npm run analyze/);
  }
  assert.equal(calls.length, 0);
});

test('--prompt prints the reading steps a model is given', async () => {
  const r = await analyze(['--prompt', 'sheet']);
  assert.equal(r.code, 0);
  assert.match(r.out, /Copy before you interpret/);
  assert.match(r.out, /Read this prescription sheet\./);
});
