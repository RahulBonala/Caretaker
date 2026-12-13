'use strict';
// A language model reads long or mixed replies. It helps the call understand, but the keyword
// rules keep the last word on safety, and a dose is still logged only after a spoken yes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { seed } = require('../server/seed');
const flow = require('../server/flow');
const M = require('../server/model');
const llm = require('../server/adapters/llm');
const { toDose } = require('./helpers');

const fresh = () => seed(new Date('2026-11-28T03:00:00Z'));
const pid = (db, name) => db.patients.find((p) => p.name.startsWith(name)).id;
const ringAndAnswer = (db, name) => toDose(flow, db, flow.answer(db, flow.startNext(db, pid(db, name))));

// The live Telugu reply from 13 Dec: "Did not take it at lunch, took it in the morning, went out at lunch, so did not take it."
const TELUGU = 'ఆ మధ్యాహ్నం వేసుకోలేదు పొద్దున్నే వేసుకున్నాను మధ్యాహ్నం బయటికి వెళ్తాను సో అందుకే వేసుకోలేదు';
const OTHER_TIME = { intent: 'tookOtherTime', english: 'I did not take it at lunch, I took it in the morning because I am going out.', by: 'gemini' };

test('keywords alone read the Telugu reply as not taken (the bug), the model reads it as taken at another time', () => {
  const db = fresh();
  const a = ringAndAnswer(db, 'Lakshmi');
  flow.reply(db, a, { text: TELUGU });
  assert.equal(a.stage, 'takeNow', 'keywords only: offers a call back');

  const db2 = fresh();
  const logs = db2.doseLogs.length;
  const call = ringAndAnswer(db2, 'Lakshmi');
  flow.reply(db2, call, { text: TELUGU, understood: OTHER_TIME });
  assert.equal(call.stage, 'confirm');
  assert.equal(call.turn.say.at(-1).lineId, 'readbackOtherTime');
  assert.equal(db2.doseLogs.length, logs, 'nothing logged before the yes');
  const said = call.transcript.filter((t) => t.who === 'patient').at(-1);
  assert.equal(said.intent, 'tookOtherTime');
  assert.equal(said.by, 'gemini');
  assert.match(said.english, /took it in the morning/);
});

test('a yes to the other-time read-back logs the dose, tells the nurse, and never offers a 20 minute call back', () => {
  const db = fresh();
  const logs = db.doseLogs.length;
  const call = ringAndAnswer(db, 'Lakshmi');
  flow.reply(db, call, { text: TELUGU, understood: OTHER_TIME });
  flow.reply(db, call, { text: 'అవును' });
  assert.equal(call.outcome, 'taken');
  assert.equal(db.doseLogs.length, logs + 1);
  assert.equal(db.doseLogs.at(-1).otherTime, true);
  const flag = db.flags.find((f) => f.intent === 'tookOtherTime');
  assert.ok(flag, 'the nurse is told');
  assert.match(flag.reason, /another time than scheduled/);
  assert.match(flag.reason, /took it in the morning/);
  const ids = call.turn.say.map((l) => l.lineId);
  assert.ok(ids.includes('tellingTeam'));
  assert.ok(!ids.includes('offerLater'));
  assert.notEqual(M.slot(db, call.slotId).status, 'postponed');
});

test('a no to the other-time read-back logs nothing and asks again', () => {
  const db = fresh();
  const logs = db.doseLogs.length;
  const call = ringAndAnswer(db, 'Lakshmi');
  flow.reply(db, call, { text: TELUGU, understood: OTHER_TIME });
  flow.reply(db, call, { text: 'కాదు' });
  assert.equal(call.stage, 'ask');
  assert.equal(db.doseLogs.length, logs);
  assert.ok(!db.flags.some((f) => f.intent === 'tookOtherTime'));
});

test('the model never says yes at the read-back: only a clear spoken yes logs', () => {
  const db = fresh();
  const logs = db.doseLogs.length;
  const call = ringAndAnswer(db, 'Lakshmi');
  flow.reply(db, call, { text: 'వేసుకున్నాను' });
  assert.equal(call.stage, 'confirm');
  flow.reply(db, call, { text: 'hmm maybe something like that I think so', understood: { intent: 'yes', english: 'yes', by: 'gemini' } });
  assert.equal(db.doseLogs.length, logs, 'a model yes at the read-back is not a yes');
  assert.notEqual(call.outcome, 'taken');
});

test('a model "taken" only leads to the read-back, never straight to a log', () => {
  const db = fresh();
  const logs = db.doseLogs.length;
  const call = ringAndAnswer(db, 'Lakshmi');
  flow.reply(db, call, { text: 'ha morning lunch both ayipoyindi andi', understood: { intent: 'taken', english: 'Yes, done', by: 'chatgpt' } });
  assert.equal(call.stage, 'confirm');
  assert.equal(db.doseLogs.length, logs);
});

test('the model never overrules a safety reply from the keywords', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Meena');
  flow.reply(db, call, { text: 'I feel dizzy but I took it', understood: { intent: 'taken', english: 'took it', by: 'gemini' } });
  assert.equal(call.outcome, 'urgent');
  const db2 = fresh();
  const c2 = ringAndAnswer(db2, 'Meena');
  flow.reply(db2, c2, { text: 'please stop calls', understood: { intent: 'later', by: 'gemini' } });
  assert.equal(c2.outcome, 'optOut');
});

test('the model may raise a reply to a safety one the keywords missed', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Meena');
  flow.reply(db, call, { text: 'my head is spinning since morning', understood: { intent: 'unwell', english: 'My head is spinning since morning.', by: 'gemini' } });
  assert.equal(call.outcome, 'urgent');
});

test('a model "later" with no time named asks when, never guesses one', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Meena');
  flow.reply(db, call, { text: 'abhi bahar hoon baad mein karo na', understood: { intent: 'later', by: 'gemini' } });
  assert.equal(call.stage, 'callbackWhen');
  assert.equal(call.turn.say.at(-1).lineId, 'askCallbackWhen');
});

test('an unknown model label is ignored', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Lakshmi');
  flow.reply(db, call, { text: TELUGU, understood: { intent: 'logTakenNow', by: 'gemini' } });
  assert.equal(call.stage, 'takeNow');
});

test('read keeps only listed labels', () => {
  assert.deepEqual(llm.read('{"label":"tookOtherTime","english":"took it earlier"}'), { intent: 'tookOtherTime', english: 'took it earlier' });
  assert.equal(llm.read('```json\n{"label":"notTaken"}\n```').intent, 'notTaken');
  assert.equal(llm.read('{"label":"logDose"}').intent, 'unclear');
  assert.equal(llm.read('not json at all').intent, 'unclear');
});

test('Gemini is asked first, ChatGPT answers when Gemini fails, and a failure everywhere gives null', async () => {
  const saved = { g: process.env.GEMINI_API_KEY, o: process.env.OPENAI_API_KEY, l: process.env.LLM_API_KEY, f: global.fetch };
  try {
    process.env.GEMINI_API_KEY = 'test-g';
    process.env.OPENAI_API_KEY = 'test-o';
    delete process.env.LLM_API_KEY;
    const asked = [];
    global.fetch = async (url) => {
      asked.push(String(url));
      if (String(url).includes('generativelanguage')) return { ok: false, status: 500, json: async () => ({}) };
      return { ok: true, json: async () => ({ choices: [{ message: { content: '{"label":"tookOtherTime","english":"took it in the morning"}' } }] }) };
    };
    const out = await llm.understand({ text: TELUGU, langName: 'Telugu', question: 'Did you take it?', slot: 'lunch' });
    assert.equal(out.intent, 'tookOtherTime');
    assert.equal(out.by, 'chatgpt');
    assert.ok(asked[0].includes('generativelanguage'), 'Gemini first');

    global.fetch = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"label":"notTaken","english":"not yet"}' }] } }] }) });
    assert.equal((await llm.understand({ text: 'x' })).by, 'gemini');

    global.fetch = async () => { throw new Error('offline'); };
    assert.equal(await llm.understand({ text: 'x' }), null);
  } finally {
    for (const [k, v] of [['GEMINI_API_KEY', saved.g], ['OPENAI_API_KEY', saved.o], ['LLM_API_KEY', saved.l]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    global.fetch = saved.f;
  }
});

test('with no key the live call stays on keyword rules', () => {
  const saved = { g: process.env.GEMINI_API_KEY, o: process.env.OPENAI_API_KEY, l: process.env.LLM_API_KEY };
  for (const k of ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'LLM_API_KEY']) delete process.env[k];
  try { assert.equal(llm.liveOn(), false); } finally {
    for (const [k, v] of [['GEMINI_API_KEY', saved.g], ['OPENAI_API_KEY', saved.o], ['LLM_API_KEY', saved.l]]) if (v !== undefined) process.env[k] = v;
  }
});

test('the keys saved as Gemini_api_key and Chatgpt_api_key are read', () => {
  const { execFileSync } = require('child_process');
  const out = execFileSync(process.execPath, ['-e', "require('./server/adapters/keys'); console.log(process.env.GEMINI_API_KEY + ' ' + process.env.OPENAI_API_KEY)"],
    { cwd: require('path').join(__dirname, '..'), env: { PATH: process.env.PATH, Gemini_api_key: 'g1', Chatgpt_api_key: 'o1' } }).toString().trim();
  assert.equal(out, 'g1 o1');
});

// "I will take it at night" / "after one hour": the call moves to that time, in any language,
// with or without a model key.
const T = require('../server/time');
for (const [code, text] of [['te', 'నేను నైట్ తీసుకుంటాను'], ['hi', 'मैं नाइट लेके ले लेता हूँ'], ['en', 'I will take it at night']]) {
  test(`"${text}" moves the call to tonight at 9:00 pm, and nothing is logged`, () => {
    const db = fresh();
    const logs = db.doseLogs.length;
    const call = ringAndAnswer(db, code === 'te' ? 'Lakshmi' : 'Meena');
    if (code !== 'te') M.patient(db, call.patientId).lang = code;
    flow.reply(db, call, { text });
    assert.equal(call.outcome, 'postponed');
    const s = M.slot(db, call.slotId);
    assert.equal(T.twelve(s.due), '9:00 pm');
    assert.ok(s.callBack, 'the call back rings by itself');
    assert.equal(db.doseLogs.length, logs);
    const said = call.turn.say.find((l) => l.lineId === 'postponeAt');
    assert.ok(said, 'said as a time of day, not in minutes');
    assert.match(said.en, /tonight at 9 pm/);
    const flag = db.flags.find((f) => f.slotId === s.id && f.type === 'nurse');
    assert.ok(flag, 'the nurse is told the dose moves far from its time');
    assert.match(flag.reason, /later than scheduled/);
  });
}

for (const [code, text] of [['te', 'ఇప్పుడు బయట ఉన్నాను ఒక గంట తర్వాత వేసుకుంటాను'], ['hi', 'abhi bahar hoon ek ghante baad le lunga'],
  ['en', 'currently I am outside, I will go home after one hour, then I will take it']]) {
  test(`"${text}" moves the call one hour on, said in minutes`, () => {
    const db = fresh();
    const call = ringAndAnswer(db, code === 'te' ? 'Lakshmi' : 'Meena');
    if (code !== 'te') M.patient(db, call.patientId).lang = code;
    const before = db.clock;
    flow.reply(db, call, { text });
    assert.equal(call.outcome, 'postponed');
    assert.equal((Date.parse(M.slot(db, call.slotId).due) - Date.parse(before)) / 60000, 60);
    assert.ok(call.turn.say.some((l) => l.lineId === 'postponeOk'));
  });
}

test('minutes said in the reply win over a part of the day', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Meena');
  M.patient(db, call.patientId).lang = 'en';
  const before = db.clock;
  flow.reply(db, call, { text: 'call me in 30 minutes, I will take it tonight' });
  assert.equal((Date.parse(M.slot(db, call.slotId).due) - Date.parse(before)) / 60000, 30);
});

test('a time the model names is used when the keywords hear none', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Meena');
  const before = db.clock;
  flow.reply(db, call, { text: 'when my son comes home from office I will have it', understood: { intent: 'later', minutes: 240, by: 'gemini' } });
  assert.equal(call.outcome, 'postponed');
  assert.equal((Date.parse(M.slot(db, call.slotId).due) - Date.parse(before)) / 60000, 240);
});

test('"I took it at night" is not moved: a past dose is not a call back', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Lakshmi');
  flow.reply(db, call, { text: 'వేసుకున్నాను' });
  assert.equal(call.stage, 'confirm');
});

test('the model gives minutes only for later', () => {
  assert.deepEqual(llm.read('{"label":"later","english":"at night","minutes":450}'), { intent: 'later', english: 'at night', minutes: 450 });
  assert.equal(llm.read('{"label":"taken","minutes":450}').minutes, undefined);
  assert.equal(llm.read('{"label":"later","minutes":99999}').minutes, undefined);
});

test('on a live call all models together get a short budget, then the keyword rules decide', async () => {
  const saved = { g: process.env.GEMINI_API_KEY, o: process.env.OPENAI_API_KEY, l: process.env.LLM_API_KEY, f: global.fetch };
  try {
    process.env.GEMINI_API_KEY = 'test-g';
    process.env.OPENAI_API_KEY = 'test-o';
    delete process.env.LLM_API_KEY;
    const asked = [];
    global.fetch = (url, opts) => new Promise((resolve, reject) => {
      asked.push(String(url));
      opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    });
    const t0 = Date.now();
    assert.equal(await llm.understand({ text: 'x' }, { budgetMs: 400 }), null);
    const took = Date.now() - t0;
    assert.ok(took < 900, `gave up after ${took} ms`);
    assert.equal(asked.length, 1, 'no time left for a second model');
  } finally {
    for (const [k, v] of [['GEMINI_API_KEY', saved.g], ['OPENAI_API_KEY', saved.o], ['LLM_API_KEY', saved.l]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    global.fetch = saved.f;
  }
});

test('Gemini is asked without thinking, and asked again plainly if it refuses that setting', async () => {
  const saved = { g: process.env.GEMINI_API_KEY, o: process.env.OPENAI_API_KEY, l: process.env.LLM_API_KEY, f: global.fetch };
  try {
    process.env.GEMINI_API_KEY = 'test-g';
    delete process.env.OPENAI_API_KEY;
    delete process.env.LLM_API_KEY;
    const bodies = [];
    global.fetch = async (url, opts) => {
      const b = JSON.parse(opts.body);
      bodies.push(b);
      if (b.generationConfig.thinkingConfig) return { ok: false, status: 400, json: async () => ({}) };
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"label":"notTaken","english":"not yet"}' }] } }] }) };
    };
    const out = await llm.understand({ text: 'x' }, { budgetMs: 2000 });
    assert.equal(out.intent, 'notTaken');
    assert.deepEqual(bodies[0].generationConfig.thinkingConfig, { thinkingBudget: 0 });
    assert.equal(bodies[1].generationConfig.thinkingConfig, undefined);
    await llm.understand({ text: 'y' });
    assert.equal(bodies.length, 3, 'the refused setting is not sent again');
  } finally {
    for (const [k, v] of [['GEMINI_API_KEY', saved.g], ['OPENAI_API_KEY', saved.o], ['LLM_API_KEY', saved.l]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    global.fetch = saved.f;
  }
});
