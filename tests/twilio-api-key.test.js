'use strict';
// The Twilio API key signs the app's own requests to Twilio when it is a real key id (SK...); a
// refused key falls back to the auth token; the auth token still signs webhooks. Fake values only.
const test = require('node:test');
const assert = require('node:assert/strict');

const SID = 'AC' + '0'.repeat(32);
const KEY = 'SK' + '1'.repeat(32);
const user = (h) => Buffer.from(String(h).replace(/^Basic /, ''), 'base64').toString().split(':')[0];

function fresh(env) {
  for (const k of ['TWILIO_API_KEY', 'TWILIO_API_SECRET', 'Twilio_keyname', 'Twilio_clientscret', 'Twilio_clientsecret']) delete process.env[k];
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: 'fake-token' }, env);
  for (const m of ['../server/adapters/keys', '../server/adapters/twilio']) delete require.cache[require.resolve(m)];
  return { keys: require('../server/adapters/keys'), twilio: require('../server/adapters/twilio') };
}
function fakeTwilio(refuse = () => false) {
  const seen = [];
  global.fetch = async (url, init = {}) => {
    const who = user(init.headers.authorization);
    seen.push(who);
    const status = refuse(who) ? 401 : 200;
    return { ok: status === 200, status, json: async () => ({ sid: 'CA1', status: 'canceled' }) };
  };
  return seen;
}
const realFetch = global.fetch;
test.after(() => { global.fetch = realFetch; });

test('the key saved as Twilio_keyname and Twilio_clientscret signs requests to Twilio', async () => {
  const { keys, twilio } = fresh({ Twilio_keyname: KEY, Twilio_clientscret: 'fake-secret' });
  const seen = fakeTwilio();
  await twilio.hangupCall('CA1');
  assert.deepEqual(seen, [KEY]);
  assert.equal(keys.twilioApiKeyState(), 'used');
  assert.equal(keys.status().twilioApiKey, true);
});

test('a refused key falls back to the auth token at once, and is not tried again', async () => {
  const { keys, twilio } = fresh({ TWILIO_API_KEY: KEY, TWILIO_API_SECRET: 'wrong' });
  const seen = fakeTwilio((who) => who === KEY);
  await twilio.hangupCall('CA1');
  await twilio.hangupCall('CA2');
  assert.deepEqual(seen, [KEY, SID, SID]);
  assert.match(keys.twilioApiKeyState(), /refused/);
});

test('the key name instead of its SK id is not used, and says why', async () => {
  const { keys, twilio } = fresh({ Twilio_keyname: 'Caretaker', Twilio_clientscret: 'fake-secret' });
  const seen = fakeTwilio();
  await twilio.hangupCall('CA1');
  assert.deepEqual(seen, [SID]);
  assert.match(keys.twilioApiKeyState(), /must start with SK/);
});

test('no key: the auth token signs requests, as before', async () => {
  const { keys, twilio } = fresh({});
  const seen = fakeTwilio();
  await twilio.hangupCall('CA1');
  assert.deepEqual(seen, [SID]);
  assert.equal(keys.twilioApiKeyState(), 'not set');
  assert.equal(keys.status().twilioApiKey, false);
});
