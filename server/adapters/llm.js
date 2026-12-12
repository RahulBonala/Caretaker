'use strict';
// Optional: suggest an intent for a misheard reply so a nurse can add a keyword.
// The model may only pick from the fixed intent list. It never logs a dose and never writes advice.
const { has, KeyNotSet } = require('./keys');
const { PRIORITY } = require('../intents');

async function suggestIntent(text, langName) {
  if (!has('LLM_API_KEY')) throw new KeyNotSet('LLM_API_KEY');
  const allowed = [...PRIORITY, 'unclear'];
  const res = await fetch(process.env.LLM_API_URL || 'https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': process.env.LLM_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: process.env.LLM_MODEL || 'claude-haiku-5-5',
      max_tokens: 20,
      system: `You label short replies a patient gave on a medicine reminder call. Reply with exactly one word from this list: ${allowed.join(', ')}. If unsure, reply unclear.`,
      messages: [{ role: 'user', content: `Language: ${langName}. Reply: "${text}"` }],
    }),
  });
  if (!res.ok) throw new Error(`LLM request failed with ${res.status}`);
  const json = await res.json();
  const word = String((json.content && json.content[0] && json.content[0].text) || '').trim().split(/\s+/)[0];
  return allowed.includes(word) ? word : 'unclear';
}

// ---- prescription text to a structured draft (OpenAI or Gemini; Anthropic reuses LLM_API_KEY)
// Which provider: LLM_PROVIDER if set, else the first one with a key. Null when none is set.
const PROVIDER_KEYS = { openai: 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY', anthropic: 'LLM_API_KEY' };
function wanted() { return String(process.env.LLM_PROVIDER || '').trim().toLowerCase(); }
function provider() {
  const want = wanted();
  if (PROVIDER_KEYS[want]) return has(PROVIDER_KEYS[want]) ? want : null;
  return ['openai', 'gemini'].find((p) => has(PROVIDER_KEYS[p])) || null;
}
function missingKey() { return PROVIDER_KEYS[wanted()] || 'OPENAI_API_KEY or GEMINI_API_KEY'; }

const EXTRACT_PROMPT = `You copy data from the text of one medical prescription into JSON. Copy only what the text says.
Never guess, never fill in a usual value, never add a medicine. If a field is missing or unreadable, use null.
Return exactly this shape:
{"patientName": string|null, "hospital": string|null, "doctor": string|null,
 "items": [{"medicine": string|null, "strength": string|null, "doseCount": number|null,
   "timing": [{"slot": "breakfast"|"lunch"|"dinner"|"night"} or {"time": "HH:MM"}], "days": number|null, "note": string|null}]}
Timing: morning or after breakfast is breakfast, afternoon or lunch is lunch, evening or dinner is dinner, bedtime or night is night.
A pattern like 1-0-1 means morning, afternoon, night (use breakfast, lunch, dinner). A written clock time goes in "time" (24 hour).
Strength keeps its unit as written (for example "500 mg"). doseCount is tablets or units each time.
Creams, sunscreen, moisturiser, shampoo or hair wash are items too, with their timing as written.`;

async function extractPrescription(text, { fetchImpl = fetch } = {}) {
  const which = provider();
  if (!which) throw new KeyNotSet(missingKey());
  const input = `Prescription text:\n<<<\n${String(text || '').slice(0, 8000)}\n>>>`;
  let raw;
  if (which === 'openai') {
    // https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
    const res = await fetchImpl(process.env.OPENAI_API_URL || 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.OPENAI_MODEL || 'gpt-5.6', response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: EXTRACT_PROMPT }, { role: 'user', content: input }] }),
    });
    if (!res.ok) throw new Error(`OpenAI request failed with ${res.status}`);
    const json = await res.json();
    raw = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
  } else if (which === 'gemini') {
    // https://ai.google.dev/api/generate-content (models.generateContent, x-goog-api-key header)
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
    const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: EXTRACT_PROMPT }] }, contents: [{ role: 'user', parts: [{ text: input }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
    });
    if (!res.ok) throw new Error(`Gemini request failed with ${res.status}`);
    const json = await res.json();
    const parts = json && json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts;
    raw = parts && parts.map((p) => p.text || '').join('');
  } else {
    const res = await fetchImpl(process.env.LLM_API_URL || 'https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': process.env.LLM_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.LLM_MODEL || 'claude-haiku-5-5', max_tokens: 1500, system: `${EXTRACT_PROMPT}\nReply with the JSON only.`,
        messages: [{ role: 'user', content: input }] }),
    });
    if (!res.ok) throw new Error(`LLM request failed with ${res.status}`);
    const json = await res.json();
    raw = json && json.content && json.content[0] && json.content[0].text;
  }
  const m = String(raw || '').match(/\{[\s\S]*\}/);
  if (!m) throw new Error('The model gave no readable answer');
  return { draft: JSON.parse(m[0]), provider: which };
}

module.exports = { suggestIntent, extractPrescription, provider, missingKey, EXTRACT_PROMPT };
