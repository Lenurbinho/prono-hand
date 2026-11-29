// Écran « Classement » : joueurs, au général et par journée.
import { collection, db, doc, onSnapshot } from './firebase.js';
import { ecranHistorique } from './historique.js';
import { el } from './outils.js';
import { mouvements } from '../scripts/jeu/points.mjs';
import { bascule, enteteTerrain, enteteTitre, lireJournees, navette } from './navigation.js';

export function ecranClassement(zone, uid) {
  let vue = 'general';
  let general = null;
  let journees = [];
  let index = -1;
  let stopHistorique = null;
  let erreur = false;
  const arrets = [];

  function ouvrirJoueur(l) {
    stopHistorique = ecranHistorique(zone, l.uid, l.pseudo, l.uid === uid, () => {
      stopHistorique?.();
      stopHistorique = null;
      dessiner();
    });
    scrollTo(0, 0);
  }

  function fleche(n) {
    if (!n) return null;
    const places = `${Math.abs(n)} place${Math.abs(n) > 1 ? 's' : ''}`;
    return el('i', { class: n > 0 ? 'monte' : 'descend', title: `${places} ${n > 0 ? 'gagnée' : 'perdue'}${Math.abs(n) > 1 ? 's' : ''}` },
      `${n > 0 ? '▲' : '▼'}${Math.abs(n)}`);
  }

  function liste(lignes, vide, deltas = new Map()) {
    if (!lignes.length) return el('p.vide', {}, vide);
    const max = Math.max(1, ...lignes.map((l) => l.points));
    return el('ol.classement', {}, lignes.map((l) => {
      const barre = el('span.barre', { 'aria-hidden': 'true' });
      barre.style.setProperty('--part', l.points / max);
      return el('li', { class: l.uid === uid ? 'moi' : '' },
        el('button', {
          type: 'button', 'data-joueur': l.uid, onclick: () => ouvrirJoueur(l),
          'aria-label': `${l.rank}e, ${l.pseudo}, ${l.points} points, ${l.correct} bons pronos sur ${l.played}. Voir ses pronos.`,
        }, barre, el('span.rang', {}, String(l.rank)),
        el('span.joueur', {}, el('b', {}, l.pseudo, fleche(deltas.get(l.uid))), el('small', {}, l.played ? `${l.correct} ${l.correct > 1 ? 'bons' : 'bon'} sur ${l.played}` : 'Pas encore de prono compté')),
        el('span.total', {}, String(l.points))));
    }));
  }

  function dessiner() {
    if (stopHistorique) return; // on regarde la fiche d'un joueur
    const contenu = [];
    const choix = bascule([['general', 'Général'], ['journee', 'Par journée']], vue, (v) => { vue = v; dessiner(); });
    if (vue === 'general') {
      contenu.push(enteteTitre('Classement'), choix);
      if (erreur) contenu.push(el('p.vide', {}, 'Impossible de charger le classement. Vérifie ta connexion.'));
      else if (general === null) contenu.push(el('p.chargement', {}, 'Chargement…'));
      else {
        if (general.length && !general.some((l) => l.uid === uid)) {
          contenu.push(el('p.vide', {}, 'Tu apparaîtras ici à la prochaine mise à jour, une fois ton compte validé.'));
        }
        contenu.push(liste(general, 'Le classement apparaîtra après la première mise à jour.', mouvements(general, journees)));
      }
    } else if (index < 0) {
      contenu.push(enteteTitre('Classement'), choix, el('p.chargement', {}, 'Chargement…'));
    } else {
      contenu.push(
        enteteTerrain(navette(journees, index, (i) => { index = i; dessiner(); })), choix,
        liste(journees[index].ranking ?? [], 'Aucun point sur cette journée pour l’instant.'),
      );
    }
    zone.replaceChildren(...contenu);
  }

  const enErreur = () => { erreur = true; dessiner(); };
  arrets.push(onSnapshot(doc(db, 'standings', 'players'), (d) => {
    general = d.data()?.ranking ?? [];
    dessiner();
  }, enErreur));
  arrets.push(onSnapshot(collection(db, 'journees'), (s) => {
    journees = lireJournees(s.docs);
    if (index < 0 && journees.length) {
      // Dernière journée avec des points, sinon la prochaine à jouer.
      const avec = journees.findLastIndex((j) => j.ranking?.length);
      const prochaine = journees.findIndex((j) => j.lockAt && j.lockAt > new Date());
      index = avec >= 0 ? avec : Math.max(0, prochaine);
    }
    dessiner();
  }, enErreur));
  dessiner();

  return {
    majProfil() {},
    arreter() {
      stopHistorique?.();
      for (const stop of arrets) stop();
    },
  };
}
