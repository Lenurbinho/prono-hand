// Écran « Championnat » : classement FFHB et résultats de toutes les journées.
import { collection, db, doc, getDocs, onSnapshot, query, where } from './firebase.js';
import { el, heureLisible, jourLisible } from './outils.js';
import { bascule, enteteTerrain, enteteTitre, lireJournees, lireMatch, navette, parHeure } from './navigation.js';

const FORME = { V: 'victoire', N: 'nul', D: 'défaite' };

export function ecranChampionnat(zone) {
  let vue = 'table';
  let table = null;
  let equipes = new Map();
  let journees = [];
  let index = -1;
  let matchs = null;
  let erreur = false;
  let stopJournee = () => {};
  const arrets = [];

  function ouvrirJournee(i) {
    index = i;
    matchs = null;
    stopJournee();
    stopJournee = onSnapshot(query(collection(db, 'matches'), where('journee', '==', journees[i].number)), (s) => {
      matchs = s.docs.map(lireMatch).sort(parHeure);
      dessiner();
    }, () => { erreur = true; dessiner(); });
    dessiner();
  }

  function tableau() {
    if (!table) return el('p.chargement', {}, 'Chargement…');
    if (!table.length) return el('p.vide', {}, 'Le classement arrive à la prochaine mise à jour.');
    const entetes = [['#', 'Place'], ['Équipe', 'Équipe'], ['J', 'Matchs joués'], ['V', 'Victoires'], ['N', 'Nuls'], ['D', 'Défaites'], ['Diff', 'Différence de buts'], ['Pts', 'Points']];
    return el('table.table', {},
      el('caption.cache', {}, 'Classement du championnat'),
      el('thead', {}, el('tr', {}, entetes.map(([court, long]) => el('th', { scope: 'col', title: long }, court)))),
      el('tbody', {}, table.map((l) => {
        const e = equipes.get(l.teamId);
        return el('tr', { class: e?.isMyTeam ? 'moi' : '' },
          el('td', {}, String(l.place)),
          el('th', { scope: 'row' }, e?.shortName ?? l.team,
            el('span.forme', { role: 'img', 'aria-label': `Derniers matchs : ${(e?.lastResults ?? []).map((r) => FORME[r]).join(', ')}` },
              (e?.lastResults ?? []).map((r) => el('i', { class: r }, r)))),
          [l.played, l.won, l.drawn, l.lost, l.diff > 0 ? `+${l.diff}` : l.diff].map((v) => el('td', {}, String(v))),
          el('td.pts', {}, String(l.points)));
      })));
  }

  function resultat(m) {
    const joue = m.homeScore !== null && m.awayScore !== null;
    const milieu = m.resultType === 'forfeit' ? 'Forfait'
      : m.resultType === 'penalty' ? 'Pénalité'
        : m.status === 'cancelled' ? 'Annulé'
          : joue ? `${m.homeScore} – ${m.awayScore}`
            : m.status === 'postponed' ? 'Reporté'
              : m.status === 'live' ? 'En cours'
                : m.status === 'awaiting' ? 'Attendu'
                  : m.kickoff ? heureLisible(m.kickoff) : 'À fixer';
    const classe = (cote) => (m.outcome === cote ? 'vainqueur' : '');
    return el('li', { class: m.excluded ? 'moi' : '' },
      el('span.dom', { class: `dom ${classe('1')}` }, m.home),
      el('span', { class: joue && m.resultType === 'normal' ? 'score' : 'heure' }, milieu),
      el('span.ext', { class: `ext ${classe('2')}` }, m.away));
  }

  function listeResultats() {
    if (!matchs) return [el('p.chargement', {}, 'Chargement…')];
    const blocs = [];
    let jour = null;
    let liste;
    for (const m of matchs) {
      const t = m.kickoff ? jourLisible(m.kickoff) : 'Date à fixer';
      if (t !== jour) {
        jour = t;
        liste = el('ul.resultats', {});
        blocs.push(el('h2.jour', {}, t), liste);
      }
      liste.append(resultat(m));
    }
    return blocs;
  }

  function dessiner() {
    const choix = bascule([['table', 'Classement'], ['resultats', 'Résultats']], vue, (v) => {
      vue = v;
      if (v === 'resultats' && index < 0 && journees.length) {
        const prochaine = journees.findIndex((j) => j.endDate >= new Date().toISOString().slice(0, 10));
        // La journée en cours si elle a commencé, sinon la dernière terminée.
        const commencee = prochaine >= 0 && journees[prochaine].startDate <= new Date().toISOString().slice(0, 10);
        ouvrirJournee(Math.max(0, commencee ? prochaine : (prochaine < 0 ? journees.length : prochaine) - 1));
      } else dessiner();
    });
    const tete = vue === 'resultats' && index >= 0
      ? enteteTerrain(navette(journees, index, ouvrirJournee))
      : enteteTitre('Championnat');
    let corps;
    if (erreur) corps = [el('p.vide', {}, 'Impossible de charger le championnat. Vérifie ta connexion.')];
    else corps = vue === 'table' ? [tableau()] : listeResultats();
    zone.replaceChildren(tete, choix, ...corps);
  }

  const enErreur = () => { erreur = true; dessiner(); };
  arrets.push(onSnapshot(doc(db, 'standings', 'current'), (d) => {
    table = d.data()?.table ?? [];
    dessiner();
  }, enErreur));
  Promise.all([getDocs(collection(db, 'teams')), getDocs(collection(db, 'journees'))]).then(([t, j]) => {
    equipes = new Map(t.docs.map((d) => [d.id, d.data()]));
    journees = lireJournees(j.docs);
    dessiner();
  }).catch(enErreur);
  dessiner();

  return {
    majProfil() {},
    arreter() {
      stopJournee();
      for (const stop of arrets) stop();
    },
  };
}
