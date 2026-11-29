// Tâches demandées par l'admin : mots de passe oubliés, « relancer le calcul », alertes.
// Lancé par GitHub toutes les 10 minutes environ (voir .github/workflows/admin.yml).
import { appendFileSync } from 'node:fs';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { connecter } from './firebase/connexion.mjs';
import { alerter, ticketsGitHub } from './jeu/alertes.mjs';
import { assurerCles, facteur } from './jeu/push.mjs';
import { rappeler, souhaiterBienvenue } from './jeu/rappels.mjs';
import { calculDemande, traiterDemandes } from './jeu/motsdepasse.mjs';

const app = connecter();
const db = getFirestore(app);
const { faites, ratees } = await traiterDemandes(db, getAuth(app));
const calcul = await calculDemande(db);
console.log(`Mots de passe : ${faites} faits, ${ratees} ratés. Calcul demandé : ${calcul ? 'oui' : 'non'}.`);

// Notifications : un souci ici ne doit pas bloquer le reste.
let poster = async () => 0;
try {
  const { envoyer, envoyerA } = facteur(db, await assurerCles(db));
  poster = envoyer;
  const bienvenues = await souhaiterBienvenue(db, envoyerA);
  console.log(`Notifications : ${bienvenues} confirmations, ${await rappeler(db, envoyer)} rappels.`);
} catch (erreur) {
  console.log(`::warning::Notifications en panne : ${erreur.message}`);
}

const prevenirAdmins = async (texte) => {
  const { docs } = await db.collection('admins').get();
  for (const d of docs) await poster(d.id, { title: 'Espace admin', body: texte, tag: 'admin' }, 24 * 3600);
};
try {
  const resultat = await alerter(db, ticketsGitHub(process.env.GITHUB_REPOSITORY, process.env.GITHUB_TOKEN), prevenirAdmins);
  console.log(`Alerte : ${resultat}.`);
} catch (erreur) {
  // Une alerte ratée ne doit pas bloquer le reste ; elle sera retentée.
  console.log(`::warning::Alerte non envoyée : ${erreur.message}`);
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `calcul=${calcul}\n`);
