// Activer ou couper les rappels sur cet appareil.
import { db, deleteDoc, doc, getDoc, serverTimestamp, setDoc } from './firebase.js';
import { installee, iPhone } from './installation.js';
import { annoncer, el } from './outils.js';

const possible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const enOctets = (texte) =>
  Uint8Array.from(atob(texte.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Fiche de cet appareil : toujours la même pour un même abonnement. */
async function fiche(uid, adresse) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(adresse));
  return doc(db, 'devices', `${uid}_${new Uint8Array(h)[0].toString(16).padStart(2, '0')}`);
}

const abonnement = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();

async function abonner(uid, clePublique) {
  const { pushManager } = await navigator.serviceWorker.ready;
  // Un vieil abonnement avec une autre clé bloquerait le nouveau.
  await (await pushManager.getSubscription())?.unsubscribe();
  const s = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: enOctets(clePublique) });
  const { endpoint, keys } = s.toJSON();
  try {
    await setDoc(await fiche(uid, endpoint), {
      uid, endpoint, p256dh: keys.p256dh, auth: keys.auth, welcomed: false, createdAt: serverTimestamp(),
    });
  } catch (e) {
    await s.unsubscribe();
    throw e;
  }
}

/** Coupe les rappels ici. Utilisé aussi à la déconnexion. */
export async function couperRappels(uid) {
  if (!possible() || !(await navigator.serviceWorker.getRegistration())) return;
  const s = await abonnement();
  if (!s) return;
  await deleteDoc(await fiche(uid, s.endpoint)).catch(() => {});
  await s.unsubscribe();
}

/** Bloc « Rappels » du profil. */
export function blocRappels(uid) {
  const corps = el('div', {}, el('p', {}, 'Chargement…'));
  const bloc = el('section.installer', {}, el('h2', {}, 'Rappels'), corps);
  let clePublique = null;

  async function dessiner() {
    const texte = (t) => corps.replaceChildren(el('p', {}, t));
    if (!possible()) {
      return texte(iPhone() && !installee()
        ? 'Sur iPhone, mets d’abord l’appli sur l’écran d’accueil, puis ouvre-la depuis son icône.'
        : 'Ce navigateur ne sait pas recevoir de notifications.');
    }
    if (Notification.permission === 'denied') {
      return texte('Tu as bloqué les notifications. Réautorise-les dans les réglages de ton téléphone pour Prono Émeraude.');
    }
    // Lue à l'avance : sur iPhone, l'autorisation doit suivre le clic sans attendre.
    clePublique ??= (await getDoc(doc(db, 'config', 'push'))).data()?.publicKey ?? null;
    if (!clePublique) return texte('Les rappels arrivent bientôt.');
    const s = await abonnement();
    const actif = s && Notification.permission === 'granted' && (await getDoc(await fiche(uid, s.endpoint))).exists();
    const geste = async (e, action, reussite) => {
      e.currentTarget.disabled = true;
      try {
        await action();
        annoncer(reussite);
      } catch (err) {
        annoncer(err.message === 'refus' ? 'Notifications refusées.' : 'Ça n’a pas marché. Vérifie ta connexion.', 'ko');
      }
      return dessiner().catch(() => texte('Impossible de lire l’état des rappels.'));
    };
    return corps.replaceChildren(actif
      ? el('div.gestes', {}, el('p.etat.ok', {}, 'Activés sur cet appareil'),
        el('button.petit', { type: 'button', onclick: (e) => geste(e, () => couperRappels(uid), 'Rappels coupés.') }, 'Couper'))
      : el('div', {},
        el('p', {}, 'Une notification la veille, puis 2 h avant le verrouillage, seulement s’il te manque des pronos.'),
        el('button.principal', {
          type: 'button',
          onclick: (e) => {
            const demande = Notification.requestPermission();
            return geste(e, async () => {
              if (await demande !== 'granted') throw new Error('refus');
              await abonner(uid, clePublique);
            }, 'Rappels activés. Un message de confirmation va arriver.');
          },
        }, 'Activer les rappels')));
  }

  dessiner().catch(() => corps.replaceChildren(el('p', {}, 'Impossible de lire l’état des rappels.')));
  return bloc;
}
