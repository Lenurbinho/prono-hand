// Connexion à Firebase avec la clé du compte de service (Secret GitHub).
// La clé n'est jamais écrite dans un fichier ni affichée.
import { cert, initializeApp } from 'firebase-admin/app';

export function connecter() {
  const texte = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!texte?.trim()) {
    throw new Error('Le secret FIREBASE_SERVICE_ACCOUNT est absent des réglages du dépôt GitHub.');
  }
  let cle;
  try {
    cle = JSON.parse(texte);
  } catch {
    // Ne pas joindre l'erreur d'origine : elle peut contenir un bout de la clé.
    throw new Error('Le secret FIREBASE_SERVICE_ACCOUNT est mal copié : il faut tout le contenu du fichier, de { à }.');
  }
  if (cle.type !== 'service_account' || !cle.project_id || !cle.private_key) {
    throw new Error("Le secret FIREBASE_SERVICE_ACCOUNT n'est pas une clé de compte de service.");
  }
  return initializeApp({ credential: cert(cle), projectId: cle.project_id });
}
