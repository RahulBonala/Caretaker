// Shared helpers: API calls, escaping, icons, status pills, toasts, formatting.

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
export const post = (path, body = {}) => api(path, { method: 'POST', body });

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// Keeps a patient dropdown in step with the data on every refresh, even while it has focus (it keeps
// focus after a choice is made from it, so waiting for blur meant new patients never showed). The
// options are rewritten only when the list itself changed, and the chosen value stays chosen.
export function fillSelect(sel, items, selected) {
  if (!sel) return;
  const keep = selected ?? sel.value;
  const html = items.map((o) => `<option value="${esc(o.value)}"${o.disabled ? ' disabled' : ''}>${esc(o.label)}</option>`).join('');
  if (sel.dataset.html !== html) { sel.innerHTML = html; sel.dataset.html = html; }
  if (keep && sel.value !== keep && items.some((o) => o.value === keep)) sel.value = keep;
}

export const icon = (name, cls = '') => `<svg class="ct-icon ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

const STATUS = {
  taken: ['taken', 'check', 'Taken'],
  later: ['later', 'clock', 'Later'],
  urgent: ['urgent', 'alert', 'Urgent'],
  stopped: ['stopped', 'stop', 'Stopped early'],
  missed: ['missed', 'missed', 'Missed'],
  unclear: ['unclear', 'question', 'Unclear'],
  pending: ['pending', 'pending', 'Pending'],
};
export function status(kind, label) {
  const [cls, ic, text] = STATUS[kind] || STATUS.pending;
  return `<span class="ct-status ct-status--${cls}">${icon(ic)}${esc(label || text)}</span>`;
}

// Dose slot status -> pill
export function slotStatus(s) {
  switch (s.status) {
    case 'taken': return status('taken', `Taken ${s.takenAt ? hm(s.takenAt) : ''}`.trim());
    case 'postponed': return status('later', `Later, ${hm(s.due)}`);
    case 'flagged': return status('urgent', 'Nurse to call');
    case 'stopped': return status('stopped');
    case 'missed': return status('missed');
    case 'cancelled': return status('missed', 'Cancelled');
    case 'calling': return status('pending', 'Calling now');
    default: return status('pending', `Pending, ${hm(s.due)}`);
  }
}

// Reply intent -> pill
const INTENT_KIND = { taken: 'taken', yes: 'taken', key1: 'taken', later: 'later', notEaten: 'later', someoneElse: 'later', key2: 'later',
  unwell: 'urgent', doubleDose: 'urgent', wantPerson: 'urgent', key3: 'urgent', stopped: 'stopped', optOut: 'stopped', key9: 'stopped',
  notTaken: 'missed', no: 'missed', unclear: 'unclear' };
export const intentStatus = (intent, label) => status(INTENT_KIND[intent] || 'unclear', label);

// Flag type -> pill
const FLAG_KIND = { urgent: ['urgent', 'Urgent'], reading: ['later', 'Reading to review'], report: ['later', 'Report to review'], sheet: ['later', 'Prescription to check'], question: ['later', 'Health question'], checkTablet: ['pending', 'Check tablet'], stoppedEarly: ['stopped', 'Stopped early'], notReachable: ['missed', 'Not reachable'], nurse: ['later', 'Nurse to call'], tabletCount: ['later', 'Tablet count'], missed: ['missed', 'Missed'] };
export const flagStatus = (f) => status(...(FLAG_KIND[f.type] || ['missed', f.type]));

const IST = { timeZone: 'Asia/Kolkata' };
// Times on screen use the 12-hour clock people read: "8:30 pm", never "20:30".
export const twelve = (hhmm) => {
  const m = /^(\d{1,2}):(\d\d)$/.exec(String(hhmm || ''));
  if (!m) return String(hhmm || '');
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`;
};
export const hm = (iso) => (iso ? twelve(new Date(iso).toLocaleTimeString('en-GB', { ...IST, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })) : '');
// The part of the day, as the call says it: "this morning", "tonight", "tomorrow evening".
const PART = (h) => (h >= 4 && h < 12 ? 'morning' : h >= 12 && h < 16 ? 'afternoon' : h >= 16 && h < 19 ? 'evening' : 'night');
export const partOfDay = (iso) => PART(Number(new Date(iso).toLocaleTimeString('en-GB', { ...IST, hour: '2-digit', hourCycle: 'h23' })));
export const dayName = (date) => new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
export const dateShort = (iso) => new Date(iso).toLocaleDateString('en-GB', { ...IST, day: 'numeric', month: 'short' });
export const when = (iso) => `<time datetime="${esc(iso)}">${esc(dateShort(iso))}, ${esc(hm(iso))}</time>`;

export const SLOT_LABEL = { breakfast: 'After breakfast', lunch: 'After lunch', dinner: 'After dinner', night: 'Bedtime' };

export function toast(message, kind = 'ok') {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = `ct-toast${kind === 'error' ? ' ct-toast--error' : ''}`;
  el.innerHTML = `${icon(kind === 'error' ? 'alert' : 'check')}<span>${esc(message)}</span>`;
  box.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

export function progress(value, max, label, right = '', accent = false) {
  return `<div class="ct-progress${accent ? ' ct-progress--accent' : ''}">
    <div class="ct-progress__label"><strong>${esc(label)}</strong><span>${esc(right)}</span></div>
    <progress max="${Number(max) || 1}" value="${Number(value) || 0}">${esc(label)}</progress></div>`;
}

export function empty(text, iconName = 'check', action = '') {
  return `<div class="ct-empty">${icon(iconName)}<p>${esc(text)}</p>${action}</div>`;
}

export function skeleton(rows = 3) {
  const bars = Array.from({ length: rows }, () => '<span class="ct-skeleton__bar"></span>').join('');
  return `<div class="ct-skeleton" aria-hidden="true">${bars}</div>`;
}

// A page-shaped placeholder for a screen that is still loading: a title, a line and three cards.
export function pageSkeleton() {
  const card = `<div class="ct-page-skeleton__card">${skeleton(4)}</div>`;
  return `<div class="ct-page ct-page-skeleton" aria-busy="true">
    <span class="visually-hidden">Loading</span>
    <span class="ct-skeleton__bar ct-page-skeleton__title"></span>
    <span class="ct-skeleton__bar ct-page-skeleton__line"></span>
    <div class="ct-page-skeleton__cards">${card.repeat(3)}</div>
  </div>`;
}

// One line of a dose call: the bot in the call language (English under it), the patient with what was heard.
export function callLine(t, code = 'en') {
  if (t.who === 'system') return `<p class="ct-phone__line ct-phone__line--system">${esc(t.text)}</p>`;
  if (t.who === 'bot') {
    const isEn = code === 'en';
    const main = isEn && t.en ? t.en : t.text;
    const sub = !isEn && t.en && t.en !== main ? `<span class="ct-phone__line-en">${esc(t.en)}</span>` : '';
    return `<p class="ct-phone__line ct-phone__line--bot" lang="${esc(code)}">${esc(main)}${sub}</p>`;
  }
  return `<p class="ct-phone__line ct-phone__line--patient">${esc(t.text || '(silence)')}<span class="ct-phone__line-en">${esc(t.label || '')}${t.english ? `: ${esc(t.english)}` : ''}</span></p>`;
}

// Polled screens rewrite a node only when its markup changed, so hover, focus and scroll survive.
// A change after the first paint fades in softly (ct-refreshed), so new data arrives without a
// flash; the first paint uses the skeleton reveal. Keyboard focus goes back to the same control.
const REDUCED = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function focusKey(n) {
  if (n.id) return `#${CSS.escape(n.id)}`;
  const parts = Object.entries(n.dataset || {})
    .map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`);
  if (n.name) parts.push(`[name="${CSS.escape(n.name)}"]`);
  return parts.length ? n.tagName.toLowerCase() + parts.join('') : null;
}
// A table too wide for its box scrolls sideways inside it. A keyboard can only scroll a box that
// takes the focus, so the box is given one for as long as it scrolls, and loses it when it fits.
// It is looked at again whenever its contents are painted or its own width changes.
function fitTable(box) {
  if (box.scrollWidth > box.clientWidth + 1) {
    box.tabIndex = 0;
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', ((box.querySelector('caption') || {}).textContent || 'Table').trim());
  } else for (const a of ['tabindex', 'role', 'aria-label']) box.removeAttribute(a);
}
const tableBoxes = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => entries.forEach((e) => fitTable(e.target))) : null;
function watchTables(node) {
  const around = node.closest('.ct-table-wrap');
  for (const box of [...(around ? [around] : []), ...node.querySelectorAll('.ct-table-wrap')]) {
    fitTable(box);
    if (tableBoxes) tableBoxes.observe(box);
  }
}

export function paint(node, html, { fade = true } = {}) {
  if (!node) return false;
  node.removeAttribute('aria-busy');
  if (node.dataset.html === html) return false;
  const first = node.dataset.html === undefined;
  const top = node.scrollTop;
  const active = document.activeElement;
  const key = active && active !== node && node.contains(active) ? focusKey(active) : null;
  node.innerHTML = html;
  node.dataset.html = html;
  node.scrollTop = top;
  watchTables(node);
  if (key) { const back = node.querySelector(key); if (back) back.focus({ preventScroll: true }); }
  if (fade && !first && !REDUCED()) {
    node.classList.remove('ct-refreshed');
    void node.offsetWidth; // restart the fade when two changes come close together
    node.classList.add('ct-refreshed');
  }
  return true;
}

export function errorBox(text = 'Could not load. Check your connection.') {
  return `<div class="ct-error-box" role="alert"><span>${icon('alert')}${esc(text)}</span><button type="button" class="ct-btn ct-btn--secondary ct-btn--sm" data-retry="1">${icon('refresh')}Retry</button></div>`;
}

// Runs an async action with a loading state on the button.
export async function busy(btn, fn) {
  if (btn) { btn.classList.add('ct-btn--loading'); btn.setAttribute('aria-busy', 'true'); }
  try { return await fn(); }
  finally { if (btn) { btn.classList.remove('ct-btn--loading'); btn.removeAttribute('aria-busy'); } }
}

// Shared config (languages, keys), loaded once.
let configPromise = null;
// A failed load is forgotten, so the next caller tries again.
export const config = () => (configPromise ||= api('/api/config').catch((e) => { configPromise = null; throw e; }));
export async function langInfo(code) {
  const c = await config();
  return c.langs.find((l) => l.code === code) || c.langs.find((l) => l.code === 'en');
}
export function langTag(l) {
  return l && !l.reviewed ? `<span class="ct-tag" title="Lines and keywords not yet checked by a native speaker">Language under review</span>` : '';
}

export function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { return null; }
  return value;
}

// The app clock (the time now in IST, or the simulated time), set by app.js on every poll.
let clock = { clock: '', time: '--:--', date: '' };
export function setClock(c) { clock = c; }
export const clockIso = () => clock.clock || '';
// The clock's date ("2026-12-12") and 24-hour time ("20:30") in India Standard Time.
export const clockParts = () => ({ date: clock.date || '', time: clock.time || '' });
export const clockTime = () => twelve(clock.time);
// The simulated day, written out: "Saturday, 28 November".
export const clockDay = () => (clock.date ? new Date(clock.date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) : '');
export const clockLabel = () => (clock.date ? `${twelve(clock.time)}, ${new Date(clock.date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}` : twelve(clock.time));

export function waitLabel(createdAt) {
  if (!createdAt || !clock.clock) return '';
  const mins = Math.max(0, Math.round((Date.parse(clock.clock) - Date.parse(createdAt)) / 60000));
  return mins >= 60 ? `Waiting ${Math.round(mins / 60)} h` : `Waiting ${mins} min`;
}

// ---- prescription photos, packs, reports and triage ---------------------------------------------
// A phone photo is several megabytes. It is drawn smaller here, in the browser, so the upload is
// quick on a slow network. Handwriting needs its pixels, so a page keeps 1600 on its long side
// where that fits under the size one stored photo may have, and is drawn smaller only if it must.
const PHOTO_STEPS = [[1600, 0.72], [1600, 0.6], [1400, 0.6], [1200, 0.58], [1100, 0.55]];
const PHOTO_CHARS = 820000;
const HEIC_RE = /\.(heic|heif)$/i;
const isHeic = (file) => /hei[cf]/i.test(file.type || '') || HEIC_RE.test(file.name || '');
// iPhone photos are HEIC. Safari opens them itself; other browsers need a decoder, fetched only
// when such a photo is chosen (public/vendor/heic2any.min.js, copied there on install).
let heicReady = null;
function heicDecoder() {
  if (!heicReady) {
    heicReady = new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = '/vendor/heic2any.min.js';
      tag.onload = () => (window.heic2any ? resolve(window.heic2any) : reject(new Error('no decoder')));
      tag.onerror = () => reject(new Error('no decoder'));
      document.head.appendChild(tag);
    }).catch((err) => { heicReady = null; throw err; });
  }
  return heicReady;
}
const openImage = (blob) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('cannot open')); };
  img.src = url;
});
const kindOf = (file) => (file.name && /\.[a-z0-9]+$/i.test(file.name) ? file.name.split('.').pop().toUpperCase() : (file.type || 'this kind').replace('image/', '').toUpperCase());
// One photo, drawn as a JPEG small enough to send and to keep. Any picture the browser can open is
// taken (JPG, PNG, WebP, GIF, BMP, AVIF), and HEIC with the decoder. max and quality draw it
// smaller than usual (a pack needs less than a page of handwriting).
export async function shrinkImage(file, max = PHOTO_STEPS[0][0], quality = PHOTO_STEPS[0][1]) {
  let img;
  try { img = await openImage(file); } catch {
    if (!isHeic(file)) throw new Error(`This browser cannot open a ${kindOf(file)} file as a photo. Use a JPG, PNG, HEIC or WebP photo.`);
    try {
      const decode = await heicDecoder();
      const out = await decode({ blob: file, toType: 'image/jpeg', quality: 0.9 });
      img = await openImage(Array.isArray(out) ? out[0] : out);
    } catch { throw new Error('This HEIC photo could not be opened here. Send it as a JPG, or set the iPhone camera to "Most Compatible".'); }
  }
  const steps = [[max, quality], ...PHOTO_STEPS.filter(([m, q]) => m < max || (m === max && q < quality))];
  let last = '';
  for (const [side, q] of steps) {
    const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'white'; // a PNG with no background is drawn on white, never on black
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    last = c.toDataURL('image/jpeg', q);
    if (last.length <= PHOTO_CHARS) break;
  }
  return last;
}
// The photos picked in one go, in the order they were picked: each becomes one page. A file that
// cannot be opened is named in the error, and the ones before it are still returned.
export async function photosFrom(files, { room = 4, onPage } = {}) {
  const pages = [];
  const failed = [];
  for (const file of [...files].slice(0, room)) {
    try { const page = await shrinkImage(file); pages.push(page); if (onPage) onPage(page); } catch (err) { failed.push(err.message); }
  }
  return { pages, failed, left: Math.max(0, files.length - room) };
}
// A read that tells its steps as they happen: one JSON line each from the server, the reading
// last. onStep gets each step ({ stage, model, state: 'start' | 'done' | 'text', ok, ms, text }).
// Where the browser or a proxy holds the lines back, the reading still arrives at the end.
export async function postStream(path, body, onStep) {
  const res = await fetch(`${path}${path.includes('?') ? '&' : '?'}stream=1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const fail = (data) => { const err = new Error((data && data.error) || `Request failed (${res.status})`); err.status = res.status; return err; };
  if (!res.ok || !/ndjson/.test(res.headers.get('content-type') || '') || !res.body) {
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok || !data) throw fail(data);
    return data;
  }
  const reader = res.body.getReader();
  const text = new TextDecoder();
  let buffer = '';
  let result = null;
  const take = (line) => {
    if (!line.trim()) return;
    const msg = JSON.parse(line);
    if (msg.step && onStep) onStep(msg.step);
    if (msg.result) result = msg.result;
    if (msg.error) throw fail(msg);
  };
  for (;;) {
    const { value, done } = await reader.read();
    buffer += text.decode(value || new Uint8Array(), { stream: !done });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    lines.forEach(take);
    if (done) break;
  }
  take(buffer);
  if (!result) throw fail(null);
  return result;
}
// The steps of a read, as a short list a person can follow while it happens.
const STEP_NAMES = { 'sarvam-ocr': 'Sarvam OCR reads the printed and written text', gemini: 'Gemini reads the photo', chatgpt: 'ChatGPT reads the photo' };
export function readSteps(steps = [], { busy = true } = {}) {
  const rows = [];
  for (const st of steps) {
    if (!STEP_NAMES[st.stage]) continue;
    const row = rows.find((r) => r.stage === st.stage) || rows[rows.push({ stage: st.stage }) - 1];
    if (st.state === 'text') { row.text = st.text; continue; }
    Object.assign(row, { state: st.state === 'start' ? 'start' : st.ok ? 'ok' : 'failed', ms: st.ms, error: st.error, model: st.model || row.model });
  }
  if (!rows.length) return busy ? `<p class="ct-reading__line">${spinner()}<span>Sending the photo to the readers</span></p>` : '';
  return `<ol class="ct-reading__steps">${rows.map((r) => `<li class="ct-reading__step ct-reading__step--${r.state}">
      ${r.state === 'start' ? spinner() : icon(r.state === 'ok' ? 'check' : 'alert')}
      <span><strong>${esc(STEP_NAMES[r.stage])}</strong>${r.state === 'start' ? '' : ` <span class="small muted tabular">${r.state === 'ok' ? `${(Number(r.ms) / 1000).toFixed(1)} s` : esc(r.error === 'not waited for: the other reader had answered' ? 'slower than the other reader: not waited for' : r.error || 'no answer')}</span>`}
      ${r.text ? `<details class="ct-reading__text"><summary>Text found on the page</summary><pre>${esc(r.text)}</pre></details>` : ''}</span></li>`).join('')}</ol>`;
}
const spinner = () => '<span class="ct-spinner" aria-hidden="true"></span>';
// How far a read has come, 0 to 4, for its progress bar: one for each reader that has answered
// (well or not), and the last quarter is the comparing, which ends when the lines appear.
export const readProgress = (steps = []) => Math.min(3, new Set(steps.filter((st) => STEP_NAMES[st.stage] && st.state === 'done').map((st) => st.stage)).size);
export async function imageFromUrl(url) {
  const blob = await (await fetch(url)).blob();
  return shrinkImage(blob, 1100, 0.62);
}
// A sheet can have up to four pages, and all of them travel in one request.
export const MAX_PAGES = 4;
// A report to keep: a photo is made smaller like any other photo, a PDF is taken as it is.
const MAX_DOC_BYTES = 2900000;
export function fileToKeep(file) {
  if (file.type === 'application/pdf') {
    if (file.size > MAX_DOC_BYTES) return Promise.reject(new Error('That PDF is over 3 MB. Take a photo of each page instead.'));
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('That file could not be opened.'));
      reader.readAsDataURL(file);
    });
  }
  if (!/^image\//.test(file.type)) return Promise.reject(new Error('Choose a PDF or a photo.'));
  return shrinkImage(file, 1600, 0.7);
}

// The made-up sample sheets for the demo: photos in public/img/rx and a reading to fall back on.
export const SAMPLE_SHEETS = [
  { key: 'cardiology', label: 'Printed sheet', note: 'One dose corrected by hand', pages: ['/img/rx/sample-printed.jpg'] },
  { key: 'handwritten', label: 'Handwritten, Telugu', note: 'Two lines are hard to read', pages: ['/img/rx/sample-handwritten.jpg'] },
  { key: 'neuro', label: 'Out-patient slip', note: 'Two-mark doses, one written over', pages: ['/img/rx/sample-neuro.jpg'] },
  { key: 'skin', label: 'Skin clinic, 2 pages', note: 'Creams, a shampoo, a line with no times', pages: ['/img/rx/sample-skin-1.jpg', '/img/rx/sample-skin-2.jpg'] },
  { key: 'discharge', label: 'Discharge summary', note: 'Eight medicines, three high risk', pages: ['/img/rx/sample-discharge.jpg'] },
].map((x) => ({ ...x, src: x.pages[0] }));
// Packs to hold up to the camera. The first group are photos of real packs (a pack carries no
// patient's name); the second are made up, drawn to match the sample sheets.
export const SAMPLE_PACKS = [
  { key: 'ginkoren_box', label: 'A box', src: '/img/rx/pack-ginkoren-box.jpg', real: true },
  { key: 'inderal_cut', label: 'A strip cut short', src: '/img/rx/pack-inderal-cut.jpg', real: true },
  { key: 'flupistor_cut', label: 'Half a strip', src: '/img/rx/pack-flupistor-cut.jpg', real: true },
  { key: 'telvas_h', label: 'A full strip, back', src: '/img/rx/pack-telvas-h.jpg', real: true },
  { key: 'easywin_torn', label: 'A torn strip', src: '/img/rx/pack-easywin-torn.jpg', real: true },
  { key: 'redotil', label: 'One capsule left', src: '/img/rx/pack-redotil.jpg', real: true },
  { key: 'plain_foil', label: 'The plain side', src: '/img/rx/pack-plain-foil.jpg', real: true },
  { key: 'three', label: 'Three strips at once', src: '/img/rx/pack-three.jpg', real: true },
  { key: 'acnelude', label: 'A spray box', src: '/img/rx/pack-acnelude.jpg', real: true },
  { key: 'aspirin', label: 'Aspirin 75', src: '/img/rx/strip-aspirin.jpg' },
  { key: 'atorvastatin', label: 'Atorvastatin 40', src: '/img/rx/strip-atorvastatin.jpg' },
  { key: 'metoprolol', label: 'Metoprolol 25', src: '/img/rx/strip-metoprolol.jpg' },
  { key: 'pantoprazole', label: 'Pantoprazole 40', src: '/img/rx/strip-pantoprazole.jpg' },
  { key: 'amoxiclav', label: 'Amoxiclav 625', src: '/img/rx/strip-amoxiclav.jpg' },
  { key: 'cetirizine', label: 'Cetirizine 10', src: '/img/rx/strip-cetirizine.jpg' },
  { key: 'expired', label: 'Past its expiry date', src: '/img/rx/strip-expired.jpg' },
  { key: 'blurred', label: 'A blurred photo', src: '/img/rx/strip-blurred.jpg' },
];
// Sample lab reports: real result rows, with a made-up person and lab.
export const SAMPLE_REPORTS = [
  { key: 'checkup_november', label: 'Health check, 56 results' },
  { key: 'panel_october', label: 'Follow-up panel, 69 results' },
];

// How a sheet was read, said plainly, so a sample reading is never mistaken for a live one.
const READERS = { 'sarvam-ocr': 'Sarvam OCR', gemini: 'Gemini', chatgpt: 'ChatGPT', rules: 'the form rules' };
export function readBy(mode, provider = '') {
  if (mode === 'fixture') return 'Sample reading, not a live one';
  if (mode === 'parsed') return 'Read from the typed text';
  if (mode === 'unread') return 'Could not be read';
  if (provider === 'previewed') return 'Read from the photo';
  const names = String(provider).split('+').map((x) => READERS[x]).filter(Boolean);
  if (!names.length) return 'Read from the photo';
  const [ocr, ...models] = names[0] === 'Sarvam OCR' ? names : [null, ...names];
  const who = models.length > 1 ? `${models.join(' and ')}, compared line by line` : models[0] || 'the form rules';
  return `${ocr ? 'Text by Sarvam OCR, then read' : 'Read'} by ${who}`;
}

// ---- how sure a reading is: one scale, three bands, always with the reasons -------------------
const BAND = { clear: ['taken', 'check', 'Clear'], check: ['later', 'question', 'Check'], hard: ['urgent', 'alert', 'Hard to read'] };
const bandOf = (score) => (score >= 85 ? 'clear' : score >= 60 ? 'check' : 'hard');
// The band as a pill: colour, icon and word together, with the score beside the word.
export function bandChip(band, score) {
  const [cls, ic, text] = BAND[band] || BAND.check;
  const n = Number.isFinite(Number(score)) ? ` <span class="tabular">${Math.round(Number(score))}</span>` : '';
  return `<span class="ct-status ct-status--${cls}" title="How sure the reading is, out of 100">${icon(ic)}${text}${n}</span>`;
}
// A line as the screens carry it: from a sheet preview (snake case) or from a saved draft.
function lineFacts(i) {
  const score = i.score ?? (i.confidence !== null && i.confidence !== undefined ? Math.round(Number(i.confidence) * 100) : null);
  return { score, band: i.band || (score === null ? 'check' : bandOf(score)), reasons: i.reasons || [], unclear: i.unclear_words || i.unclearWords || [], alternatives: i.alternatives || [] };
}
export const lineBand = (i) => lineFacts(i).band;
const KIND_TAG = { as_needed: ['pending', 'Only when needed: no calls'], as_directed: ['pending', 'Put on or used: no calls'] };

// One line read from a sheet: what it says, what it means in plain words, and what to look at twice.
// plain: the row as a patient sees it, with no score and no reasons, only whether the nurse will
// look at the line twice.
export function rxRow(i, { plain = false } = {}) {
  const f = lineFacts(i);
  // Put on at set times: reminders only if the patient wants them. Said in its own tag, and with
  // how often it is used where a tablet would show a dose.
  const optional = i.schedule === 'applied';
  const noCalls = i.schedule && i.schedule !== 'timed' && !optional;
  const noTimes = i.schedule === 'timed' && !(i.slots || []).length;
  const cls = noCalls ? 'ct-rxrow--muted' : i.high_risk_flag ? 'ct-rxrow--risk' : f.band === 'clear' ? '' : f.band === 'hard' ? 'ct-rxrow--hard' : 'ct-rxrow--low';
  const sure = f.band === 'clear' && !i.high_risk_flag && !noTimes;
  const tags = [
    i.high_risk_flag && !plain ? `<span class="ct-status ct-status--urgent">${icon('alert')}High risk</span>` : '',
    noCalls ? `<span class="ct-status ct-status--${KIND_TAG[i.schedule][0]}">${icon('pending')}${KIND_TAG[i.schedule][1]}</span>` : '',
    optional ? `<span class="ct-status ct-status--later">${icon('clock')}${esc(i.often || 'Put on')}: reminders if wanted</span>` : '',
    noTimes && !plain ? `<span class="ct-status ct-status--urgent">${icon('clock')}Times not on the sheet</span>` : '',
    plain ? (noCalls ? '' : sure ? `<span class="ct-status ct-status--taken">${icon('check')}Read clearly</span>` : `<span class="ct-status ct-status--later">${icon('question')}Your nurse will double-check</span>`)
      : f.score === null ? '' : bandChip(f.band, f.score),
  ].join('');
  const why = plain ? [] : [...f.reasons];
  if (!plain && !why.length && f.unclear.length) why.push(`Not sure of the ${f.unclear.join(' and ')}`);
  const dose = `${i.strength || ''} ${i.unit || ''}`.trim();
  // The form is said only when the name does not already say it ("Ketoconazole Shampoo").
  const form = i.form && i.form !== 'tablet' && !new RegExp(`${i.form}|solution|soln|cream|gel|wash|moisturi`, 'i').test(i.drug_name || '') ? i.form : '';
  if (plain) {
    return `<li class="ct-rxrow ${cls}"><span class="ct-rxrow__name">${esc(i.drug_name || 'A line that could not be read')} <span class="muted">${esc(dose)}${form ? `${dose ? ', ' : ''}${esc(form)}` : ''}</span></span>
      <span class="ct-rxrow__tags">${tags}</span>
      <span class="ct-rxrow__when">${esc(i.meaning || '')}</span>
      ${i.instructions ? `<span class="ct-rxrow__when">On the sheet: ${esc(i.instructions)}</span>` : ''}</li>`;
  }
  return `<li class="ct-rxrow ${cls}"><span class="ct-rxrow__name">${i.no ? `<span class="ct-rxrow__no tabular">${esc(i.no)}</span>` : ''}${esc(i.drug_name || 'Name not read')} <span class="muted">${esc(dose)}${form ? `${dose ? ', ' : ''}${esc(form)}` : ''}</span></span>
    <span class="ct-rxrow__tags">${tags}</span>
    <span class="ct-rxrow__when">${esc(i.meaning || '')}</span>
    ${i.instructions ? `<span class="ct-rxrow__when">On the sheet: ${esc(i.instructions)}</span>` : ''}
    ${why.length ? `<ul class="ct-rxrow__why">${why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    ${f.alternatives.length ? `<span class="ct-rxrow__note">Could also be: ${esc(f.alternatives.join(', '))}</span>` : ''}
    ${i.note ? `<span class="ct-rxrow__note">${esc(i.note)}</span>` : ''}
    ${i.high_risk_reason ? `<span class="ct-rxrow__risk">${esc(i.high_risk_reason)}</span>` : ''}
    <span class="ct-rxrow__raw">As written: ${esc(i.raw_text)}</span></li>`;
}
// The whole sheet in one line: its band, and how many lines sit in each.
export function sheetScore(sheet) {
  if (!sheet || !sheet.lines) return '';
  const parts = [sheet.clear ? `${sheet.clear} clear` : '', sheet.check ? `${sheet.check} to check` : '', sheet.hard ? `${sheet.hard} hard to read` : ''].filter(Boolean).join(', ');
  return `<p class="ct-sheetscore">${bandChip(sheet.band, sheet.score)}<span>The reading of this sheet: ${esc(parts)}. A nurse checks every line whatever the score.</span></p>`;
}
// What the checks found about the whole sheet. stop: someone must say it is right. ack names the
// checkbox that says so (left out where nobody on this screen can settle it).
const WARN = { stop: ['urgent', 'alert'], warn: ['warn', 'question'], info: ['', 'info'] };
export function warningList(warnings = [], { ack = '', acked = false, ackText = 'I have checked this and it is right' } = {}) {
  if (!warnings.length) return '';
  const stops = warnings.filter((w) => w.level === 'stop');
  const row = (w) => { const [kind, ic] = WARN[w.level] || WARN.info; return `<div class="ct-notice ${kind ? `ct-notice--${kind}` : ''}">${icon(ic)}<p class="small">${esc(w.text)}</p></div>`; };
  const tick = stops.length && ack ? `<label class="ct-check ct-warnings__ack"><input type="checkbox" ${ack} ${acked ? 'checked' : ''}><span>${esc(ackText)}</span></label>` : '';
  return `<div class="ct-warnings">${warnings.map(row).join('')}${tick}</div>`;
}
export const hasStop = (warnings = []) => warnings.some((w) => w.level === 'stop');
// The printed top of a sheet: where it is from, who wrote it and when.
export const dateLong = (isoDate) => (isoDate ? new Date(`${isoDate}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
export function headerLine(h) {
  if (!h) return '';
  const bits = [h.hospital, h.doctor, h.date ? dateLong(h.date) : ''].filter(Boolean);
  return bits.length ? bits.join(', ') : '';
}

// A photo of a sheet or pack, with a note under it and a zoom control (handled by onSheetClick).
export function sheetFigure(src, alt, caption) {
  return `<figure class="ct-sheet"><div class="ct-sheet__view" data-zoom tabindex="0" role="group" aria-label="${esc(alt)}. Scroll to read it.">
    <img src="${esc(src)}" alt="${esc(alt)}"></div>
    <figcaption><span>${esc(caption)}</span><button class="ct-sheet__zoom" type="button" data-zoom>Zoom in</button></figcaption></figure>`;
}
// Every page of a sheet, one under the other, each with its own zoom (on a phone: side by side,
// swiped through). opened: the pages have just come out of the pile they were read in.
export function sheetPages(images, alt, caption, { opened = false } = {}) {
  const list = (images || []).filter(Boolean);
  if (list.length < 2) return list.length ? sheetFigure(list[0], alt, caption) : '';
  return `<div class="ct-sheets ct-sheets--many${opened ? ' ct-sheets--opened' : ''}">${list.map((src, n) => sheetFigure(src, `${alt}, page ${n + 1} of ${list.length}`, `Page ${n + 1} of ${list.length}. ${caption}`)).join('')}</div>`;
}
export function onSheetClick(e) {
  const z = e.target.closest('[data-zoom]');
  if (!z) return false;
  const fig = z.closest('.ct-sheet');
  const on = fig.classList.toggle('is-zoomed');
  fig.querySelector('.ct-sheet__zoom').textContent = on ? 'Fit to width' : 'Zoom in';
  return true;
}

// Severity pill: colour, icon and words together, never colour alone.
const SEVERITY = { critical: ['urgent', 'alert', 'Emergency'], high: ['urgent', 'alert', 'Urgent'], medium: ['later', 'clock', 'Soon'], low: ['missed', 'pending', 'Routine'] };
export function severityStatus(sev) {
  const [cls, ic, text] = SEVERITY[sev] || SEVERITY.low;
  return `<span class="ct-status ct-status--${cls}${sev === 'critical' ? ' ct-status--solid' : ''}">${icon(ic)}${esc(text)}</span>`;
}

// ---- a medicine pack that was shown to the camera ---------------------------------------------
const EXPIRY = { expired: ['urgent', 'alert', 'Past its expiry date'], soon: ['later', 'clock', 'Expires soon'], ok: ['taken', 'check', 'In date'], unsure: ['later', 'question', 'Date not sure'], unknown: ['pending', 'question', 'Not read'] };
export function expiryChip(st) {
  const [cls, ic, text] = EXPIRY[st] || EXPIRY.unknown;
  return `<span class="ct-status ct-status--${cls}">${icon(ic)}${text}</span>`;
}
const PACK_WORD = { strip: 'Strip', box: 'Box', bottle: 'Bottle', tube: 'Tube', sachet: 'Sachet', pack: 'Pack' };
// What was read off one pack, as a short list. Only what was read is shown.
export function packFacts(p) {
  const made = (p.composition || []).map((c) => `${c.name}${c.strength ? ` ${c.strength} ${c.unit || ''}`.trimEnd() : ''}`).join(' + ');
  const left = p.unitsLeft !== null && p.unitsLeft !== undefined ? `${p.unitsLeft}${p.unitsTotal ? ` of ${p.unitsTotal}` : ''} left in the pack` : '';
  const rows = [
    ['Printed name', p.brand || ''], ['Contains', made],
    ['Expiry date', `${p.expiry ? `${esc(p.expiry)} ` : ''}${expiryChip(p.expiryStatus)}`, true],
    ['Made', p.made || ''], ['Batch', p.batch || ''], ['Count', left], ['Written by hand', p.handNotes || ''],
  ].filter(([, v]) => v);
  const why = (p.reasons || []).length ? `<ul class="ct-rxrow__why">${p.reasons.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '';
  return `<div class="ct-packfacts"><p class="ct-packfacts__head"><strong>${esc(PACK_WORD[p.type] || 'Pack')}${p.partial ? ', part of it missing' : ''}</strong>${p.readable ? bandChip(p.band, p.score) : ''}</p>
    <dl class="ct-dl">${rows.map(([k, v, html]) => `<dt>${esc(k)}</dt><dd>${html ? v : esc(v)}</dd>`).join('')}</dl>${why}
    ${p.note ? `<p class="small muted">${esc(p.note)}</p>` : ''}</div>`;
}

// ---- reports and other documents --------------------------------------------------------------
// "Range" here is always the range printed on the report beside the result (the column says so).
const OUTSIDE = { high: 'Above range', low: 'Below range', critical_high: 'Critical, high', critical_low: 'Critical, low' };
// What a report shows, in one plain line: how many rows, how many outside their printed range.
export function reportSummary(doc) {
  const r = doc.read;
  if (!r) return 'Kept as a file. Not read yet.';
  if (r.mode === 'unread') return 'Kept as a file. The app could not read the results from it.';
  const s = r.summary || {};
  const out = s.outside ? `${s.outside} outside the range printed on the report${s.critical ? `, ${s.critical} marked critical` : ''}` : 'none marked outside the printed range';
  return `${s.total} ${s.total === 1 ? 'result' : 'results'} read, ${out}.`;
}
// Result rows as printed. With only: 'outside', just the rows outside their printed range.
export function resultsTable(rows, { caption = 'Results as printed on the report' } = {}) {
  if (!rows || !rows.length) return '';
  // Rows of one panel stay together, panels in the order the report first names them.
  const order = [...new Set(rows.map((r) => r.panel || ''))];
  const sorted = [...rows].sort((a, b) => order.indexOf(a.panel || '') - order.indexOf(b.panel || ''));
  let panel = null;
  const body = sorted.map((r) => {
    const head = r.panel !== panel ? `<tr class="ct-results__panel"><th colspan="4" scope="colgroup">${esc(r.panel || 'Results')}</th></tr>` : '';
    panel = r.panel;
    const mark = r.outside ? `<span class="ct-status ct-status--${r.outside.startsWith('critical') ? 'urgent' : 'later'}">${icon(r.outside.endsWith('low') ? 'arrow-down' : 'arrow-up')}${esc(OUTSIDE[r.outside])}</span>` : '';
    return `${head}<tr class="${r.outside ? 'ct-results__out' : ''}"><th scope="row">${esc(r.test)}</th><td class="tabular"><strong>${esc(r.value)}</strong> ${esc(r.unit || '')}</td><td class="tabular"${r.range ? ' data-label="Range"' : ''}>${esc(r.range || '')}</td><td>${mark}</td></tr>`;
  }).join('');
  return `<div class="ct-table-wrap ct-results-wrap"><table class="ct-table ct-results"><caption class="visually-hidden">${esc(caption)}</caption>
    <thead><tr><th scope="col">Test</th><th scope="col">Result</th><th scope="col">Range printed</th><th scope="col">Against that range</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

// Who a report from the phone lens came from, for the small label beside it.
export const reportedBy = (r) => (r.byCarer ? 'Reported by a carer' : 'Self reported');
// A self report from the phone lens, in one plain line. status: taken, later, urgent or missed.
export function reportLine(r) {
  const pack = r.printed ? `reads ${r.printed}` : '';
  const many = r.packs > 1 ? `Showed ${r.packs} packs` : 'Showed a pack';
  if (r.kind === 'checkin') {
    if (r.logged) return { text: `Dose check-in${r.medicine ? ` for ${r.medicine}` : ''}: said yes and confirmed it. Logged as taken.`, status: 'taken' };
    if (r.result === 'urgent') return { text: `Dose check-in${r.medicine ? ` for ${r.medicine}` : ''}: needs a nurse. Not logged as taken.`, status: 'urgent' };
    if (r.result === 'postponed') return { text: 'Dose check-in: asked to be called later. Not logged.', status: 'later' };
    return { text: `Dose check-in ended without a clear yes${r.result ? ` (${r.result})` : ''}. Not logged.`, status: 'missed' };
  }
  if (r.kind === 'strip') {
    if (r.match === 'matched' && r.expiry === 'expired') return { text: `${many}: ${pack}. It is on the checked prescription, but past its expiry date.`, status: 'urgent' };
    if (r.match === 'matched') return { text: `${many}: ${pack}. It is on the checked prescription.`, status: 'taken' };
    if (r.match === 'different') return { text: `${many}: ${pack}. Not on the checked prescription.`, status: 'urgent' };
    if (r.match === 'strength_differs') return { text: `${many}: ${pack}. The prescription says ${r.medicine || 'a different strength'}.`, status: 'urgent' };
    if (r.match === 'name_differs') return { text: `${many}: ${pack}. The prescription says ${r.medicine || 'a name close to it'}: ${r.sameContents ? 'the same contents' : 'close'}, but not the same name.`, status: r.sameContents ? 'later' : 'urgent' };
    if (r.match === 'same_ingredient') return { text: `${many}: ${pack}. Another brand of ${r.medicine || 'a medicine on the prescription'}.`, status: 'later' };
    if (r.match === 'partial') return { text: `${many} with part of the name missing: ${pack}. It looks like ${r.medicine || 'a medicine on the prescription'}.`, status: 'later' };
    if (r.match === 'unsure') return { text: `${many}: it seems to read ${r.printed || 'a name'}, but not for sure.`, status: 'later' };
    if (r.match === 'name_only') return { text: `Showed ${r.medicine || 'a pack'}: the strength could not be read.`, status: 'later' };
    if (r.match === 'worried') return { text: `${many}${pack ? ` (${pack})` : ''} and said something a nurse must hear.`, status: 'urgent' };
    return { text: `${many}: the photo could not be read.`, status: 'later' };
  }
  return { text: `Asked the nurse${r.hasPhoto ? ', with a photo' : ''}${r.words ? `: "${r.words}"` : ''}.`, status: r.severity === 'critical' || r.severity === 'high' ? 'urgent' : 'later' };
}
