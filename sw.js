/* Lucarne – service worker
   Garde l'application disponible hors connexion et gère les mises à jour.
   À chaque nouvelle version : changer VERSION (ici ET dans app.js). */
const VERSION = "5.1.0";
const CACHE_APP = "lucarne-app-" + VERSION;
const CACHE_IMAGES = "lucarne-images";
const FICHIERS = [
  "./", "index.html", "app.css", "app.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/icone.svg", "icons/logo.svg",
  "fonts/Manrope.ttf", "fonts/Manrope-E.ttf",
];

self.addEventListener("install", e => {
  // Pas de skipWaiting automatique : l'application propose « Recharger » à l'utilisateur.
  // cache: "reload" contourne le cache HTTP du navigateur (GitHub Pages le garde 10 min) :
  // sans cela, une nouvelle version pourrait s'installer avec d'anciens fichiers.
  e.waitUntil(caches.open(CACHE_APP).then(c => c.addAll(FICHIERS.map(f => new Request(f, {cache: "reload"})))));
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const nom of await caches.keys())
      if (nom.startsWith("lucarne-app-") && nom !== CACHE_APP) await caches.delete(nom);
    await self.clients.claim();
  })());
});

self.addEventListener("message", e => {
  if (e.data === "activer") self.skipWaiting();
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Affiches et photos TMDB : cache d'abord, réseau ensuite (consultables hors connexion).
  if (url.hostname === "image.tmdb.org") {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_IMAGES);
      const deja = await cache.match(req);
      if (deja) return deja;
      try {
        // Délai maximal : une image bloquée retarderait aussi l'activation d'une nouvelle version.
        const ctrl = new AbortController(), minuterie = setTimeout(() => ctrl.abort(), 8000);
        const rep = await fetch(req, {signal: ctrl.signal}).finally(() => clearTimeout(minuterie));
        if (rep.ok || rep.type === "opaque") cache.put(req, rep.clone());
        return rep;
      } catch (err) {
        return new Response("", { status: 504 });
      }
    })());
    return;
  }

  // Fichiers de l'application : cache d'abord.
  if (url.origin === self.location.origin) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_APP);
      const deja = await cache.match(req, { ignoreSearch: true });
      if (deja) return deja;
      try { return await fetch(req); }
      catch (err) { return (await cache.match("index.html")) || new Response("Hors connexion", { status: 503 }); }
    })());
  }
  // Tout le reste (API TMDB) passe directement par le réseau.
});
