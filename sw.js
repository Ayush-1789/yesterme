// The service worker: keeps a copy of the game, so the installed app opens without a connection.
// vite.config.ts fills in the two constants when it builds.
const VERSION = '6c43f6ef4b2f';
const FILES = ["./","assets/index-nCI-Kxtj.js","assets/CanvasRenderer-U0a4g9HK.js","assets/Filter-FhNlRITM.js","assets/RenderTargetSystem-4QYt2jO4.js","assets/WebGLRenderer-BUh67n4Q.js","assets/WebGPURenderer-BKs8_XD9.js","assets/browserAll-DHvvw7Z2.js","assets/getTexelRangeBoxes-BB5ZfTE_.js","assets/init-CRDh9-Zp.js","assets/online-RF14JDqa.js","assets/webworkerAll-BJRMHs4d.js","assets/index-hmt5e5be.css","assets/online-CvbjL7pB.css","icon-180.png","icon-192.png","icon-512.png","manifest.webmanifest"];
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
  const saved = await caches.match('./', { cacheName: CACHE, ignoreVary: true });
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
