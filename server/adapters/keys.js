'use strict';
// Optional services only run when their keys are set. Nothing here is needed for the core flow.
function has(...names) { return names.every((n) => !!(process.env[n] && process.env[n].trim())); }
// The Sarvam key may also be saved under the name Sarvamapi (as on the Vercel project).
const SARVAM_ALIAS = 'Sarvamapi';
if (!has('SARVAM_API_KEY') && has(SARVAM_ALIAS)) process.env.SARVAM_API_KEY = process.env[SARVAM_ALIAS];
// The Gemini and ChatGPT keys may also be saved as Gemini_api_key and Chatgpt_api_key (as on the Vercel project).
const ALIASES = { GEMINI_API_KEY: 'Gemini_api_key', OPENAI_API_KEY: 'Chatgpt_api_key' };
for (const [name, alias] of Object.entries(ALIASES)) if (!has(name) && has(alias)) process.env[name] = process.env[alias];
function status() {
  return {
    sarvam: has('SARVAM_API_KEY'),
    twilio: has('TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM'),
    twilioPublicUrl: has('PUBLIC_URL'),
    demoCallTo: has('DEMO_CALL_TO'),
    llm: has('GEMINI_API_KEY') || has('OPENAI_API_KEY') || has('LLM_API_KEY'),
  };
}
// How a call is voiced: simulated (default, the on-screen phone as before), browser (live voice in the
// browser) or phone (a real phone call). Any other value means simulated.
const VOICE_MODES = ['simulated', 'browser', 'phone'];
function voiceMode() {
  const v = String(process.env.VOICE_MODE || '').trim().toLowerCase();
  return VOICE_MODES.includes(v) ? v : 'simulated';
}
class KeyNotSet extends Error { constructor(what) { super(`key not set: ${what}`); this.status = 503; } }
// The phone number every patient gets by default: set in the host's settings (DESK_PHONE), never in
// the code. Only a plain phone number is passed on.
function deskPhone() {
  const n = String(process.env.DESK_PHONE || '').trim();
  return /^\+?[\d\s()-]{6,20}$/.test(n) ? n : null;
}

module.exports = { has, status, KeyNotSet, voiceMode, VOICE_MODES, deskPhone };
