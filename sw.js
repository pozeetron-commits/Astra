const CACHE = 'astra-r13-6';
const scope = self.registration.scope;
const index = new URL('index.html', scope).href;
const shell = new Set([
  './', './index.html', './astra-data.js', './manifest.json',
  './icon.svg', './astra-room.webp', './astra-atlas.webp'
].map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache =>
    cache.addAll([...shell].map(url => new Request(url, {cache: 'reload'})))
  ).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => /^astra-r1[23]-\d+$/.test(key) && key !== CACHE)
    .map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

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
