// Motion: smooth wheel scrolling plus quiet scroll reveals, on every screen.
// - [data-reveal] (up, left, right) rises 24px over 0.4s.
// - [data-reveal-group] children rise 18px over 0.35s, 60ms apart (the numbered index rows).
// - Each starts when its top reaches 85% of the viewport and plays once.
// - prefers-reduced-motion: no smooth scroll and no reveals, everything is simply visible.
// Older blocks that use the .ct-reveal class join the same system.

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
let io = null;
let lenis = null;

function scan() {
  if (!io) return;
  document.querySelectorAll('.ct-reveal:not([data-reveal])').forEach((n) => n.setAttribute('data-reveal', 'up'));
  document.querySelectorAll('.ct-revealed:not([data-revealed])').forEach((n) => n.setAttribute('data-revealed', ''));
  document.querySelectorAll('[data-reveal]:not([data-revealed]):not([data-watched]), [data-reveal-group]:not([data-revealed]):not([data-watched])')
    .forEach((n) => { n.setAttribute('data-watched', ''); io.observe(n); });
}

export function initMotion() {
  if (reduced() || !('IntersectionObserver' in window)) return;
  document.documentElement.classList.add('ct-motion');
  io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.setAttribute('data-revealed', '');
      io.unobserve(e.target);
      // Once the staggered entrance is over, drop the delays so hover reacts at once.
      const settle = e.target;
      setTimeout(() => settle.setAttribute('data-settled', ''), 1200);
    }
  }, { rootMargin: '0px 0px -15% 0px', threshold: 0 });
  scan();
  let queued = 0;
  new MutationObserver(() => {
    if (queued) return;
    queued = requestAnimationFrame(() => { queued = 0; scan(); });
  }).observe(document.body, { childList: true, subtree: true });

  if (window.Lenis) {
    lenis = new window.Lenis({ lerp: 0.115, autoRaf: true, allowNestedScroll: true });
  }
  // In-page anchors (not routes) glide to their section and keep the route in the address bar.
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const a = e.target.closest('a[href^="#"]');
    const id = a && a.getAttribute('href').slice(1);
    const target = id && !id.includes('?') && document.getElementById(id);
    if (!target || target.id === 'view') return;
    e.preventDefault();
    scrollToSection(target);
    if (target.hasAttribute('tabindex')) target.focus({ preventScroll: true });
  });
}

// Where a section should land: pinned stories carry their own room for the navbar, so they
// start exactly at the top of the screen; anything else sits just under the floating navbar.
export function sectionY(target) {
  const pinned = target.matches('[data-story]') && target.dataset.mode !== 'stacked';
  const offset = pinned ? 0 : (document.querySelector('.ct-pill-header')?.offsetHeight || 96);
  return Math.max(0, Math.round(target.getBoundingClientRect().top + window.scrollY - offset));
}
export function scrollToSection(target, { instant = false } = {}) {
  cancelAnimationFrame(zeroFrame);
  const y = sectionY(target);
  if (instant) jumpTo(y); else scrollToY(y);
}

// Jump at once, with no glide (route changes, refresh and back).
export function jumpTo(y) {
  window.scrollTo(0, y);
  if (lenis) {
    if (typeof lenis.resize === 'function') lenis.resize();
    lenis.scrollTo(y, { immediate: true, force: true });
  }
}

// Route changes jump to the top at once.
let zeroFrame = 0;
export function resetScroll() {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  jumpTo(0);
  cancelAnimationFrame(zeroFrame);
  zeroFrame = requestAnimationFrame(() => { zeroFrame = 0; jumpTo(0); });
}

// Smooth scroll to a page position (Lenis when present).
export function scrollToY(y) {
  if (lenis) lenis.scrollTo(Math.round(y));
  else window.scrollTo({ top: Math.round(y), behavior: 'smooth' });
}

// ---- Scroll memory --------------------------------------------------------------
// Every history entry gets an id in history.state. Its scroll position is saved under that id,
// so Back returns to the same spot and a refresh reloads the same view. A new link click makes
// an entry with no state, which starts at the top.
const MEM_KEY = 'ct.scroll';
let memory = {};
try { memory = JSON.parse(sessionStorage.getItem(MEM_KEY) || '{}') || {}; } catch { memory = {}; }
let saveQueued = 0;
let restoring = 0;

export function entryId() {
  const st = history.state;
  if (st && st.ct) return { id: st.ct, fresh: false };
  const id = Math.random().toString(36).slice(2, 10);
  try { history.replaceState({ ...(st || {}), ct: id }, ''); } catch { /* ignore */ }
  return { id, fresh: true };
}
export const savedY = (id) => (typeof memory[id] === 'number' ? memory[id] : null);

function persist() {
  saveQueued = 0;
  const st = history.state;
  if (!st || !st.ct || restoring) return;
  memory[st.ct] = Math.round(window.scrollY);
  const keys = Object.keys(memory);
  if (keys.length > 60) delete memory[keys[0]];
  try { sessionStorage.setItem(MEM_KEY, JSON.stringify(memory)); } catch { /* ignore */ }
}
window.addEventListener('scroll', () => { if (!saveQueued) saveQueued = setTimeout(persist, 120); }, { passive: true });
window.addEventListener('pagehide', persist);

// Restore a saved position once the page is tall enough to hold it (screens load data after
// they mount). Gives up after about 1.5 seconds and goes as far as the page allows.
export function restoreY(y) {
  cancelAnimationFrame(zeroFrame);
  clearTimeout(restoring);
  const started = performance.now();
  const step = () => {
    const room = document.documentElement.scrollHeight - window.innerHeight;
    jumpTo(Math.min(y, Math.max(0, room)));
    if (room >= y || performance.now() - started > 1500) { restoring = setTimeout(() => { restoring = 0; }, 200); return; }
    restoring = setTimeout(step, 50);
  };
  restoring = setTimeout(step, 0);
}
