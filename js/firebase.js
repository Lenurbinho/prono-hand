// Connexion à Firebase (bibliothèque officielle de Google).
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { connectAuthEmulator, getAuth } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  connectFirestoreEmulator, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

// Tests automatiques seulement : jamais actif sur le vrai site.
const simule =
  ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('emulateur');

const app = initializeApp(simule ? { ...firebaseConfig, projectId: 'demo-prono-hand' } : firebaseConfig);
export const auth = getAuth(app);
// Garde une copie des données sur le téléphone, pour consulter sans réseau.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
auth.languageCode = 'fr';

if (simule) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

export * from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
export * from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
