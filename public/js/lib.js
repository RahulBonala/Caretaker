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
const FLAG_KIND = { urgent: ['urgent', 'Urgent'], reading: ['later', 'Reading to review'], question: ['later', 'Health question'], checkTablet: ['pending', 'Check tablet'], stoppedEarly: ['stopped', 'Stopped early'], notReachable: ['missed', 'Not reachable'], nurse: ['later', 'Nurse to call'], tabletCount: ['later', 'Tablet count'], missed: ['missed', 'Missed'] };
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
