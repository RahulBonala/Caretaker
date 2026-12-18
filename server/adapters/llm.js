'use strict';
// Optional: a language model reads a reply the keyword rules could not, or a long, mixed reply
// ("I did not take it at lunch, I took it this morning, I was going out").
// Gemini is tried first, then ChatGPT, then Claude: whichever keys are set.
//
// Safety, by design:
//   - the model may only pick a label from a fixed list; anything else counts as unclear;
//   - it never logs a dose: a "taken" from the model only leads to the read-back question,
//     and only a clear spoken yes (or a pressed 1) to that question logs the dose (see flow.js);
//   - it never writes advice: the English gist is for the care team's transcript only;
//   - a slow or failed model never holds the call up: after a short wait the keyword rules decide.
const { has, KeyNotSet } = require('./keys');
const { PRIORITY } = require('../intents');

// tookOtherTime: the patient says they took this dose, but at another time than asked about.
const LABELS = [...PRIORITY, 'tookOtherTime', 'unclear'];
const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS) || 4000;
// On a live call the patient is waiting in silence: every model together gets this long, then the
// keyword rules decide. The nurse's misheard list has no such hurry.
const LIVE_BUDGET_MS = Number(process.env.LLM_LIVE_BUDGET_MS) || 2500;

const MEANINGS = {
  unwell: 'feels unwell, pain, side effects', doubleDose: 'took more than prescribed', optOut: 'wants no more calls',
  wrongPerson: 'not the patient, wrong number', wantPerson: 'wants a nurse or a person', someoneElse: 'a family member is answering for the patient',
  stopped: 'stopped the medicine', notEaten: 'has not eaten yet', later: 'busy, call later', question: 'asks a health or medicine question', checkMedicine: 'is not sure it is the right medicine, or asks to have it checked',
  unsure: 'does not remember', notTaken: 'has not taken this dose', taken: 'has taken this dose at its time', no: 'plain no',
  yes: 'plain yes', goAhead: 'go ahead, speaking, tell me', tookOtherTime: 'took this dose, but at another time than asked (for example earlier, in the morning)',
  unclear: 'none of these, or not sure',
};

function prompt({ text, langName, question, slot, now }) {
  const list = LABELS.map((l) => `${l}: ${MEANINGS[l] || l}`).join('\n');
  return {
    system: 'You read one reply a patient gave on an automated medicine reminder call in India. The reply may mix '
      + 'an Indian language with English and may have speech recognition errors. Read the whole reply, not single words. '
      + 'Pick exactly one label from this list:\n' + list + '\n'
      + 'If the patient says they skipped the asked dose but took it at another time, the label is tookOtherTime. '
      + 'If the patient says they will take it later, at a time of day ("at night", "after one hour", "when I get home"), the label is later. '
      + 'If unsure, pick unclear. Never give advice. '
      + 'Answer only with JSON: {"label": "<label>", "english": "<the reply translated to plain English, under 25 words>", '
      + '"minutes": <for later only: minutes from now until the time the patient named, as a whole number, or null if no time was named. Evening is 6:30 pm, night is 9:00 pm>}',
    user: `Language: ${langName}.${now ? ` Time now: ${now}.` : ''} The call asked: "${question || ''}"${slot ? ` (about the ${slot} dose)` : ''}. Patient reply: "${text}"`,
  };
}

// The model's answer, kept only if it is one of the labels.
function read(raw) {
  const s = String(raw || '').trim();
  let label = '';
  let english = '';
  let minutes = null;
  try {
    const j = JSON.parse(s.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    label = String(j.label || j.intent || '').trim();
    english = String(j.english || '').trim().slice(0, 200);
    const m = Number(j.minutes);
    if (j.minutes !== null && j.minutes !== undefined && Number.isFinite(m) && m >= 1 && m <= 16 * 60) minutes = Math.round(m);
  } catch { label = s.split(/\s+/)[0] || ''; }
  label = label.replace(/[^A-Za-z]/g, '');
  const intent = LABELS.includes(label) ? label : 'unclear';
  return { intent, english, ...(intent === 'later' && minutes ? { minutes } : {}) };
}

async function post(url, headers, body, ms = TIMEOUT_MS) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), Math.max(1, Math.min(ms, TIMEOUT_MS)));
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    if (!res.ok) throw Object.assign(new Error(`request failed with ${res.status}`), { status: res.status });
    return await res.json();
  } finally { clearTimeout(t); }
}

// A label needs no long thinking: Gemini answers sooner with it off. A model that refuses the
// setting is asked again without it, and never with it again.
let geminiThinkingOff = String(process.env.GEMINI_THINKING || '').trim().toLowerCase() !== 'on';

const PROVIDERS = [
  { name: 'gemini', key: 'GEMINI_API_KEY', async ask(p, ms) {
    const model = process.env.GEMINI_MODEL || 'gemini-flash-latest';
    const send = (off) => post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { 'x-goog-api-key': process.env.GEMINI_API_KEY },
      { systemInstruction: { parts: [{ text: p.system }] }, contents: [{ role: 'user', parts: [{ text: p.user }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', ...(off ? { thinkingConfig: { thinkingBudget: 0 } } : {}) } }, ms());
    let j;
    try { j = await send(geminiThinkingOff); } catch (err) {
      if (!(geminiThinkingOff && err.status === 400)) throw err;
      geminiThinkingOff = false;
      j = await send(false);
    }
    const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    return parts.map((x) => x.text || '').join('');
  } },
  { name: 'chatgpt', key: 'OPENAI_API_KEY', async ask(p, ms) {
    const j = await post('https://api.openai.com/v1/chat/completions', { authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      { model: process.env.OPENAI_MODEL || 'gpt-4o-mini', temperature: 0, response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: p.system }, { role: 'user', content: p.user }] }, ms());
    return (((j.choices || [])[0] || {}).message || {}).content || '';
  } },
  { name: 'claude', key: 'LLM_API_KEY', async ask(p, ms) {
    const j = await post(process.env.LLM_API_URL || 'https://api.anthropic.com/v1/messages',
      { 'x-api-key': process.env.LLM_API_KEY, 'anthropic-version': '2023-06-01' },
      { model: process.env.LLM_MODEL || 'claude-haiku-5-5', max_tokens: 200, system: p.system, messages: [{ role: 'user', content: p.user }] }, ms());
    return ((j.content || [])[0] || {}).text || '';
  } },
];

const available = () => PROVIDERS.filter((x) => has(x.key));
// Set LLM_LIVE=off to keep the live call on keyword rules only, even with a key set.
const liveOn = () => String(process.env.LLM_LIVE || '').trim().toLowerCase() !== 'off' && available().length > 0;

// { intent, english, by } from the first model that answers, or null (no key, all failed or too slow).
// With budgetMs (a live call), all models together get that long; a model is not asked at all
// once less than a quarter of a second is left.
async function understand(input, { budgetMs } = {}) {
  const p = prompt(input);
  const end = budgetMs ? Date.now() + budgetMs : Infinity;
  const ms = () => Math.min(TIMEOUT_MS, end - Date.now());
  for (const prov of available()) {
    if (ms() < 250) { console.error(`llm ${prov.name} skipped: no time left on the call`); break; }
    try {
      const out = read(await prov.ask(p, ms));
      return { ...out, by: prov.name };
    } catch (err) {
      console.error(`llm ${prov.name} failed: ${err.name === 'AbortError' ? 'too slow' : err.message}`);
    }
  }
  return null;
}

// For the nurse's misheard list: suggest a label for one reply.
async function suggestIntent(text, langName) {
  if (!available().length) throw new KeyNotSet('GEMINI_API_KEY, OPENAI_API_KEY or LLM_API_KEY');
  const out = await understand({ text, langName });
  return out ? out.intent : 'unclear';
}

module.exports = { understand, suggestIntent, liveOn, available, read, prompt, LABELS, LIVE_BUDGET_MS };
