// Point de départ : choisit l'écran selon l'état du compte.
import { auth, db, doc, onAuthStateChanged, onSnapshot, signOut } from './firebase.js';
import {
  ecranAccueil, ecranNouveauMotDePasse, ecranProfil, ecranProfilIncomplet, ecranRefuse, enInscription,
} from './comptes.js';
import { ecranAdmin, suivreAFaire } from './admin.js';
import { ecranChampionnat } from './championnat.js';
import { ecranClassement } from './classement.js';
import { preparerAppli } from './installation.js';
import { ecranPronos } from './pronos.js';
import { dessin, el } from './outils.js';
import { ecranRegles } from './regles.js';

preparerAppli();
const racine = document.getElementById('appli');
const afficher = (...contenu) => racine.replaceChildren(...contenu);

const ICONES = {
  pronos: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" d="M3 5h18v14H3zM9 5v14M15 5v14"/></svg>',
  classement: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" d="M2 21h20M3 21v-8h6M9 21V4h6v17M15 10h6v11"/></svg>',
  championnat: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="2" d="M4 8c5 1 8 5 8 13M20 8c-5 1-8 5-8 13M5 6c5 3 9 3 14 0"/></svg>',
  profil: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" d="M8 3l4 3 4-3 5 4-3 4v10H6V11L3 7z"/></svg>',
};
const ONGLETS = [['pronos', 'Pronos'], ['classement', 'Classement'], ['championnat', 'Championnat'], ['profil', 'Profil']];

let utilisateur = null;
let profil = null;
let profilLu = false;
let stopProfil = () => {};
let ecran = null; // nom de l'écran affiché
let vue = null; // écran de l'onglet ouvert : { majProfil, arreter }
let onglet = 'pronos';
let aFaire = null; // nombre de choses à traiter par l'admin, null pour un joueur
let stopAdmin = () => {};

function quitter() {
  vue?.arreter();
  vue = null;
}

function montrerOnglet(nom) {
  onglet = nom;
  quitter();
  const zone = el('main.page', {});
  const nav = el('nav.onglets', { 'aria-label': 'Menu' }, ONGLETS.map(([cle, titre]) =>
    el('button', { type: 'button', 'aria-current': cle === nom ? 'page' : null, onclick: () => montrerOnglet(cle) },
      dessin(ICONES[cle]), titre)));
  nav.lastElementChild.dataset.afaire = aFaire || '';
  afficher(zone, nav);
  scrollTo(0, 0);
  const uid = utilisateur.uid;
  const ouvrirRegles = () => {
    quitter();
    zone.replaceChildren(ecranRegles(() => montrerOnglet(nom)));
    vue = { majProfil() {}, arreter() {} };
    scrollTo(0, 0);
  };
  if (nom === 'pronos') vue = ecranPronos(zone, uid, profil, ouvrirRegles);
  else if (nom === 'classement') vue = ecranClassement(zone, uid);
  else if (nom === 'championnat') vue = ecranChampionnat(zone);
  else {
    vue = ecranProfil(zone, uid, profil, () => {
      quitter();
      vue = ecranAdmin(zone, () => montrerOnglet('profil'));
      scrollTo(0, 0);
    }, ouvrirRegles);
    vue.majAdmin(aFaire);
  }
}

function suivreAdmin(uid) {
  let stopListe = () => {};
  const noter = (n) => {
    aFaire = n;
    vue?.majAdmin?.(n);
    const bouton = document.querySelector('.onglets button:last-child');
    if (bouton) bouton.dataset.afaire = n || '';
  };
  const stopDroits = onSnapshot(doc(db, 'admins', uid), (d) => {
    stopListe();
    stopListe = () => {};
    if (!d.exists()) return noter(null);
    noter(0);
    stopListe = suivreAFaire(noter);
    return undefined;
  }, () => {});
  return () => { stopDroits(); stopListe(); aFaire = null; };
}

function choisirEcran() {
  if (!utilisateur) return 'accueil';
  if (!profilLu || (!profil && enInscription())) return 'attente';
  if (!profil) return 'incomplet';
  if (profil.status === 'refused') return 'refuse';
  if (profil.mustChangePassword) return 'motdepasse';
  return 'jeu';
}

function actualiser() {
  const voulu = choisirEcran();
  // Pendant l'inscription, le formulaire reste en place pour afficher une éventuelle erreur.
  if (voulu === 'attente' && enInscription()) return;
  if (voulu === ecran) {
    if (voulu === 'jeu') {
      if (vue) vue.majProfil(profil);
      else montrerOnglet(onglet);
    }
    return;
  }
  ecran = voulu;
  quitter();
  if (voulu === 'accueil') ecranAccueil(afficher);
  else if (voulu === 'attente') afficher(el('p.chargement', {}, 'Échauffement…'));
  else if (voulu === 'incomplet') afficher(ecranProfilIncomplet(utilisateur));
  else if (voulu === 'refuse') afficher(ecranRefuse());
  else if (voulu === 'motdepasse') afficher(ecranNouveauMotDePasse(utilisateur, profil));
  else montrerOnglet('pronos');
}

document.addEventListener('inscription-finie', actualiser);

onAuthStateChanged(auth, (u) => {
  stopProfil();
  stopProfil = () => {};
  stopAdmin();
  stopAdmin = () => {};
  utilisateur = u;
  profil = null;
  profilLu = false;
  actualiser();
  if (!u) return;
  stopAdmin = suivreAdmin(u.uid);
  stopProfil = onSnapshot(doc(db, 'users', u.uid), { includeMetadataChanges: true }, (d) => {
    // Attend que Google ait bien reçu la fiche : avant, toute lecture serait refusée.
    if (d.metadata.hasPendingWrites) return;
    // Fiche absente de la copie locale : attendre la vraie réponse de Google.
    if (!d.exists() && d.metadata.fromCache) return;
    profil = d.data() ?? null;
    profilLu = true;
    actualiser();
  }, () => {
    if (auth.currentUser !== u) return;
    ecran = 'erreur';
    quitter();
    afficher(el('p.chargement', {}, 'Connexion impossible. Vérifie ton réseau puis recharge la page.'),
      el('button.lien', { type: 'button', onclick: () => signOut(auth) }, 'Se déconnecter'));
  });
});
