// Mots de passe provisoires, pour les demandes validées par l'admin.
// Les journaux GitHub sont publics : ne jamais y écrire un mot de passe ni un identifiant.
import { randomInt } from 'node:crypto';

const LETTRES = 'abcdefghjkmnpqrstuvwxyz23456789'; // sans caractères qui se confondent

export function motDePasseProvisoire() {
  const bloc = () => Array.from({ length: 4 }, () => LETTRES[randomInt(LETTRES.length)]).join('');
  return `${bloc()}-${bloc()}-${bloc()}`;
}

/** Traite toutes les demandes validées. Renvoie { faites, ratees }. */
export async function traiterDemandes(db, auth) {
  const { docs } = await db.collection('resetRequests').where('status', '==', 'approved').get();
  let faites = 0;
  let ratees = 0;
  for (const d of docs) {
    const uid = (await db.doc(`usernames/${d.id}`).get()).data()?.uid;
    try {
      if (!uid) throw new Error('compte introuvable');
      const provisoire = motDePasseProvisoire();
      // L'obligation de changer est posée avant le nouveau mot de passe : jamais l'un sans l'autre.
      await db.doc(`users/${uid}`).update({ mustChangePassword: true });
      await auth.updateUser(uid, { password: provisoire });
      await d.ref.update({ status: 'ready', tempPassword: provisoire });
      faites++;
    } catch {
      await d.ref.update({ status: 'error', message: 'Ce compte n’a pas pu être réinitialisé. Réessaie plus tard.' });
      ratees++;
    }
  }
  return { faites, ratees };
}

/** Vrai si l'admin a demandé un calcul depuis le dernier passage. */
export async function calculDemande(db) {
  const [commande, sync] = await Promise.all([db.doc('commands/recalc').get(), db.doc('meta/sync').get()]);
  const demande = commande.data()?.requestedAt?.toMillis() ?? 0;
  return demande > (sync.data()?.lastRun?.toMillis() ?? 0);
}
