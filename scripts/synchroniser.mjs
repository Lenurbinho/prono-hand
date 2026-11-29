// Mise à jour complète : site FFHB -> Firebase, cotes, verrouillage, points.
// Lancé par GitHub (voir .github/workflows/synchro.yml).

import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { connecter } from './firebase/connexion.mjs';
import { POULE_URL } from './ffhb/config.mjs';
import { telechargerPoule } from './ffhb/telecharger.mjs';
import { transformer } from './ffhb/transformer.mjs';
import { synchroniser } from './jeu/synchro.mjs';

const db = getFirestore(connecter());
const journal = db.doc('meta/sync');

let donnees = null;
let erreurFfhb = null;
try {
  donnees = transformer(await telechargerPoule(POULE_URL));
} catch (erreur) {
  // Site en panne ou modifié : on continue avec les données de Firebase,
  // pour que les corrections de l'admin donnent quand même leurs points.
  erreurFfhb = erreur.message;
  console.log(`::warning::Récupération FFHB impossible : ${erreurFfhb}`);
}

try {
  let resultat;
  try {
    resultat = await synchroniser(db, donnees);
  } catch (erreur) {
    // Conflit avec une correction de l'admin au même instant : on recommence une fois.
    if (![9, 10].includes(erreur.code)) throw erreur;
    resultat = await synchroniser(db, donnees);
  }
  await journal.set(
    {
      lastRun: FieldValue.serverTimestamp(),
      ...(donnees ? { lastSuccess: FieldValue.serverTimestamp() } : {}),
      error: erreurFfhb,
      warnings: donnees?.warnings ?? [],
    },
    { merge: true },
  );
  console.log(`OK : ${resultat.ecritures} écritures, ${resultat.matchsTraites} matchs (re)comptés.`);
  for (const a of donnees?.warnings ?? []) console.log(`::warning::${a}`);
} catch (erreur) {
  console.error(`ÉCHEC de la synchro : ${erreur.stack}`);
  process.exitCode = 1;
  await journal
    .set({ lastRun: FieldValue.serverTimestamp(), error: erreur.message }, { merge: true })
    .catch(() => {});
}
