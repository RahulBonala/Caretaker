// Keeps the Lens screen usable with no network. Every request tries the network first, so an
// online page is never stale; the saved copy is used only when the network does not answer.
// Only pages, scripts, styles, fonts, images and the two read-only calls the Lens needs are kept.
const CACHE = 'care-taker-lens-v1';
const KEEP_API = [/^\/api\/config$/, /^\/api\/lens\/pack\//, /^\/api\/patients$/];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Sound and video are fetched in pieces: those are left to the network untouched.
  if (req.method !== 'GET' || url.origin !== self.location.origin || req.headers.has('range')) return;
  const isApi = url.pathname.startsWith('/api/');
  if (isApi && !KEEP_API.some((re) => re.test(url.pathname))) return;
  event.respondWith(
    fetch(req).then((res) => {
      if (res.status === 200) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}); }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('/lens') : Response.error()))),
  );
});
