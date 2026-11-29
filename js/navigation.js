// Morceaux communs aux écrans : en-tête terrain, flèches de journée, bascule.
import { dessin, el } from './outils.js';

const TERRAIN = `<svg viewBox="0 0 400 170" preserveAspectRatio="xMidYMin slice"><g fill="none" stroke="currentColor" stroke-width="3"><path d="M60 0c0 80 60 125 140 125S340 80 340 0"/><path stroke-dasharray="14 11" d="M8 0c0 105 80 160 192 160S392 105 392 0"/></g></svg>`;
const FLECHE = `<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="3" d="M15 4l-8 8 8 8"/></svg>`;

export const enDate = (t) => t?.toDate?.() ?? null;

export function lireMatch(d) {
  const m = { id: d.id, ...d.data() };
  return { ...m, kickoff: enDate(m.kickoff), lockAt: enDate(m.lockAt) };
}
export const parHeure = (a, b) => (a.kickoff ?? Infinity) - (b.kickoff ?? Infinity) || a.id.localeCompare(b.id);

export const lireJournees = (docs) =>
  docs.map((d) => ({ ...d.data(), lockAt: enDate(d.data().lockAt) })).sort((a, b) => a.number - b.number);

/** « < Journée 9 > » */
export function navette(journees, index, aller) {
  const bouton = (pas, libelle) => el('button', {
    type: 'button', 'aria-label': libelle, disabled: !journees[index + pas], class: pas > 0 ? 'fleche droite' : 'fleche',
    onclick: () => aller(index + pas),
  }, dessin(FLECHE));
  return el('div.navette', {}, bouton(-1, 'Journée précédente'),
    el('h1', {}, el('small', {}, 'Journée'), String(journees[index].number)), bouton(1, 'Journée suivante'));
}

export const enteteTerrain = (...contenu) => el('header.terrain', {}, dessin(TERRAIN, 'lignes'), ...contenu);
export const enteteTitre = (titre) => enteteTerrain(el('h1.titre-page', {}, titre));

/** Deux boutons côte à côte : [cle, texte]. */
export const bascule = (choix, actif, changer) =>
  el('div.bascule', { role: 'group', 'aria-label': 'Affichage' }, choix.map(([cle, texte]) =>
    el('button', { type: 'button', 'aria-pressed': String(cle === actif), onclick: () => changer(cle) }, texte)));
