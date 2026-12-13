'use strict';
// Optional services only run when their keys are set. Nothing here is needed for the core flow.
function has(...names) { return names.every((n) => !!(process.env[n] && process.env[n].trim())); }
// The Sarvam key may also be saved under the name Sarvamapi (as on the Vercel project).
const SARVAM_ALIAS = 'Sarvamapi';
if (!has('SARVAM_API_KEY') && has(SARVAM_ALIAS)) process.env.SARVAM_API_KEY = process.env[SARVAM_ALIAS];
// The Gemini and ChatGPT keys may also be saved as Gemini_api_key and Chatgpt_api_key (as on the Vercel project).
// The Twilio API key may be saved as Twilio_keyname (its SK... id) and Twilio_clientscret (its secret).
const ALIASES = { GEMINI_API_KEY: ['Gemini_api_key'], OPENAI_API_KEY: ['Chatgpt_api_key'],
  TWILIO_API_KEY: ['Twilio_keyname'], TWILIO_API_SECRET: ['Twilio_clientscret', 'Twilio_clientsecret'] };
for (const [name, aliases] of Object.entries(ALIASES)) {
  const alias = aliases.find((a) => has(a));
  if (!has(name) && alias) process.env[name] = process.env[alias];
}
// A Twilio API key signs the app's own requests to Twilio in place of the auth token (Twilio's advice:
// a key can be revoked on its own). Only a real key id counts: SK and 32 hex characters, never the
// key's name. The auth token is still needed: Twilio signs its webhooks with it.
const TWILIO_KEY_ID = /^SK[0-9a-f]{32}$/i;
let twilioKeyRefused = false;
function twilioApiKey() {
  const sid = String(process.env.TWILIO_API_KEY || '').trim();
  if (!TWILIO_KEY_ID.test(sid) || !has('TWILIO_API_SECRET') || twilioKeyRefused) return null;
  return { sid, secret: process.env.TWILIO_API_SECRET.trim() };
}
function markTwilioKeyRefused() { twilioKeyRefused = true; }
// What the app does with the Twilio API key: used, refused by Twilio, or why it is not used.
function twilioApiKeyState() {
  if (!has('TWILIO_API_KEY') && !has('TWILIO_API_SECRET')) return 'not set';
  if (!TWILIO_KEY_ID.test(String(process.env.TWILIO_API_KEY || '').trim())) return 'not used: the key id must start with SK (the key SID, not its name)';
  if (!has('TWILIO_API_SECRET')) return 'not used: the key secret is not set';
  return twilioKeyRefused ? 'refused by Twilio: using the auth token' : 'used';
}
function status() {
  return {
    sarvam: has('SARVAM_API_KEY'),
    twilio: has('TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM'),
    twilioPublicUrl: has('PUBLIC_URL'),
    twilioApiKey: twilioApiKeyState() === 'used',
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

module.exports = { has, status, KeyNotSet, voiceMode, VOICE_MODES, deskPhone, twilioApiKey, twilioApiKeyState, markTwilioKeyRefused };
