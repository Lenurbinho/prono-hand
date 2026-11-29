// Réglages propres au championnat. À mettre à jour à chaque nouvelle saison.

export const POULE_URL =
  'https://www.ffhandball.fr/competitions/saison-2026-2027-22/regional/16-ans-1ere-division-territoriale-masculine-30529/poule-190425/';

// Reconnaît Émeraude 2 (nom FFHB : « +16M TER EMERAUDE 2 DOL »).
// Le script s'arrête si le motif ne désigne pas exactement une équipe.
export const MON_EQUIPE = /\bEMERAUDE\s*2\b/i;

// Noms affichés dans l'appli : [motif dans le nom FFHB, nom, nom court].
// Une équipe absente de la liste garde son nom FFHB.
export const NOMS = [
  [MON_EQUIPE, 'Émeraude 2', 'Émeraude 2'],
  [/TINTENIAC/i, 'Tinténiac Combourg HBC 2', 'Tinténiac 2'],
  [/MEVENNAIS/i, 'SC Mévennais Handball', 'Mévennais'],
  [/^LEHON/i, 'Léhon Dinan Com HB 1', 'Léhon'],
  [/CANCALE/i, 'AL Cancale', 'Cancale'],
  [/HANDBALLE CLUB/i, "L'Handballe Club", "L'Handballe"],
  [/PAYS DE DINAN/i, 'Pays de Dinan HC', 'Pays de Dinan'],
  [/PLOEUC/i, 'Plœuc Hand', 'Plœuc'],
  [/PLOUFRAGAN/i, 'Ploufragan Handball', 'Ploufragan'],
  [/BEAUSSAIS/i, 'HB Beaussais Rance Frémur 1', 'Beaussais'],
  [/HENANSAL/i, 'HBC Hénansal Erquy 1', 'Hénansal Erquy'],
  [/PAIMPOL/i, 'CSAL Paimpol HB 1', 'Paimpol'],
];
