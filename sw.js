// Service worker minimal : rend l'appli installable et permet de l'ouvrir
// même avec un réseau faible. Toujours la version en ligne en priorité.
// Pense à changer le numéro de version quand tu modifies les fichiers.
const CACHE = "jeux-bar-v3";
const FILES = [
  "./",
  "./index.html",
  "./css/style.css",
  "./js/app.js",
  "./js/games.js",
  "./js/firebase-config.js",
  "./js/table.js",
  "./js/cards.js",
  "./js/games/bataille.js",
  "./js/games/belote.js",
  "./manifest.webmanifest",
  "./icons/icon.svg",
  "./icons/icon-192.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  // On ne touche qu'aux fichiers du site lui-même (pas à Firebase).
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy));
        return response;
      })
      .catch(() => caches.match(request))
  );
});
