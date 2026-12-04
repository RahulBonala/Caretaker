'use strict';
// Makes the recorded .mp3 clips for live voice with Sarvam, once, on your own computer:
//   node --env-file=.env scripts/make-clips.js [en te]
// Only fixed lines (no name, time or number in them) are made; every other line is spoken
// fresh during the call. The key is read from SARVAM_API_KEY or Sarvamapi and never printed.
const fs = require('fs');
const path = require('path');
const keys = require('../server/adapters/keys');
const sarvam = require('../server/adapters/sarvam');
const lang = require('../server/lang');

async function main() {
  if (!keys.has('SARVAM_API_KEY')) {
    console.error('key not set: put SARVAM_API_KEY (or Sarvamapi) in .env, then run again.');
    process.exit(1);
  }
  const codes = process.argv.slice(2).length ? process.argv.slice(2) : ['en', 'te'];
  for (const code of codes) {
    const L = lang.get(code);
    if (L.code !== code) throw new Error(`Unknown language ${code}`);
    const dir = path.join(__dirname, '..', 'public', 'audio', code);
    fs.mkdirSync(dir, { recursive: true });
    for (const id of Object.keys(L.lines)) {
      const line = lang.line(code, id);
      if (!line.fixed) continue;
      const out = await sarvam.tts(line.text, L.speechCode);
      fs.writeFileSync(path.join(dir, `${id}.mp3`), Buffer.from(out.audio, 'base64'));
      console.log(`made ${code}/${id}.mp3`);
    }
  }
}

main().catch((err) => { console.error(err.message); process.exit(1); });
