// Connexion, inscription, mot de passe oublié, nouveau mot de passe.
import {
  auth, createUserWithEmailAndPassword, db, deleteDoc, doc, serverTimestamp, setDoc,
  signInWithEmailAndPassword, signOut, updateDoc, updatePassword, writeBatch,
} from './firebase.js';
import { suivreHistorique } from './historique.js';
import { blocInstallation } from './installation.js';
import { blocRappels, couperRappels } from './notifications.js';
import { annoncer, el, normaliser } from './outils.js';
import { ecranRegles } from './regles.js';

const DOMAINE = '@prono-hand.invalid'; // adresse factice, jamais montrée au joueur
const MDP_MIN = 6;

const ERREURS = {
  'auth/invalid-credential': 'Identifiant ou mot de passe incorrect.',
  'auth/wrong-password': 'Identifiant ou mot de passe incorrect.',
  'auth/user-not-found': 'Identifiant ou mot de passe incorrect.',
  'auth/email-already-in-use': 'Cet identifiant est déjà pris. Choisis-en un autre.',
  'auth/weak-password': `Le mot de passe doit faire au moins ${MDP_MIN} caractères.`,
  'auth/password-does-not-meet-requirements': `Le mot de passe doit faire au moins ${MDP_MIN} caractères.`,
  'auth/too-many-requests': 'Trop d’essais. Attends quelques minutes.',
  'auth/network-request-failed': 'Pas de connexion internet.',
  'auth/requires-recent-login': 'Reconnecte-toi, puis recommence.',
};
const enFrancais = (e) => ERREURS[e.code] ?? 'Ça n’a pas marché. Réessaie dans un instant.';

let inscriptionEnCours = false;
export const enInscription = () => inscriptionEnCours;

function champ(libelle, attributs, aide) {
  const entree = el('input', { required: true, ...attributs });
  return { entree, bloc: el('label.champ', {}, el('span.libelle', {}, libelle), entree, aide) };
}

/** Formulaire : bloque le double envoi et affiche les erreurs. */
function formulaire({ champs, bouton, action, pied }) {
  const erreur = el('p.erreur', { role: 'alert' });
  const valider = el('button.principal', { type: 'submit' }, bouton);
  return el('form.formulaire', {
    novalidate: true,
    async onsubmit(evt) {
      evt.preventDefault();
      if (valider.disabled) return;
      erreur.textContent = '';
      valider.disabled = true;
      try {
        await action();
      } catch (e) {
        erreur.textContent = e.code ? enFrancais(e) : e.message;
      }
      valider.disabled = false;
    },
  }, champs.map((c) => c.bloc), erreur, valider, pied);
}

const exiger = (condition, message) => { if (!condition) throw new Error(message); };
const lien = (texte, onclick) => el('button.lien', { type: 'button', onclick }, texte);

const champIdentifiant = (aide) =>
  champ('Identifiant', { name: 'identifiant', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', maxlength: 30 }, aide);

function verifierIdentifiant(texte) {
  const id = normaliser(texte);
  exiger(id.length >= 3 && id.length <= 20, 'L’identifiant doit faire 3 à 20 lettres ou chiffres.');
  return id;
}

async function enregistrerProfil(uid, identifiant, pseudo) {
  const lot = writeBatch(db);
  lot.set(doc(db, 'usernames', identifiant), { uid });
  lot.set(doc(db, 'users', uid), {
    identifiant, pseudo, status: 'pending', mustChangePassword: false, totalPoints: 0, createdAt: serverTimestamp(),
  });
  await lot.commit();
}

function cadre(titre, contenu) {
  return el('main.porte', {},
    el('header.enseigne', {}, el('img.logo', { src: 'icones/logo.svg', alt: '', width: 60, height: 60 }), el('h1', {}, 'Prono', el('br'), 'Émeraude'),
      el('p', {}, '1, N ou 2 ? Le championnat d’Émeraude 2, match par match.')),
    el('section.panneau', {}, el('h2', {}, titre), contenu));
}

export function ecranAccueil(afficher) {
  const connexion = () => {
    const id = champIdentifiant();
    const mdp = champ('Mot de passe', { type: 'password', name: 'motdepasse', autocomplete: 'current-password' });
    afficher(cadre('Connexion', formulaire({
      champs: [id, mdp],
      bouton: 'Entrer sur le terrain',
      action: () => signInWithEmailAndPassword(auth, verifierIdentifiant(id.entree.value) + DOMAINE, mdp.entree.value),
      pied: el('div.pied', {}, lien('Créer un compte', inscription), lien('Mot de passe oublié', oubli),
        lien('Comment ça marche ?', () => { afficher(el('main', {}, ecranRegles(connexion))); scrollTo(0, 0); })),
    })));
  };

  const inscription = () => {
    const apercu = el('span.aide', {}, 'Il te servira à te connecter.');
    const id = champIdentifiant(apercu);
    id.entree.addEventListener('input', () => {
      const n = normaliser(id.entree.value);
      apercu.textContent = n && n !== id.entree.value ? `Il sera enregistré sous : ${n}` : 'Il te servira à te connecter.';
    });
    const pseudo = champ('Pseudo', { name: 'pseudo', autocomplete: 'nickname', maxlength: 20 },
      el('span.aide', {}, 'Le nom que verront les autres joueurs.'));
    const mdp = champ('Mot de passe', { type: 'password', name: 'nouveau', autocomplete: 'new-password' },
      el('span.aide', {}, `${MDP_MIN} caractères minimum. Note-le, il n’y a pas d’email de secours.`));
    afficher(cadre('Créer un compte', formulaire({
      champs: [id, pseudo, mdp],
      bouton: 'Créer mon compte',
      async action() {
        const identifiant = verifierIdentifiant(id.entree.value);
        const nom = pseudo.entree.value.trim();
        exiger(nom.length >= 2, 'Le pseudo doit faire au moins 2 caractères.');
        exiger(mdp.entree.value.length >= MDP_MIN, ERREURS['auth/weak-password']);
        inscriptionEnCours = true;
        try {
          const { user } = await createUserWithEmailAndPassword(auth, identifiant + DOMAINE, mdp.entree.value);
          await enregistrerProfil(user.uid, identifiant, nom);
        } finally {
          inscriptionEnCours = false;
          document.dispatchEvent(new Event('inscription-finie'));
        }
      },
      pied: el('div.pied', {}, lien('J’ai déjà un compte', connexion)),
    })));
  };

  const oubli = () => {
    const id = champIdentifiant();
    afficher(cadre('Mot de passe oublié', formulaire({
      champs: [id],
      bouton: 'Prévenir l’admin',
      async action() {
        const identifiant = verifierIdentifiant(id.entree.value);
        try {
          await setDoc(doc(db, 'resetRequests', identifiant), { status: 'pending', createdAt: serverTimestamp() });
        } catch (e) {
          // Refusé si l'identifiant n'existe pas ou si une demande est déjà en cours :
          // même message dans tous les cas, pour ne pas révéler qui est inscrit.
          if (e.code !== 'permission-denied') throw e;
        }
        afficher(cadre('Demande envoyée', el('div.formulaire', {},
          el('p', {}, 'Si cet identifiant existe, l’admin a reçu ta demande. Contacte-le : il te donnera un mot de passe provisoire.'),
          lien('Retour à la connexion', connexion))));
      },
      pied: el('div.pied', {}, lien('Retour à la connexion', connexion)),
    })));
  };

  connexion();
}

/** Compte créé mais fiche absente (coupure réseau pendant l'inscription). */
export function ecranProfilIncomplet(user) {
  const pseudo = champ('Pseudo', { name: 'pseudo', maxlength: 20 });
  return cadre('Finir l’inscription', formulaire({
    champs: [pseudo],
    bouton: 'Terminer',
    async action() {
      const nom = pseudo.entree.value.trim();
      exiger(nom.length >= 2, 'Le pseudo doit faire au moins 2 caractères.');
      await enregistrerProfil(user.uid, user.email.replace(DOMAINE, ''), nom);
    },
    pied: el('div.pied', {}, lien('Se déconnecter', () => signOut(auth))),
  }));
}

export function ecranNouveauMotDePasse(user, profil) {
  const mdp = champ('Nouveau mot de passe', { type: 'password', autocomplete: 'new-password' });
  const encore = champ('Le même, encore une fois', { type: 'password', autocomplete: 'new-password' });
  return cadre('Choisis ton mot de passe', formulaire({
    champs: [mdp, encore],
    bouton: 'Enregistrer',
    async action() {
      exiger(mdp.entree.value.length >= MDP_MIN, ERREURS['auth/weak-password']);
      exiger(mdp.entree.value === encore.entree.value, 'Les deux mots de passe sont différents.');
      await updatePassword(user, mdp.entree.value);
      await deleteDoc(doc(db, 'resetRequests', profil.identifiant)).catch(() => {});
      await updateDoc(doc(db, 'users', user.uid), { mustChangePassword: false });
      annoncer('Mot de passe changé.');
    },
    pied: el('div.pied', {}, lien('Se déconnecter', () => signOut(auth))),
  }));
}

export function ecranRefuse() {
  return cadre('Accès refusé', el('div.formulaire', {},
    el('p', {}, 'L’admin n’a pas validé ce compte. Si c’est une erreur, contacte-le directement.'),
    lien('Se déconnecter', () => signOut(auth))));
}

export function ecranProfil(zone, uid, profilInitial, ouvrirAdmin, ouvrirRegles) {
  const acces = el('div', {});
  const installation = blocInstallation();
  const fiche = el('div', {});
  const passes = el('div', {}, el('p.chargement', {}, 'Chargement…'));
  const majProfil = (profil) => fiche.replaceChildren(ficheProfil(profil));
  majProfil(profilInitial);
  zone.replaceChildren(fiche, acces, installation.bloc, blocRappels(uid), el('h2.titre-section', {}, 'Mes pronos passés'), passes,
    el('div.sortie', {},
      el('button.secondaire', { type: 'button', onclick: ouvrirRegles }, 'Comment ça marche ?'),
      el('button.secondaire', {
        type: 'button',
        async onclick() {
          // Sinon ce téléphone recevrait encore les rappels de ce joueur.
          await Promise.race([couperRappels(uid).catch(() => {}), new Promise((ok) => setTimeout(ok, 3000))]);
          await signOut(auth);
        },
      }, 'Se déconnecter')));
  const stopHistorique = suivreHistorique(uid, (elements) => passes.replaceChildren(...elements));
  const arreter = () => { stopHistorique(); installation.arreter(); };
  // Bouton visible seulement pour l'admin ; nombre = null pour un joueur normal.
  const majAdmin = (nombre) => acces.replaceChildren(...(nombre === null ? [] : [
    el('div.acces-admin', {}, el('button.principal', { type: 'button', onclick: ouvrirAdmin },
      nombre ? `Espace admin (${nombre} à traiter)` : 'Espace admin'))]));
  return { majProfil, majAdmin, arreter };
}

function ficheProfil(profil) {
  const statut = profil.status === 'approved' ? 'Joueur validé' : 'En attente de validation par l’admin';
  return el('section.profil', {},
    el('h1', {}, profil.pseudo),
    el('dl', {},
      el('div', {}, el('dt', {}, 'Identifiant'), el('dd', {}, profil.identifiant)),
      el('div', {}, el('dt', {}, 'Compte'), el('dd', {}, statut)),
      el('div', {}, el('dt', {}, 'Points'), el('dd.gros', {}, String(profil.totalPoints ?? 0)))));
}
