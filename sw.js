// Service worker: permite que la app abra sin conexión y controla las actualizaciones.
//
// ⚠️ Cada vez que publiques cambios, sube este número (y APP_VERSION en app.js).
// Así el iPhone detecta la versión nueva y la app muestra el aviso "Actualizar".
const VERSION = 'v10';
const SHELL_CACHE = `shell-${VERSION}`;
const RUNTIME_CACHE = 'runtime';

const SHELL = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'manifest.json',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

// Descarga la versión nueva completa, pero NO la activa todavía:
// espera a que pulses "Actualizar" en la app.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

// Al activarse, borra los archivos de versiones anteriores (los datos NO se tocan)
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((k) => k.startsWith('shell-') && k !== SHELL_CACHE)
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Búsquedas de libros: siempre por internet
  if (url.hostname === 'openlibrary.org' || url.hostname === 'www.googleapis.com' || url.hostname === 'api.jikan.moe' || url.hostname === 'graphql.anilist.co') return;

  // Archivos de la app: siempre los de ESTA versión (todos coherentes entre sí)
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(req, { ignoreSearch: true });
        if (cached) return cached;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  // Portadas, letras y librería del escáner: caché primero
  event.respondWith(
    caches.open(RUNTIME_CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
        return res;
      } catch (e) {
        return Response.error();
      }
    }),
  );
});
