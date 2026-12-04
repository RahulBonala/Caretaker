'use strict';
// Each app screen also has a real address (/phone, /nurse, ...), so search engines and shared
// links see the screen's own title and description. The page is the same app: the browser opens
// the screen named by the address. Titles match the ones the app sets in public/js/app.js.
const fs = require('fs');
const path = require('path');

const BASE = 'https://caretaker-seven.vercel.app';
const SCREENS = {
  tour: { title: 'Interactive application tour', h1: 'See Care Taker in three minutes',
    desc: 'See Care Taker in three minutes: a guided walk from a verified prescription to a dose call in the patient\'s language, read back and confirmed.' },
  mobile: { title: 'App on every device', h1: 'Care Taker on every device',
    desc: 'Care Taker on a smartphone, a keypad phone, a tablet and a laptop: the patient and clinician apps in a voice-first after-care prototype for India.' },
  desk: { title: 'Hospital desk', h1: 'Hospital desk',
    desc: 'Register a patient going home with medicines. A nurse verifies the prescription before Care Taker makes any dose call.' },
  nurse: { title: 'Nurse board', h1: 'Nurse board',
    desc: 'The Care Taker nurse board: verify new patients and call back anyone who needs a person, with each flag in the patient\'s own words.' },
  phone: { title: 'Patient phone', h1: 'Patient phone',
    desc: 'What the patient hears and says on a Care Taker dose call, in their own language, by voice or keypad. Every dose is read back before it is logged.' },
  family: { title: 'Family', h1: 'Family',
    desc: 'A read-only Care Taker view for family members: the dose record and what the patient said, in the patient\'s own words.' },
  doctor: { title: 'Doctor', h1: 'Doctor',
    desc: 'The Care Taker doctor review: course completion and what patients said about their medicines, ready for the next review.' },
  devices: { title: 'Health devices', h1: 'Health devices',
    desc: 'Blood pressure, sugar, steps, calories, heart rate and sleep from connected devices, shown next to the Care Taker dose record.' },
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// index.html with the screen's title, description, canonical, social tags and heading.
function screenPage(name) {
  const s = SCREENS[name];
  if (!s) return null;
  const title = `${s.title} | Care Taker`;
  const url = `${BASE}/${name}`;
  let html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const swap = (re, to) => { html = html.replace(re, to); };
  swap(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  swap(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(s.desc)}">`);
  swap(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${url}">`);
  swap(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">`);
  swap(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(s.desc)}">`);
  swap(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${url}">`);
  swap(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${esc(title)}">`);
  swap(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${esc(s.desc)}">`);
  swap(/(<noscript>\s*<div class="ct-page">\s*)<h1>[^<]*<\/h1>\s*<p>[^<]*<\/p>/, `$1<h1>${esc(s.h1)}</h1>\n    <p>${esc(s.desc)}</p>`);
  return html;
}

module.exports = { SCREENS, BASE, screenPage };
