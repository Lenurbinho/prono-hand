// Notifications : qui prévenir, et quand. L'envoi lui-même est dans push.mjs.
// Les journaux GitHub sont publics : ne jamais y écrire un nom.
import { Timestamp } from 'firebase-admin/firestore';

const HEURE = 3_600_000;
const ETAPES = [
  // De la plus proche du verrouillage à la plus lointaine.
  { nom: '2h', avant: 2 * HEURE },
  { nom: '24h', avant: 24 * HEURE },
];
const TROP_TARD = 5 * 60_000;

const QUAND = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris', weekday: 'long', hour: '2-digit', minute: '2-digit',
});

/** Rappel à envoyer pour un verrouillage dans `reste` ms, ou null. */
export function etapeDue(reste) {
  if (reste < TROP_TARD) return null;
  return ETAPES.find((e) => reste <= e.avant)?.nom ?? null;
}

export function messageRappel(manque, lockAt) {
  const [jour, heure] = QUAND.format(lockAt).replace(':', ' h ').split(/ (?=\d{2} h)/);
  return {
    title: manque > 1 ? `Il te manque ${manque} pronos` : 'Il te manque 1 prono',
    body: `Verrouillage ${jour} à ${heure.replace(/ 00$/, '')}.`,
    tag: 'rappel',
  };
}

/**
 * Prévient les joueurs validés à qui il manque des pronos.
 * @param envoyer (uid, message, dureeDeVie en secondes) => Promise
 */
export async function rappeler(db, envoyer, maintenant = new Date()) {
  const limite = new Date(maintenant.getTime() + ETAPES.at(-1).avant);
  const { docs } = await db.collection('matches')
    .where('lockAt', '>', Timestamp.fromDate(maintenant))
    .where('lockAt', '<=', Timestamp.fromDate(limite)).get();
  const ouverts = docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((m) => !m.excluded && ['scheduled', 'postponed'].includes(m.status));
  if (!ouverts.length) return 0;

  const memoire = db.doc('meta/rappels');
  const envoyes = (await memoire.get()).data()?.envoyes ?? {};
  let total = 0;
  for (const [quand, matchs] of Map.groupBy(ouverts, (m) => m.lockAt.toMillis())) {
    const reste = quand - maintenant.getTime();
    const etape = etapeDue(reste);
    const cle = `${quand}-${etape}`;
    if (!etape || envoyes[cle]) continue;

    const [joueurs, ...pronos] = await Promise.all([
      db.collection('users').where('status', '==', 'approved').get(),
      ...matchs.map((m) => db.collection(`matches/${m.id}/predictions`).get()),
    ]);
    for (const j of joueurs.docs) {
      const manque = pronos.filter((p) => !p.docs.some((d) => d.id === j.id)).length;
      if (manque) total += await envoyer(j.id, messageRappel(manque, quand), Math.floor(reste / 1000));
    }
    // Les clés passées ne servent plus : on ne garde que celles à venir.
    for (const k of Object.keys(envoyes)) if (Number(k.split('-')[0]) < maintenant.getTime()) delete envoyes[k];
    envoyes[cle] = true;
    await memoire.set({ envoyes });
  }
  return total;
}

/** Message de confirmation aux appareils qui viennent d'activer les rappels. */
export async function souhaiterBienvenue(db, envoyerA) {
  const { docs } = await db.collection('devices').where('welcomed', '==', false).get();
  let total = 0;
  for (const d of docs) {
    const reussi = await envoyerA(d, {
      title: 'Rappels activés', body: 'Tu seras prévenu s’il te manque des pronos.', tag: 'bienvenue',
    }, 24 * 3600);
    if (reussi) {
      await d.ref.update({ welcomed: true });
      total++;
    }
  }
  return total;
}
