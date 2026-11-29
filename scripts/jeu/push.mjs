// Envoi des notifications (standard Web Push, gratuit, sans service payant).
import * as webpush from 'web-push';

const SITE = 'https://lenurbinho.github.io/prono-hand/';

// Seuls les vrais services de notification : l'adresse vient du téléphone du joueur.
const SERVICES = /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\//;
export const adresseValide = (adresse) => typeof adresse === 'string' && SERVICES.test(adresse);

/**
 * Clés qui signent les notifications. Créées une seule fois.
 * La clé privée est dans `secrets/`, qu'aucun compte de l'appli ne peut lire.
 */
export async function assurerCles(db) {
  const secret = db.doc('secrets/push');
  let cles = (await secret.get()).data();
  if (!cles?.privateKey) {
    cles = webpush.generateVAPIDKeys();
    await secret.create(cles);
  }
  const publique = db.doc('config/push');
  if ((await publique.get()).data()?.publicKey !== cles.publicKey) await publique.set({ publicKey: cles.publicKey });
  return cles;
}

/** Prépare l'envoi. `transport` est remplacé dans les tests. */
export function facteur(db, cles, transport = webpush.sendNotification) {
  /** Envoie à un appareil. Renvoie true si c'est parti. */
  async function envoyerA(appareil, message, dureeDeVie) {
    const { endpoint, p256dh, auth } = appareil.data();
    if (!adresseValide(endpoint)) {
      await appareil.ref.delete();
      return false;
    }
    try {
      await transport({ endpoint, keys: { p256dh, auth } }, JSON.stringify(message), {
        TTL: dureeDeVie, urgency: 'high', timeout: 10_000,
        vapidDetails: { subject: SITE, publicKey: cles.publicKey, privateKey: cles.privateKey },
      });
      return true;
    } catch (erreur) {
      // 404 / 410 : le joueur a coupé les notifications ou désinstallé l'appli.
      if ([404, 410].includes(erreur.statusCode)) await appareil.ref.delete();
      return false;
    }
  }

  /** Envoie à tous les appareils d'un joueur (10 au plus). Renvoie le nombre d'envois. */
  async function envoyer(uid, message, dureeDeVie) {
    const { docs } = await db.collection('devices').where('uid', '==', uid).limit(10).get();
    const resultats = await Promise.all(docs.map((d) => envoyerA(d, message, dureeDeVie)));
    return resultats.filter(Boolean).length;
  }
  return { envoyer, envoyerA };
}
