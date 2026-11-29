// Pronos passés d'un joueur : juste ou faux, points, bonus.
import { db, doc, onSnapshot } from './firebase.js';
import { cote, el } from './outils.js';

const CHOIX = { 1: '1', N: 'N', 2: '2' };

function ligne(e) {
  const score = e.homeScore !== null && e.homeScore !== undefined && e.awayScore !== null && e.awayScore !== undefined
    ? `${e.homeScore} – ${e.awayScore}`
    : '';
  return el('li', { class: e.correct ? 'juste' : 'faux' },
    el('span.choisi-passe', {}, CHOIX[e.choice]),
    el('span.detail', {},
      el('b', {}, `${e.home} – ${e.away}`),
      el('small', {}, [score, e.correct ? `cote ${cote(e.odds)}` : `résultat : ${e.outcome}`, e.bonus ? 'bonus ×3' : '']
        .filter(Boolean).join(' · '))),
    el('span.total', { 'aria-label': e.correct ? `Juste, ${e.points} points` : 'Faux, 0 point' }, e.correct ? `+${e.points}` : '0'));
}

/** Liste des pronos, regroupés par journée (la plus récente d'abord). */
export function listeHistorique(matchs) {
  const entrees = Object.entries(matchs ?? {}).map(([id, e]) => ({ id, ...e }));
  if (!entrees.length) return [el('p.vide', {}, 'Aucun match compté pour l’instant.')];
  const numeros = [...new Set(entrees.map((e) => e.journee))].sort((a, b) => b - a);
  return numeros.flatMap((n) => {
    const liste = entrees.filter((e) => e.journee === n).sort((a, b) => a.id.localeCompare(b.id));
    const total = liste.reduce((s, e) => s + e.points, 0);
    return [
      el('h2.jour.avec-total', {}, `Journée ${n}`, el('span', {}, `${total} pts`)),
      el('ul.historique', {}, liste.map(ligne)),
    ];
  });
}

/** Suit l'historique d'un joueur et appelle `rendu(elements)`. Renvoie l'arrêt. */
export const suivreHistorique = (uid, rendu) =>
  onSnapshot(doc(db, 'history', uid), (d) => rendu(listeHistorique(d.data()?.matches)),
    () => rendu([el('p.vide', {}, 'Impossible de charger les pronos passés.')]));

/** Fiche d'un joueur ouverte depuis le classement. */
export function ecranHistorique(zone, uid, pseudo, estMoi, retour) {
  const corps = el('div', {}, el('p.chargement', {}, 'Chargement…'));
  zone.replaceChildren(
    el('header.fiche', {},
      el('button.lien', { type: 'button', onclick: retour }, 'Retour au classement'),
      el('h1', {}, pseudo),
      el('p', {}, estMoi ? 'Tes pronos passés' : 'Ses pronos passés')),
    corps,
  );
  return suivreHistorique(uid, (elements) => corps.replaceChildren(...elements));
}
