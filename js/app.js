// Point de départ : choisit l'écran selon l'état du compte.
import { auth, db, doc, onAuthStateChanged, onSnapshot, signOut } from './firebase.js';
import {
  ecranAccueil, ecranNouveauMotDePasse, ecranProfil, ecranProfilIncomplet, ecranRefuse, enInscription,
} from './comptes.js';
import { ecranPronos } from './pronos.js';
import { dessin, el } from './outils.js';

const racine = document.getElementById('appli');
const afficher = (...contenu) => racine.replaceChildren(...contenu);

const ICONES = {
  pronos: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" d="M3 5h18v14H3zM9 5v14M15 5v14"/></svg>',
  profil: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" d="M8 3l4 3 4-3 5 4-3 4v10H6V11L3 7z"/></svg>',
};
const ONGLETS = [['pronos', 'Pronos'], ['profil', 'Profil']];

let utilisateur = null;
let profil = null;
let profilLu = false;
let stopProfil = () => {};
let ecran = null; // nom de l'écran affiché
let pronos = null; // écran des pronos en cours
let onglet = 'pronos';

function quitter() {
  pronos?.arreter();
  pronos = null;
}

function montrerOnglet(nom) {
  onglet = nom;
  quitter();
  const zone = el('main.page', {});
  const nav = el('nav.onglets', { 'aria-label': 'Menu' }, ONGLETS.map(([cle, titre]) =>
    el('button', { type: 'button', 'aria-current': cle === nom ? 'page' : null, onclick: () => montrerOnglet(cle) },
      dessin(ICONES[cle]), titre)));
  afficher(zone, nav);
  scrollTo(0, 0);
  if (nom === 'pronos') pronos = ecranPronos(zone, utilisateur.uid, profil);
  else zone.append(ecranProfil(profil));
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
      if (pronos) pronos.majProfil(profil);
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
  utilisateur = u;
  profil = null;
  profilLu = false;
  actualiser();
  if (!u) return;
  stopProfil = onSnapshot(doc(db, 'users', u.uid), { includeMetadataChanges: true }, (d) => {
    // Attend que Google ait bien reçu la fiche : avant, toute lecture serait refusée.
    if (d.metadata.hasPendingWrites) return;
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
