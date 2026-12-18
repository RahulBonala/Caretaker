'use strict';
// Optional real phone call through Twilio. Runs only with TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM
// and a PUBLIC_URL that Twilio can reach for the speech webhooks. The call uses the same flow engine.
const { has, KeyNotSet, twilioApiKey, markTwilioKeyRefused } = require('./keys');
const { publicBase, callToken, sayVerb, PAUSE } = require('./phone-voice');
const { style } = require('../script/dose-call');

function esc(s) { return String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c])); }

async function placeCall(to, callId) {
  if (!has('TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM')) throw new KeyNotSet('TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM');
  if (!has('PUBLIC_URL')) throw new KeyNotSet('PUBLIC_URL');
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const base = publicBase();
  const q = webhookQuery(callId);
  const url = `${base}/api/twilio/voice?${q}`;
  const statusUrl = `${base}/api/twilio/status?${q}`;
  // Checked before Twilio sees them: one clean https address each, no stray characters.
  for (const u of [url, statusUrl]) {
    const x = new URL(u);
    if (x.href !== u || /\/\//.test(x.pathname) || /[\s"']/.test(u)) throw Object.assign(new Error('PUBLIC_URL makes a malformed webhook address. Set it to the bare https address of the app.'), { userError: true });
  }
  console.log(`twilio webhooks call=${callId} url=${JSON.stringify(`${new URL(url).host}${new URL(url).pathname}`)} status=${JSON.stringify(`${new URL(statusUrl).host}${new URL(statusUrl).pathname}`)} base_length=${base.length}`);
  const base0 = [['To', to.replace(/\s+/g, '')], ['From', String(process.env.TWILIO_FROM).replace(/\s+/g, '')], ['Url', url]];
  // Parameter sets, fullest first. The first is exactly what this trial accepted (call of 5 Dec,
  // 08:37 UTC). A trial refuses some parameters with 400 ("trial accounts have limited parameter
  // access", for example Method and StatusCallbackMethod), so on that refusal the call is tried
  // again with less. Method is never sent: POST is Twilio's default for Url and StatusCallback.
  const sets = [
    [...base0, ['StatusCallback', statusUrl], ...STATUS_EVENTS.map((ev) => ['StatusCallbackEvent', ev])],
    [...base0, ['StatusCallback', statusUrl]],
    base0,
  ];
  let last = null;
  for (const [i, pairs] of sets.entries()) {
    const names = pairs.map(([k]) => k).filter((k, j, a) => a.indexOf(k) === j);
    console.log(`twilio calls.create call=${callId} try=${i + 1} params=${names.join(',')}`);
    const res = await twilioFetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(pairs),
    });
    if (res.ok) {
      const out = await res.json();
      out.params = names;
      return out;
    }
    let e = {};
    try { e = await res.json(); } catch { e = {}; }
    const detail = [e.code && `code ${e.code}`, e.message && hideNumbers(e.message)].filter(Boolean).join(': ');
    // 401 (code 20003) means Twilio refused our keys, usually an auth token rotated in Twilio
    // but not updated in the host.
    const hint = res.status === 401 ? '. Check TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN (and the API key, if set) in the host, then redeploy' : '';
    last = `Twilio call failed with ${res.status}${detail ? ` (${detail})` : ''}${hint}`;
    console.error(`twilio calls.create call=${callId} try=${i + 1} refused: ${last}`);
    const paramsRefused = res.status === 400 && /parameter/i.test(String(e.message || ''));
    if (!paramsRefused) break;
  }
  throw Object.assign(new Error(last), { userError: true });
}

const STATUS_EVENTS = ['initiated', 'ringing', 'answered', 'completed'];

const basic = (user, pass) => 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
// Every request to Twilio signs in with the API key when one is set, else with the auth token. If
// Twilio refuses the key (401), the same request is sent once more with the auth token, and the key
// is left out from then on, so a wrong key never stops a call.
async function twilioFetch(url, init = {}) {
  const key = twilioApiKey();
  const token = basic(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
  const tries = key ? [basic(key.sid, key.secret), token] : [token];
  let res = null;
  for (const [i, authorization] of tries.entries()) {
    res = await fetch(url, { ...init, headers: { ...(init.headers || {}), authorization } });
    if (res.status !== 401 || i === tries.length - 1) return res;
    markTwilioKeyRefused();
    console.error('twilio: the API key was refused (401), signing in with the auth token instead');
  }
  return res;
}
const shortSid = (sid) => (sid ? `...${String(sid).slice(-6)}` : null);
const num = (v) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

// What one status report says, with every phone number left out.
function eventFacts(b = {}) {
  return {
    status: String(b.CallStatus || '') || null,
    duration: num(b.CallDuration !== undefined ? b.CallDuration : b.Duration),
    sip: num(b.SipResponseCode),
    answeredBy: b.AnsweredBy ? String(b.AnsweredBy) : null,
    errorCode: b.ErrorCode ? String(b.ErrorCode) : null,
    errorMessage: b.ErrorMessage ? hideNumbers(b.ErrorMessage).slice(0, 200) : null,
  };
}

async function twilioGet(pathAndQuery) {
  if (!has('TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN')) throw new KeyNotSet('TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN');
  const res = await twilioFetch(`https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}${pathAndQuery}`);
  if (!res.ok) throw Object.assign(new Error(`Twilio lookup failed with ${res.status}`), { userError: true });
  return res.json();
}

// One call as Twilio's REST API knows it, plus its notifications (errors and warnings), numbers hidden.
function callSummary(c) {
  return { sid: shortSid(c.sid), direction: c.direction || null, status: c.status || null, duration: num(c.duration),
    answeredBy: c.answered_by || null, startTime: c.start_time || null, endTime: c.end_time || null };
}
async function callDetails(sid) {
  const c = await twilioGet(`/Calls/${encodeURIComponent(sid)}.json`);
  let notifications = [];
  try {
    const n = await twilioGet(`/Calls/${encodeURIComponent(sid)}/Notifications.json?PageSize=20`);
    notifications = (n.notifications || []).map((x) => ({ errorCode: x.error_code || null, level: x.log === '0' || x.log === 0 ? 'error' : 'warning',
      message: x.message_text ? hideNumbers(decodeURIComponent(String(x.message_text).replace(/\+/g, ' '))).slice(0, 300) : null }));
  } catch (err) { notifications = [{ errorCode: null, level: 'unknown', message: err.message }]; }
  return { ...callSummary(c), notifications, alerts: await callAlerts(sid) };
}

// Twilio's Monitor alerts for one call: the error code, the address Twilio asked for and the
// start of the reply it got. This is what the Debugger shows, read through the API.
async function monitorGet(pathAndQuery) {
  const res = await twilioFetch(`https://monitor.twilio.com/v1${pathAndQuery}`);
  if (!res.ok) throw Object.assign(new Error(`Twilio alerts lookup failed with ${res.status}`), { userError: true });
  return res.json();
}
const pathOnly = (u) => { try { const x = new URL(u); return `${x.host}${x.pathname}`; } catch { return null; } };
async function callAlerts(sid) {
  try {
    const list = await monitorGet(`/Alerts?ResourceSid=${encodeURIComponent(sid)}&PageSize=5`);
    return Promise.all((list.alerts || []).slice(0, 3).map(async (a) => {
      let full = a;
      try { full = await monitorGet(`/Alerts/${encodeURIComponent(a.sid)}`); } catch { full = a; }
      const text = full.alert_text ? hideNumbers(decodeURIComponent(String(full.alert_text).replace(/\+/g, ' '))) : null;
      return { errorCode: full.error_code || null, level: full.log_level || null, text: text ? text.slice(0, 400) : null,
        requestMethod: full.request_method || null, requestUrl: pathOnly(full.request_url),
        responseBody: full.response_body ? hideNumbers(String(full.response_body)).slice(0, 300) : null };
    }));
  } catch (err) { return [{ errorCode: null, level: 'unknown', text: err.message }]; }
}
async function recentCalls(limit = 5) {
  const list = await twilioGet(`/Calls.json?PageSize=${Math.min(20, Math.max(1, limit))}`);
  return Promise.all((list.calls || []).map((c) => callDetails(c.sid)));
}

// Ends a real call now (Calls API, Status=completed): a decline on the page stops the ring at once.
// Ends a real call at once. A call still ringing is "canceled"; one in progress is "completed".
// If Twilio refuses the first (the call moved on meanwhile), the other is tried.
async function hangupCall(sid, { answered = false } = {}) {
  if (!has('TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN')) throw new KeyNotSet('TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN');
  const url = `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Calls/${encodeURIComponent(sid)}.json`;
  const send = (status) => twilioFetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams([['Status', status]]),
    signal: AbortSignal.timeout(5000),
  });
  const order = answered ? ['completed', 'canceled'] : ['canceled', 'completed'];
  let res = await send(order[0]);
  if (!res.ok) res = await send(order[1]);
  if (!res.ok) throw Object.assign(new Error(`Twilio could not end the call (${res.status})`), { userError: true });
  return res.json();
}

// The query on every webhook address: the call and its token (see phone-voice.js).
function webhookQuery(callId) { return `callId=${encodeURIComponent(callId)}&t=${callToken(callId)}`; }

// Twilio's error text can repeat the dialled number; the page never shows a phone number.
// Account and call ids (AC..., CA...) are hidden too: the page never shows an id that names the account.
function hideNumbers(s) { return String(s).replace(/\b(AC|CA|PN|SK)[0-9a-fA-F]{32}\b/g, '$1...').replace(/\+?\d[\d\s().-]{5,}\d/g, 'the number'); }

// TwiML for one turn of the flow. `said` holds ready-made verbs for the lines (see phone-voice.js);
// without it the lines use Twilio's own voice.
function twiml(call, langInfo, said) {
  if (said === undefined) said = (call.turn ? call.turn.say : []).map((l) => sayVerb(l, langInfo)).join(PAUSE());
  if (!call.turn || call.turn.expect === 'none') return `<?xml version="1.0" encoding="UTF-8"?><Response>${said}<Hangup/></Response>`;
  const base = publicBase();
  const q = esc(webhookQuery(call.id));
  // A keypad question stops for a key at once (barge-in). Silence of 6 seconds counts.
  const input = call.turn.expect === 'key' ? 'dtmf' : 'speech dtmf';
  // A language whose file names a speech model uses it (Twilio's default heard Kannada as silence).
  // A model needs a whole-second speechTimeout. After a silence, the call tries the default again.
  const model = call.turn.expect !== 'key' && !call.plainSpeech ? langInfo.gather : null;
  // No barge-in on a spoken question: words said while the question plays are not taken as its
  // answer. So a "no" said again during the pause after a reply never answers the next question.
  // A yes or no question ends the reply after one second of quiet; an open one (a time, a reason)
  // waits two, so a longer answer is not cut.
  const quick = ['identity', 'consent', 'confirm', 'takeNow', 'stopConfirm'].includes(call.turn.stage);
  const speech = call.turn.expect === 'key' ? ''
    : model ? ` speechTimeout="${quick ? style.modelSpeechTimeoutShort : style.modelSpeechTimeout}" speechModel="${esc(model.speechModel)}" bargeIn="false"`
      : ' speechTimeout="auto" bargeIn="false"';
  const language = model ? model.language : langInfo.speechCode;
  // Live captions: on a speech turn Twilio also posts what it hears while the patient is still
  // speaking. Display only (see /api/twilio/partial). Asked for on every speech turn: Twilio's
  // page for Gather does not limit it by speech model, and a recognizer that sends none costs
  // nothing. TWILIO_LIVE_CAPTIONS=off turns it off; =plain keeps it to the default recognizer.
  const captions = String(process.env.TWILIO_LIVE_CAPTIONS || '').trim().toLowerCase();
  const live = call.turn.expect !== 'key' && captions !== 'off' && !(model && captions === 'plain')
    ? ` partialResultCallback="${esc(base)}/api/twilio/partial?${q}&amp;seq=${Number(call.turn.seq) || 0}"` : '';
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Gather input="${input}" numDigits="1" timeout="${call.turn.expect === 'key' ? 10 : style.silenceSeconds}"${speech} language="${esc(language)}" action="${esc(base)}/api/twilio/gather?${q}"${live}>${said}</Gather><Redirect>${esc(base)}/api/twilio/gather?${q}&amp;silence=1</Redirect></Response>`;
}

module.exports = { hangupCall, webhookQuery, placeCall, twiml, hideNumbers, eventFacts, callDetails, recentCalls, shortSid, STATUS_EVENTS };
