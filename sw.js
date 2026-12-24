const CACHE_PREFIX = 'adpel-pwa-';
const PRECACHE_NAME = CACHE_PREFIX + 'precache-amenfy-2';
const RUNTIME_NAME = CACHE_PREFIX + 'runtime-amenfy-2';
const OFFLINE_URL = './offline.html';
const MAX_RUNTIME_ENTRIES = 80;

// Amenfy: cache versionado para renovar identidade e recursos públicos sem misturar marcas.
const PRECACHE_ASSETS = [
  OFFLINE_URL,
  './pulpito-offline.html',
  './pulpito.css',
  './js/pulpito.js',
  './js/bible-references.js',
  './js/pulpito-vault.js',
  './js/pulpito-offline.js',
  './manifest.json',
  './pwa-transition.css',
  './js/pwa-transition.js',
  './images/amenfy-mark.png',
  './images/favicon-32.png',
  './images/apple-touch-icon.png',
  './images/icon-192.png',
  './images/icon-512.png',
  './images/icon-maskable-512.png',
  './images/amenfy-favicon-32.png',
  './images/amenfy-apple-touch-icon.png',
  './images/amenfy-icon-192.png',
  './images/amenfy-icon-512.png',
  './images/amenfy-icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PRECACHE_NAME).then(cache => cache.addAll(
      PRECACHE_ASSETS.map(asset => new Request(new URL(asset, self.location.href), { cache: 'reload' }))
    ))
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const retainedCaches = new Set([PRECACHE_NAME, RUNTIME_NAME]);
    const cacheNames = await caches.keys();

    await Promise.all(
      cacheNames
        .filter((name) => name.startsWith(CACHE_PREFIX) && !retainedCaches.has(name))
        .map((name) => caches.delete(name))
    );

    const precache = await caches.open(PRECACHE_NAME);
    const expectedUrls = new Set(
      PRECACHE_ASSETS.map((asset) => new URL(asset, self.location.href).href)
    );
    const precachedRequests = await precache.keys();
    await Promise.all(
      precachedRequests
        .filter((request) => !expectedUrls.has(request.url))
        .map((request) => precache.delete(request))
    );

    await self.clients.claim();
  })());
});

function isSensitiveOrDynamicRequest(url) {
  if (url.origin !== self.location.origin) return true;

  return [
    '/auth/v1/',
    '/rest/v1/',
    '/storage/v1/',
    '/functions/v1/',
    '/realtime/v1/',
    '/api/',
    '/portal-feed.json',
    '/infrastructure-admin',
    '/js/infrastructure-admin.js',
    '/.netlify/functions/'
  ].some((segment) => url.pathname.includes(segment));
}

async function putInRuntimeCache(request, response) {
  if (!response || !response.ok || response.type === 'opaque') return;

  try {
    const cache = await caches.open(RUNTIME_NAME);
    await cache.put(request, response.clone());

    const keys = await cache.keys();
    for (const key of keys.slice(0, Math.max(0, keys.length - MAX_RUNTIME_ENTRIES))) {
      await cache.delete(key);
    }
  } catch (error) {
    // A full or unavailable cache must not discard a successful network response.
    console.warn('[SW] Cache de recursos indisponível:', error);
  }
}

async function networkFirst(request, options = {}) {
  try {
    const response = await fetch(request, { cache: options.cacheMode || 'no-cache' });
    await putInRuntimeCache(request, response);
    return response;
  } catch (error) {
    // Prefer the offline reader's precached bundle over a potentially stale runtime copy.
    const publicAsset = await caches.match(request, { cacheName: PRECACHE_NAME });
    if (publicAsset) return publicAsset;
    const cached = await caches.match(request, { cacheName: RUNTIME_NAME });
    if (cached) return cached;
    throw error;
  }
}

async function staleWhileRevalidate(request) {
  const cached = await caches.match(request).catch(() => undefined);
  const networkResponse = fetch(request, { cache: 'no-cache' })
    .then(async (response) => {
      await putInRuntimeCache(request, response);
      return response;
    })
    .catch(() => null);

  if (cached) {
    networkResponse.catch(() => null);
    return cached;
  }

  const response = await networkResponse;
  if (response) return response;
  throw new Error('Recurso indisponível offline.');
}

async function handleNavigation(request) {
  try {
    return await fetch(request, { cache: 'no-store' });
  } catch (error) {
    if (new URL(request.url).pathname === new URL('./pulpito-offline.html', self.location.href).pathname) {
      const localReader = await caches.match('./pulpito-offline.html', { cacheName: PRECACHE_NAME });
      if (localReader) return localReader;
    }
    const fallback = await caches.match(OFFLINE_URL, { cacheName: PRECACHE_NAME });
    if (fallback) return fallback;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (isSensitiveOrDynamicRequest(url)) return;

  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (
    request.destination === 'script' ||
    request.destination === 'style' ||
    request.destination === 'worker' ||
    request.destination === 'manifest'
  ) {
    event.respondWith(networkFirst(request));
    return;
  }

  // Não servir primeiro um ícone antigo do runtime cache. URLs versionadas evitam até o cache do navegador.
  if (request.destination === 'image' && /\/images\/(?:amenfy-(?:mark|favicon-32|apple-touch-icon|icon-(?:192|512|maskable-512))|favicon-32|apple-touch-icon|icon-(?:192|512|maskable-512))\.png$/.test(url.pathname)) {
    event.respondWith(networkFirst(request, { cacheMode: 'reload' }));
    return;
  }

  if (request.destination === 'image' || request.destination === 'font') {
    event.respondWith(staleWhileRevalidate(request));
  }
});

// ==========================
// PUSH NOTIFICATIONS
// ==========================
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (error) {
    data = { body: event.data ? event.data.text() : '' };
  }

  try {
    const title = data.title || 'Amenfy';
    const requestedUrl = new URL(data.url || '/', self.location.origin);
    const targetUrl = requestedUrl.origin === self.location.origin
      ? requestedUrl.href
      : self.location.origin + '/';
    const options = {
      body: data.body || 'Você recebeu uma nova mensagem.',
      icon: data.icon || './images/amenfy-icon-192.png',
      badge: data.badge || './images/amenfy-icon-192.png',
      tag: data.notification_id ? 'app-notification-' + data.notification_id : undefined,
      vibrate: [100, 50, 100],
      requireInteraction: true,
      data: {
        url: targetUrl,
        notification_id: data.notification_id || null,
        type: data.type || 'system',
        entity_type: data.entity_type || null,
        entity_id: data.entity_id || null
      }
    };
    if (data.type === 'automation_test') {
      // Retain only the most recent test's local execution evidence, never message text or credentials.
      const receivedAt = new Date().toISOString();
      event.waitUntil((async () => {
        let shown = false;
        let failure = null;
        try {
          await self.registration.showNotification(title, options);
          shown = true;
        } catch (error) {
          failure = error && error.name ? String(error.name).slice(0, 64) : 'Error';
        }
        try {
          const cache = await caches.open('adpel-push-diagnostics-v1');
          const key = new URL('__adpel_push_test_trace__', self.registration.scope).href;
          await cache.put(key, new Response(JSON.stringify({
            id: data.notification_id || null, receivedAt, shown, failure,
            completedAt: new Date().toISOString()
          }), { headers: { 'Content-Type': 'application/json' } }));
        } catch (error) {
          console.warn('[SW] Diagnóstico de push indisponível.');
        }
      })());
    } else {
      event.waitUntil(self.registration.showNotification(title, options));
    }
  } catch (error) {
    console.error('[SW] Erro no push:', error);
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const requestedUrl = new URL(event.notification.data?.url || '/', self.location.origin);
  const urlToOpen = requestedUrl.origin === self.location.origin
    ? requestedUrl.href
    : self.location.origin + '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      for (const client of clientList) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          if ('navigate' in client) await client.navigate(urlToOpen);
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(urlToOpen);
    })
  );
});
