'use strict';
// Recorded clips: only lines whose words never change may be played from a recording.
// A line with a time, minutes, a day or a medicine is always spoken by TTS, so a clip with a
// baked-in value can never say the wrong thing.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const lang = require('../server/lang');
const flow = require('../server/flow');
const { seed } = require('../server/seed');

const policyMod = import('../public/js/clip-policy.mjs');
const policy = { plain: lang.plainLineIds(), introHospital: 'Sample City Hospital' };
const AUDIO = path.join(__dirname, '..', 'public', 'audio');
const TEMPLATED = ['readback', 'readbackRx', 'progress', 'takeNow', 'postponeOk', 'goodbye', 'postponeOkNeutral', 'goodbyeNeutral'];

// Every file name a careless recording might use for a line.
const everyName = (id) => ['mp3', 'mp4', 'm4a', 'wav', 'ogg'].flatMap((ext) => [`${id}.${ext}`, ...['breakfast', 'lunch', 'dinner', 'night'].map((s) => `${id}.${s}.${ext}`)]);

test('the expected set is 28 files: plain lines, three lines per slot, and the intro', async () => {
  const { expectedClips } = await policyMod;
  const files = expectedClips(policy.plain);
  assert.equal(files.length, 28);
  assert.ok(files.includes('intro.mp3'));
  assert.ok(files.includes('askTaken.night.mp3'));
  for (const id of TEMPLATED) assert.ok(!files.some((f) => f.startsWith(`${id}.`)), `${id} is never recorded`);
});

test('templated lines are never played from a clip, even when a file with that name exists', async () => {
  const { resolveClip } = await policyMod;
  for (const id of TEMPLATED) {
    const clips = everyName(id);
    assert.equal(resolveClip(id, {}, clips, policy), null, id);
    assert.equal(resolveClip(id, { slot: 'breakfast' }, clips, policy), null, `${id} with a slot`);
  }
});

test('a clip with a baked-in time is never played on a real call, in any language', async () => {
  const { resolveClip } = await policyMod;
  for (const code of lang.codes()) {
    const db = seed(new Date('2026-11-28T03:00:00Z'));
    const p = db.patients.find((x) => x.name.startsWith('Meena'));
    p.lang = code;
    // Pretend every possible file name is on disk, so only the policy decides.
    const clips = [...new Set(Object.keys(lang.get('en').lines).flatMap(everyName))];
    const call = flow.answer(db, flow.startNext(db, p.id));
    flow.reply(db, call, { text: 'later in 20 minutes' });
    const c2 = flow.answer(db, flow.startNext(db, p.id));
    flow.reply(db, c2, { text: 'taken' });
    flow.reply(db, c2, { text: 'yes' });
    for (const t of [...call.transcript, ...c2.transcript].filter((x) => x.who === 'bot')) {
      const file = resolveClip(t.lineId, t.params, clips, policy);
      if (/\d\d:\d\d|\d+ minutes|day \d+/i.test(t.en)) assert.equal(file, null, `${code} ${t.lineId}: "${t.en}" must use TTS`);
      if (file) assert.ok(!TEMPLATED.includes(t.lineId), `${code} ${t.lineId}`);
    }
  }
});

test('slot lines pick the clip for the call\'s own meal slot', async () => {
  const { resolveClip } = await policyMod;
  const clips = ['askTaken.breakfast.mp3', 'askTaken.dinner.mp3', 'askTaken.mp3', 'unclear.night.mp3'];
  assert.equal(resolveClip('askTaken', { slot: 'dinner' }, clips, policy), 'askTaken.dinner.mp3');
  assert.equal(resolveClip('askTaken', { slot: 'lunch' }, clips, policy), null, 'no lunch clip: TTS, never the generic one');
  assert.equal(resolveClip('askTaken', {}, clips, policy), null);
  assert.equal(resolveClip('unclear', { slot: 'night' }, clips, policy), 'unclear.night.mp3');
});

test('the intro clip plays only for the hospital it was recorded for', async () => {
  const { resolveClip } = await policyMod;
  assert.equal(resolveClip('intro', { hospital: 'Sample City Hospital' }, ['intro.mp3'], policy), 'intro.mp3');
  assert.equal(resolveClip('intro', { hospital: 'Another Hospital' }, ['intro.mp3'], policy), null);
  assert.equal(resolveClip('intro', {}, ['intro.mp3'], policy), null);
  assert.equal(resolveClip('introInbound', {}, ['introInbound.mp3'], policy), 'introInbound.mp3');
});

test('call lines carry the slot and hospital a clip depends on', () => {
  const db = seed(new Date('2026-11-28T03:00:00Z'));
  const p = db.patients.find((x) => x.name.startsWith('Lakshmi'));
  const call = flow.answer(db, flow.startNext(db, p.id));
  const [intro] = call.turn.say;
  assert.deepEqual(intro.params, { hospital: 'Sample City Hospital' });
  const ask = call.turn.say.find((l) => l.lineId === 'askTaken');
  assert.equal(ask.params.slot, 'breakfast');
});

test('every language folder holds the 28 expected clips and no other mp3', async () => {
  const { expectedClips } = await policyMod;
  const files = expectedClips(policy.plain);
  for (const code of lang.codes()) {
    const have = fs.readdirSync(path.join(AUDIO, code)).filter((f) => f.endsWith('.mp3'));
    assert.deepEqual(files.filter((f) => !have.includes(f)), [], `${code} is missing clips`);
    assert.deepEqual(have.filter((f) => !files.includes(f)), [], `${code} has unexpected mp3 files`);
    const readme = fs.readFileSync(path.join(AUDIO, code, 'README.md'), 'utf8');
    for (const f of files) assert.ok(readme.includes(`\`${f}\``), `${code} README lists ${f}`);
  }
});

test('stale clips are gone from every language folder', () => {
  const stale = /^(greeting|sample|nurseComing|readback|goodbye|progress|takeNow|postponeOk)\./;
  for (const code of lang.codes()) {
    const left = fs.readdirSync(path.join(AUDIO, code)).filter((f) => stale.test(f));
    assert.deepEqual(left, [], code);
  }
});
