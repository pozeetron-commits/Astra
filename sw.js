const scope = self.registration.scope;
const cachePrefix = `astra-shell:${scope}:`;
const revision = 'r17-1';
const CACHE = cachePrefix + revision;
const index = new URL('index.html', scope).href;
const shell = new Map([
  ['./index.html', /^text\/html\b/i],
  ['./astra-data.js', /^(?:text|application)\/(?:java|ecma)script\b/i],
  ['./astra-learning.js', /^(?:text|application)\/(?:java|ecma)script\b/i],
  ['./astra-academy.js', /^(?:text|application)\/(?:java|ecma)script\b/i],
  ['./manifest.json', /^application\/(?:manifest\+)?json\b/i],
  ['./icon.svg', /^image\/svg\+xml\b/i],
  ['./apple-touch-icon.png', /^image\/png\b/i],
  ['./astra-room.webp', /^image\/webp\b/i],
  ['./astra-atlas.webp', /^image\/webp\b/i],
  ['./astra-riddle.webp', /^image\/webp\b/i],
  ['./astra-elixir.webp', /^image\/webp\b/i],
  ['./astra-riddle-icon.png', /^image\/png\b/i],
  ['./astra-elixir-icon.png', /^image\/png\b/i]
].map(([path, type]) => [new URL(path, scope).href, type]));

self.addEventListener('install', event => {
  // Existing windows keep their complete release until they close.
  event.waitUntil(installShell());
});

self.addEventListener('activate', event => {
  event.waitUntil(retireOldCaches().then(() => self.clients.claim()));
});

function isShellResponse(response, type) {
  return response?.status === 200 && !response.redirected &&
    type.test(response.headers.get('Content-Type') || '');
}

async function fetchShell(url, type) {
  // Fetch only direct responses. A login redirect must never become an app entry.
  const response = await fetch(url, {cache: 'reload', redirect: 'error', credentials: 'same-origin'});
  if (!isShellResponse(response, type) || response.url !== url) {
    throw new Error('Invalid ASTRA asset: ' + url);
  }
  return response;
}

function snapshot(response, body, type) {
  const headers = new Headers(response.headers);
  for (const name of ['Content-Encoding', 'Content-Length', 'Location']) headers.delete(name);
  if (type) headers.set('Content-Type', type);
  return new Response(body, {headers});
}

async function fetchAsset(url, type) {
  const response = await fetchShell(url, type);
  // Drain each response as it arrives so concurrent downloads release their connections.
  return snapshot(response, await response.arrayBuffer());
}

async function fetchIndex(type) {
  // Hosts can expose either spelling directly and redirect the other.
  for (const url of [scope, index]) {
    try {
      const response = await fetchShell(url, type);
      const html = await response.text();
      if (html.includes('<meta name="astra-shell" content="' + revision + '">')) {
        // A synthetic HTML response has no fetch URL or redirect history.
        return snapshot(response, html, 'text/html; charset=utf-8');
      }
    } catch {
      // The alternate URL is still restricted to the same installation.
    }
  }
  throw new Error('ASTRA shell is unavailable');
}

async function installShell() {
  const entries = await Promise.all([...shell].map(async ([url, type]) =>
    [url, url === index ? await fetchIndex(type) : await fetchAsset(url, type)]
  ));
  try {
    const cache = await caches.open(CACHE);
    for (const [url, response] of entries) await cache.put(url, response);
  } catch (error) {
    await caches.delete(CACHE);
    throw error;
  }
}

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

async function cachedAsset(cache, url) {
  const response = await cache.match(url);
  return isShellResponse(response, shell.get(url)) ? response : undefined;
}

async function fromShell(url, request) {
  const cache = await caches.open(CACHE);
  return (await cachedAsset(cache, url)) || fetch(request);
}

self.addEventListener('message', event => {
  if (event.data?.type !== 'astra-offline-status' || !event.ports[0]) return;
  event.waitUntil(reportReadiness(event.ports[0]));
});

async function reportReadiness(port) {
  let ready = false;
  try {
    const cache = await caches.open(CACHE);
    const entries = await Promise.all([...shell.keys()].map(url => cachedAsset(cache, url)));
    const html = await entries[0]?.text();
    ready = entries.every(Boolean) &&
      html?.includes('<meta name="astra-shell" content="' + revision + '">');
  } catch {
    ready = false;
  }
  port.postMessage({revision, ready: Boolean(ready)});
}
