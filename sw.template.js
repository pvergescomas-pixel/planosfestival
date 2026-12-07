// Service worker de Plànol Festival: fa que l'app s'obri sense connexió (al parc, sense Wi-Fi).
// El build (vite.config.ts) hi posa la versió i la llista d'arxius: cada versió té la seva pròpia memòria cau.
//
// Seguretat: només toca peticions GET del mateix origen. Mai desa ni intercepta res d'altres servidors
// (mapes de l'ICGC, cerca de Nominatim). No fa servir importScripts, ni eval, ni missatges.
const CACHE = 'planol-__BUILD__';
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('planol-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return; // ICGC, Nominatim…: mai
  const nav = req.mode === 'navigate';
  event.respondWith(
    // ignoreVary: els scripts de mòdul envien «Origin» i si el servidor respon «Vary: Origin» la còpia desada no els coneixeria
    caches.open(CACHE).then((cache) => cache.match(nav ? './index.html' : req, { ignoreVary: true }).then((hit) => hit || fetch(req))),
  );
});
