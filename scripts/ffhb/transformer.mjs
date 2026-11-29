// Transforme les données brutes FFHB en données propres pour l'appli.
// Aucun accès réseau ici : tout est testable (voir tests/).

import { MON_EQUIPE, NOMS } from './config.mjs';

const MINUTE = 60_000;
const JOUR = 24 * 60 * MINUTE;
const DUREE_MIN_MATCH = 75 * MINUTE; // avant, un score affiché est provisoire
const DUREE_MAX_MATCH = 3 * 60 * MINUTE; // après, on attend seulement le résultat

const estNombre = (v) => /^\d+$/.test(v ?? '');
const entierOuNull = (v) => (estNombre(v) ? Number(v) : null);

// Codes que la FFHB met à la place du score de l'équipe perdante.
const CODES_DEFAITE = { FO: 'forfeit', PE: 'penalty' };

/**
 * Interprète les deux scores FFHB.
 * type : 'normal', 'forfeit' (forfait), 'penalty' (match perdu par pénalité),
 * 'double' (les deux équipes perdent), 'unknown' (à vérifier) ou null (pas de score).
 */
export function lireResultat(brut1, brut2) {
  const s1 = String(brut1 ?? '').trim().toUpperCase();
  const s2 = String(brut2 ?? '').trim().toUpperCase();
  if (!s1 && !s2) return { type: null, outcome: null };

  if (estNombre(s1) && estNombre(s2)) {
    const ecart = Number(s1) - Number(s2);
    return { type: 'normal', outcome: ecart > 0 ? '1' : ecart < 0 ? '2' : 'N' };
  }
  const code1 = CODES_DEFAITE[s1];
  const code2 = CODES_DEFAITE[s2];
  if (code1 && code2) return { type: 'double', outcome: null };
  if (code1 && (estNombre(s2) || !s2)) return { type: code1, outcome: '2' };
  if (code2 && (estNombre(s1) || !s1)) return { type: code2, outcome: '1' };
  return { type: 'unknown', outcome: null };
}

/** Déduit l'état d'un match. « awaiting » : match passé, résultat pas encore publié. */
export function lireStatut(type, kickoff, maintenant) {
  if (type === 'double') return 'cancelled';
  if (type === 'forfeit' || type === 'penalty') return 'finished';
  const ecoule = kickoff ? maintenant - new Date(kickoff) : null;
  if (type === 'normal') {
    return ecoule !== null && ecoule >= 0 && ecoule < DUREE_MIN_MATCH ? 'live' : 'finished';
  }
  if (type === 'unknown') return 'awaiting';
  if (ecoule === null || ecoule < 0) return 'scheduled';
  return ecoule < DUREE_MAX_MATCH ? 'live' : 'awaiting';
}

/** Vrai si le match se joue hors du week-end prévu (2 jours de marge). */
export function estDecale(kickoff, journee) {
  if (!kickoff) return false;
  const t = new Date(kickoff).getTime();
  const debut = Date.parse(`${journee.startDate}T00:00:00Z`) - 2 * JOUR;
  const fin = Date.parse(`${journee.endDate}T00:00:00Z`) + 3 * JOUR;
  return t < debut || t >= fin;
}

function nommer(libelle) {
  const trouve = NOMS.find(([motif]) => motif.test(libelle));
  return { name: trouve?.[1] ?? libelle, shortName: trouve?.[2] ?? libelle };
}

export function transformer(brut, maintenant = new Date()) {
  const alertes = [];

  // --- Équipes : on garde les numéros « ext », propres à la fédération.
  const extParInterne = new Map(brut.equipes.map((e) => [e.id, e.ext_equipeId]));
  const idEquipe = (interne) => {
    const ext = extParInterne.get(interne);
    if (!ext) throw new Error(`Équipe FFHB inconnue (numéro interne ${interne}).`);
    return ext;
  };
  const teams = brut.classements.map((c) => ({
    id: idEquipe(c.equipeId),
    ffhbName: c.equipe_libelle,
    ...nommer(c.equipe_libelle),
    isMyTeam: MON_EQUIPE.test(c.equipe_libelle),
  }));
  const equipeParId = new Map(teams.map((t) => [t.id, t]));
  const miennes = teams.filter((t) => t.isMyTeam);
  if (miennes.length !== 1) {
    throw new Error(`Émeraude 2 devrait correspondre à une seule équipe, trouvé : ${miennes.length}.`);
  }
  const monId = miennes[0].id;

  const journees = brut.journees.map((j) => ({
    number: Number(j.journee_numero),
    startDate: j.date_debut,
    endDate: j.date_fin,
  }));
  const journeeParNumero = new Map(journees.map((j) => [j.number, j]));

  // --- Matchs. On identifie un match par ext_rencontreId : l'autre numéro (id)
  // semble changer quand la fédération modifie le match.
  const matches = brut.rencontres.map((r) => {
    const homeId = idEquipe(r.equipe1Id);
    const awayId = idEquipe(r.equipe2Id);
    const domicile = equipeParId.get(homeId);
    const exterieur = equipeParId.get(awayId);
    if (!domicile || !exterieur) throw new Error(`Match ${r.ext_rencontreId} : équipe absente du classement.`);
    const journee = journeeParNumero.get(Number(r.journeeNumero));
    if (!journee) throw new Error(`Match ${r.ext_rencontreId} : journée ${r.journeeNumero} inconnue.`);

    const kickoff = r.date ? new Date(r.date) : null;
    if (kickoff && Number.isNaN(kickoff.getTime())) {
      throw new Error(`Match ${r.ext_rencontreId} : date illisible (${r.date}).`);
    }
    const { type, outcome } = lireResultat(r.equipe1Score, r.equipe2Score);
    const status = lireStatut(type, kickoff, maintenant);
    const nom = `J${journee.number} ${domicile.name} – ${exterieur.name}`;

    if (type === 'unknown') alertes.push(`${nom} : score incompris (${r.equipe1Score} / ${r.equipe2Score}), à vérifier.`);
    if (type === 'double') alertes.push(`${nom} : les deux équipes perdent, match considéré comme annulé.`);
    if (type === 'normal' && kickoff && maintenant < kickoff) alertes.push(`${nom} : score présent avant la date prévue.`);
    if (type === null && status === 'awaiting' && maintenant - kickoff > 7 * JOUR) {
      alertes.push(`${nom} : toujours pas de résultat plus de 7 jours après la date prévue (reporté ?).`);
    }
    // 0-0 est impossible au hand : c'est une saisie incomplète.
    if (type === 'normal' && Number(r.equipe1Score) + Number(r.equipe2Score) === 0) {
      alertes.push(`${nom} : score 0-0 suspect, à vérifier.`);
    }

    return {
      id: r.ext_rencontreId,
      journee: journee.number,
      kickoff: kickoff ? kickoff.toISOString() : null,
      homeId,
      awayId,
      home: domicile.name,
      away: exterieur.name,
      status,
      homeScore: entierOuNull(r.equipe1Score),
      awayScore: entierOuNull(r.equipe2Score),
      homeHalfTime: entierOuNull(r.equipe1ScoreMT),
      awayHalfTime: entierOuNull(r.equipe2ScoreMT),
      outcome: status === 'finished' ? outcome : null,
      resultType: type,
      excluded: homeId === monId || awayId === monId,
      rescheduled: estDecale(kickoff, journee),
      source: 'ffhb',
    };
  });
  matches.sort(
    (a, b) =>
      a.journee - b.journee ||
      (a.kickoff ?? '9').localeCompare(b.kickoff ?? '9') ||
      a.id.localeCompare(b.id),
  );

  const standings = brut.classements
    .map((c) => ({
      place: Number(c.place),
      teamId: idEquipe(c.equipeId),
      team: nommer(c.equipe_libelle).name,
      points: Number(c.point),
      played: Number(c.joue),
      won: Number(c.gagne),
      drawn: Number(c.nul),
      lost: Number(c.perdu),
      goalsFor: Number(c.butPlus),
      goalsAgainst: Number(c.butMoins),
      diff: Number(c.diff),
    }))
    .sort((a, b) => a.place - b.place);

  verifierStructure({ teams, journees, matches });
  alertes.push(...comparerAuClassement(matches, standings));

  return {
    pool: { id: brut.poule.ext_pouleId, name: brut.poule.libelle },
    myTeamId: monId,
    teams: teams.sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    journees,
    matches,
    standings,
    warnings: alertes,
  };
}

/** Arrête tout si le calendrier est incomplet : mieux vaut garder les anciennes données. */
export function verifierStructure({ teams, journees, matches }) {
  const n = teams.length;
  if (n < 2 || journees.length === 0) throw new Error('Calendrier FFHB vide.');
  if (new Set(matches.map((m) => m.id)).size !== matches.length) {
    throw new Error('Un même match apparaît deux fois dans le calendrier FFHB.');
  }
  if (matches.length !== n * (n - 1)) {
    throw new Error(`Calendrier incomplet : ${matches.length} matchs lus, ${n * (n - 1)} attendus.`);
  }
  // Aller-retour : chaque paire d'équipes joue deux fois. On ne vérifie pas qui reçoit,
  // car après un forfait la fédération peut inverser le match retour.
  const paires = Map.groupBy(matches, (m) => [m.homeId, m.awayId].sort().join('-'));
  if (matches.some((m) => m.homeId === m.awayId) || [...paires.values()].some((l) => l.length !== 2)) {
    throw new Error('Calendrier incohérent : deux équipes ne se rencontrent pas exactement deux fois.');
  }
}

/** Recompte victoires, nuls et défaites, et signale tout écart avec le classement FFHB. */
export function comparerAuClassement(matches, standings) {
  const bilan = new Map(standings.map((s) => [s.teamId, { won: 0, drawn: 0, lost: 0 }]));
  for (const m of matches) {
    if (!m.outcome) continue;
    const dom = bilan.get(m.homeId);
    const ext = bilan.get(m.awayId);
    if (m.outcome === 'N') { dom.drawn++; ext.drawn++; }
    else if (m.outcome === '1') { dom.won++; ext.lost++; }
    else { dom.lost++; ext.won++; }
  }
  return standings
    .filter((s) => {
      const b = bilan.get(s.teamId);
      return b.won !== s.won || b.drawn !== s.drawn || b.lost !== s.lost;
    })
    .map((s) => {
      const b = bilan.get(s.teamId);
      return `${s.team} : bilan recalculé ${b.won}V ${b.drawn}N ${b.lost}D, classement FFHB ${s.won}V ${s.drawn}N ${s.lost}D.`;
    });
}
