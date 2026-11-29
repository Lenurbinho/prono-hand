// Permet d'ouvrir l'appli sans réseau. Avec du réseau, on prend toujours la dernière version.
const CACHE = 'prono-3';
const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/';
const FICHIERS = [
  './', 'css/style.css', 'manifest.webmanifest', 'icones/logo.svg', 'icones/icone-192.png',
  'js/admin.js', 'js/app.js', 'js/championnat.js', 'js/classement.js', 'js/comptes.js', 'js/firebase-config.js',
  'js/firebase.js', 'js/historique.js', 'js/installation.js', 'js/navigation.js', 'js/notifications.js', 'js/outils.js', 'js/pronos.js', 'js/regles.js',
  'scripts/jeu/cotes.mjs', 'scripts/jeu/points.mjs',
  `${SDK}firebase-app.js`, `${SDK}firebase-auth.js`, `${SDK}firebase-firestore.js`,
];
const FIGES = ['https://www.gstatic.com/firebasejs/', 'https://fonts.gstatic.com/', 'https://fonts.googleapis.com/'];
const ATTENTE = 5000;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(FICHIERS.map(async (f) => {
        const r = await fetch(f, { cache: 'no-cache' });
        if (!r.ok) throw new Error(f);
        await c.put(f, r);
      })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // D'autres sites du compte partagent la même adresse : ne toucher qu'à nos caches.
      .then((noms) => Promise.all(noms.filter((n) => n.startsWith('prono-') && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

async function ranger(requete, reponse) {
  if (reponse.ok) await (await caches.open(CACHE)).put(requete, reponse);
}
const enReserve = async (requete) => (await caches.open(CACHE)).match(requete, { ignoreSearch: true });

/** Réseau d'abord ; la réserve sert si le réseau manque ou traîne trop. */
async function reseauDabord(url, e) {
  const propre = url.origin + url.pathname;
  const reseau = fetch(propre, { cache: 'no-cache', credentials: 'same-origin' }).then((r) => {
    e.waitUntil(ranger(propre, r.clone()));
    return r;
  });
  reseau.catch(() => {});
  const reserve = await enReserve(propre);
  if (!reserve) return reseau;
  const tropLong = new Promise((ok) => setTimeout(ok, ATTENTE, reserve));
  return Promise.race([reseau.then((r) => (r.status >= 500 ? reserve : r)).catch(() => reserve), tropLong]);
}

async function reserveDabord(e) {
  // Adresse complète ici : les polices se distinguent par leurs paramètres.
  const reserve = await (await caches.open(CACHE)).match(e.request.url);
  if (reserve) return reserve;
  const r = await fetch(e.request);
  e.waitUntil(ranger(e.request.url, r.clone()));
  return r;
}

self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data?.json() ?? {}; } catch { /* message illisible : texte par défaut */ }
  e.waitUntil(self.registration.showNotification(m.title ?? 'Prono Émeraude', {
    body: m.body ?? '', tag: m.tag ?? 'prono', icon: 'icones/icone-192.png', badge: 'icones/badge-96.png', lang: 'fr',
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((fenetres) => {
    const ouverte = fenetres.find((f) => f.url.startsWith(self.registration.scope));
    return ouverte ? ouverte.focus() : self.clients.openWindow(self.registration.scope);
  }));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (FIGES.some((f) => url.href.startsWith(f))) e.respondWith(reserveDabord(e));
  else if (url.href.startsWith(self.registration.scope)) e.respondWith(reseauDabord(url, e));
  // Le reste (Firebase) passe directement.
});
