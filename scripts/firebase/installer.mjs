// Vérifie que Firebase est bien configuré, puis publie les règles de sécurité.
// Lancé par GitHub (voir .github/workflows/firebase.yml).
import { readFile } from 'node:fs/promises';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getSecurityRules } from 'firebase-admin/security-rules';
import { connecter } from './connexion.mjs';

async function etape(nom, aide, action) {
  try {
    const detail = await action();
    console.log(`OK     ${nom}${detail ? ` (${detail})` : ''}`);
    return true;
  } catch (erreur) {
    console.error(`ÉCHEC  ${nom}\n       À vérifier : ${aide}\n       Détail : ${erreur.message}`);
    process.exitCode = 1;
    return false;
  }
}

/** Vrai si la connexion par mot de passe est activée dans la console. */
async function verifierMotDePasse(app) {
  const { access_token: jeton } = await app.options.credential.getAccessToken();
  const url = `https://identitytoolkit.googleapis.com/admin/v2/projects/${app.options.projectId}/config`;
  const reponse = await fetch(url, { headers: { authorization: `Bearer ${jeton}` } });
  if (!reponse.ok) throw new Error(`réponse ${reponse.status}`);
  const { signIn } = await reponse.json();
  if (!signIn?.email?.enabled) throw new Error('le fournisseur Adresse e-mail/Mot de passe est désactivé.');
  if (signIn.email.passwordRequired === false) {
    throw new Error('la connexion par lien e-mail (sans mot de passe) est activée : il faut la désactiver.');
  }
}

let app;
const connecte = await etape('Clé du compte de service', 'le secret GitHub FIREBASE_SERVICE_ACCOUNT (guide, partie 5).', () => {
  app = connecter();
  return `projet ${app.options.projectId}`;
});

if (connecte) {
  await etape('Authentification', 'Authentication est démarré dans la console (guide, partie 2).', async () => {
    await getAuth(app).listUsers(1);
  });
  await etape('Connexion par mot de passe', 'Adresse e-mail/Mot de passe est activé (guide, partie 2).', () => verifierMotDePasse(app));
  const base = await etape('Base Firestore', 'la base (default) est créée en édition Standard (guide, partie 3).', async () => {
    const essai = getFirestore(app).doc('meta/installation');
    await essai.set({ testedAt: new Date() });
    await essai.delete();
  });
  if (base) {
    await etape('Règles de sécurité publiées', 'la clé vient bien de ce projet Firebase.', async () => {
      const source = await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8');
      const regles = await getSecurityRules(app).releaseFirestoreRulesetFromSource(source);
      return regles.createTime;
    });
  }
}
