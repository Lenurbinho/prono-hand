// Page « Comment ça marche ». Les chiffres viennent du vrai calcul, pour ne jamais se contredire.
import { cote, el } from './outils.js';
import { REGLAGES, enCote } from '../scripts/jeu/cotes.mjs';
import { pointsDeLaCote } from '../scripts/jeu/points.mjs';

const partie = (titre, ...textes) =>
  el('section.regle', {}, el('h2', {}, titre), textes.map((t) => (typeof t === 'string' ? el('p', {}, t) : t)));
const liste = (...lignes) => el('ul', {}, lignes.map((l) => el('li', {}, l)));

function exemples() {
  const ligne = (texte, probabilite) => {
    const c = enCote(probabilite);
    return el('tr', {}, el('th', { scope: 'row' }, texte), el('td', {}, cote(c)), el('td.pts', {}, `+${pointsDeLaCote(c)}`));
  };
  return el('table.exemples', {},
    el('thead', {}, el('tr', {}, ['Chances estimées', 'Cote', 'Points'].map((t) => el('th', { scope: 'col' }, t)))),
    el('tbody', {},
      ligne('Gros favori, 8 chances sur 10', 0.8),
      ligne('Match serré, 1 chance sur 2', 0.5),
      ligne('Outsider, 1 chance sur 4', 0.25)));
}

export function ecranRegles(retour) {
  const min = cote(REGLAGES.coteMin);
  const max = cote(REGLAGES.coteMax);
  return el('div.regles', {},
    el('header.fiche', {},
      el('button.lien', { type: 'button', onclick: retour }, 'Retour'),
      el('h1', {}, 'Comment ça marche')),
    partie('Le principe',
      'À chaque journée, choisis 1 (victoire à domicile), N (match nul) ou 2 (victoire à l’extérieur) pour chaque match. Pas besoin de trouver le score.',
      'Les matchs d’Émeraude 2 ne se pronostiquent pas, mais ils comptent pour calculer les cotes.'),
    partie('Les points',
      'Un bon prono rapporte 10 fois sa cote, arrondi. Un mauvais prono ou un oubli ne coûte rien : 0 point.',
      'Plus ton choix est audacieux, plus il rapporte :',
      exemples()),
    partie('Le bonus ×3',
      'Une seule fois dans la saison, tu peux tripler les points d’un match. S’il est raté, le bonus est perdu.',
      'Pose-le après avoir fait ton prono. Tu peux le déplacer ou le retirer tant que le match n’est pas verrouillé.'),
    partie('Le verrouillage',
      'Toute la journée se ferme au coup d’envoi de son premier match à pronostiquer. Jusque-là, tu peux changer d’avis.',
      'Les pronos des autres restent cachés jusqu’à ce moment, même pour l’admin. Les cotes sont figées au même instant.'),
    partie('Les rappels',
      'Active-les dans Profil : une notification la veille, puis 2 h avant le verrouillage, seulement s’il te manque des pronos.'),
    partie('Comment sont calculées les cotes ?',
      liste(
        'Chaque équipe a une note de force. Au départ, toutes les équipes ont la même.',
        'On rejoue tous les matchs de la saison dans l’ordre. Gagner fait monter la note, surtout contre plus fort que soi et avec un large écart (plafonné, pour ne pas récompenser les cartons).',
        'L’équipe qui reçoit a un petit avantage.',
        'Les 3 derniers matchs ajustent légèrement la note : c’est la forme du moment.',
        'La différence de notes donne les chances de chaque résultat. Moins c’est probable, plus la cote est haute.'),
      `Les cotes vont de ${min} à ${max}. Le nul est rare au hand : il est presque toujours à ${max}.`,
      'Elles bougent après chaque résultat, jusqu’au verrouillage de la journée. C’est la cote au moment du verrouillage qui compte.'),
    partie('Cas particuliers',
      liste(
        'Match reporté : ton prono est gardé et tu peux le changer jusqu’au nouveau coup d’envoi.',
        'Match déplacé à un autre week-end : il se verrouille à sa propre heure.',
        'Match annulé : il ne rapporte rien à personne, et le bonus posé dessus est rendu.',
        'Forfait ou match perdu par pénalité : il compte comme une victoire normale de l’autre équipe.')));
}
