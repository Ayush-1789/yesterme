// The service worker: keeps a copy of the game, so the installed app opens without a connection.
// vite.config.ts fills in the two constants when it builds.
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = `yesterme-${VERSION}`;
const PATIENCE_MS = 3000;

self.addEventListener('install', (e) => {
  // Past the browser's own cache, which may still hold the page of the version before.
  const fresh = FILES.map((f) => new Request(f, { cache: 'reload' }));
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(fresh)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('yesterme-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** The newest page if the connection is any good, otherwise the one we have. */
async function page(request) {
  // There are two pages: the game, and the one for playing with friends.
  const find = (name) => caches.match(name, { cacheName: CACHE, ignoreVary: true });
  const saved = (await find(new URL(request.url).pathname)) ?? (await find('./'));
  const live = fetch(request.url, { cache: 'no-cache' });
  if (!saved) return live;
  live.catch(() => {}); // if it is still on its way when we give up on it
  const late = new Promise((done) => setTimeout(done, PATIENCE_MS, null));
  const answer = await Promise.race([live, late]).catch(() => null);
  return answer?.ok ? answer : saved;
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  if (request.mode === 'navigate') e.respondWith(page(request));
  // Everything else has its version in its name, or hardly ever changes.
  else e.respondWith(caches.match(request, { cacheName: CACHE, ignoreVary: true }).then((saved) => saved ?? fetch(request)));
});
