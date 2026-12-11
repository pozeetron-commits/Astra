const scope = self.registration.scope;
const cachePrefix = `astra-shell:${scope}:`;
const CACHE = cachePrefix + 'r14-1';
const index = new URL('index.html', scope).href;
const shell = new Set([
  './index.html', './astra-data.js', './manifest.json', './icon.svg',
  './apple-touch-icon.png', './astra-room.webp', './astra-atlas.webp'
].map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  // Existing windows keep their complete release until they close.
  event.waitUntil(caches.open(CACHE).then(cache =>
    cache.addAll([...shell].map(url => new Request(url, {cache: 'reload'})))
  ));
});

self.addEventListener('activate', event => {
  event.waitUntil(retireOldCaches().then(() => self.clients.claim()));
});

async function retireOldCaches() {
  const keys = await caches.keys();
  for (const key of keys) {
    if (key === CACHE) continue;
    if (key.startsWith(cachePrefix)) {
      await caches.delete(key);
    } else if (/^astra-r1[23]-\d+$/.test(key)) {
      // A shared legacy cache can contain more than one ASTRA installation.
      const legacy = await caches.open(key);
      const urls = await legacy.keys();
      if (urls.some(entry => entry.url === index) && urls.every(entry => shell.has(entry.url) || entry.url === scope)) {
        await caches.delete(key);
      }
    }
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;

  const url = new URL(request.url);
  url.search = '';
  if (request.mode === 'navigate' && (url.href === scope || url.href === index)) {
    event.respondWith(fromShell(index, request));
  } else if (shell.has(request.url)) {
    event.respondWith(fromShell(request.url, request));
  }
});

async function fromShell(url, request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(url)) || fetch(request);
}
