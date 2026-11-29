// Tâches demandées par l'admin : mots de passe oubliés, « relancer le calcul ».
// Lancé par GitHub toutes les 10 minutes environ (voir .github/workflows/admin.yml).
import { appendFileSync } from 'node:fs';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { connecter } from './firebase/connexion.mjs';
import { calculDemande, traiterDemandes } from './jeu/motsdepasse.mjs';

const app = connecter();
const db = getFirestore(app);
const { faites, ratees } = await traiterDemandes(db, getAuth(app));
const calcul = await calculDemande(db);
console.log(`Mots de passe : ${faites} faits, ${ratees} ratés. Calcul demandé : ${calcul ? 'oui' : 'non'}.`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `calcul=${calcul}\n`);
