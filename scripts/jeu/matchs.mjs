// Prépare l'état des matchs : fusion FFHB / corrections de l'admin, verrouillage, cotes.
// Aucun accès réseau. Toutes les dates sont des textes ISO (ou null).

import { calculerCotes, calculerNotes } from './cotes.mjs';
import { estDecale } from '../ffhb/transformer.mjs';

const JOUR = 86_400_000;

/** Minuit à Paris le jour donné (« 2027-01-09 »), en ISO. */
export function minuitParis(jour) {
  const utc = new Date(`${jour}T00:00:00Z`);
  const heureParis = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).format(utc),
  );
  return new Date(utc.getTime() - heureParis * 3_600_000).toISOString();
}

/**
 * Garde la correction de l'admin, sauf si la FFHB apporte du neuf :
 * un résultat que l'admin n'avait pas, ou une nouvelle date pour un match reporté.
 */
export function fusionner(ancien, ffhb) {
  const neuf = { ...ffhb, ffhbKickoff: ffhb.kickoff };
  if (ancien?.source !== 'manual') return neuf;

  const resultatNeuf = ffhb.outcome && !ancien.outcome && ancien.status !== 'cancelled';
  const dateNeuve =
    ancien.status === 'postponed' && ffhb.kickoff && ffhb.kickoff !== ancien.ffhbKickoff;
  if (resultatNeuf || dateNeuve) return neuf;

  // Un changement de date FFHB sans report est noté mais n'écrase pas l'admin.
  const garde = {};
  for (const champ of ['kickoff', 'status', 'homeScore', 'awayScore', 'outcome', 'resultType', 'source']) {
    garde[champ] = ancien[champ] ?? null;
  }
  return { ...neuf, ...garde };
}

/** Heure de verrouillage « théorique » de chaque match d'une journée. */
export function verrousTheoriques(matchs, journee, maintenant, finSaison) {
  const iso = maintenant.toISOString();
  const reguliers = matchs.filter(
    (m) => !m.excluded && m.kickoff && !m.rescheduled && !['postponed', 'cancelled'].includes(m.status),
  );
  const premier = reguliers.map((m) => m.kickoff).sort()[0] ?? null;
  const defaut = premier ?? minuitParis(journee.startDate);

  const verrous = new Map();
  for (const m of matchs) {
    if (m.status === 'postponed') {
      // Reporté sans nouvelle date : ouvert jusqu'à ce qu'on la connaisse.
      verrous.set(m.id, m.kickoff && m.kickoff > iso ? m.kickoff : finSaison);
    } else if (m.excluded || m.rescheduled) {
      verrous.set(m.id, m.kickoff ?? defaut);
    } else {
      verrous.set(m.id, defaut);
    }
  }
  return { verrous, verrouJournee: defaut };
}

/** Verrou définitif : une fois passé, il ne bouge plus, sauf vrai report. */
export function verrouFinal(m, ancienVerrou, theorique, maintenant) {
  const iso = maintenant.toISOString();
  if (ancienVerrou && ancienVerrou <= iso) {
    const rouvert =
      !m.outcome && (m.rescheduled || m.status === 'postponed') && m.status !== 'cancelled' && theorique > iso;
    return rouvert ? theorique : ancienVerrou;
  }
  // Déjà joué alors que le verrou est dans le futur : on ferme tout de suite.
  if (m.status === 'finished' && theorique > iso) return iso;
  return theorique;
}

/** Identifie le résultat qui a servi à donner les points. Change = points à refaire. */
export function cleDePoints(m) {
  if (m.excluded) return null;
  if (m.status === 'cancelled') return 'cancelled';
  if (m.status !== 'finished' || !m.outcome) return null;
  return `${m.outcome}@${m.frozenOdds ? m.frozenOdds[m.outcome] : 0}@${m.homeScore}-${m.awayScore}`;
}

/**
 * @param donnees  résultat de la récupération FFHB, ou null si elle a échoué
 * @param etat     { matches: Map, teams: Map, journees: Map } lus dans Firebase
 */
export function preparer(donnees, etat, maintenant) {
  const bruts = donnees ? donnees.matches : [...etat.matches.values()];
  const journees = donnees ? donnees.journees : [...etat.journees.values()];
  const equipes = donnees ? donnees.teams : [...etat.teams.values()];
  if (!bruts.length || !journees.length || !equipes.length) {
    throw new Error('Aucune donnée disponible, ni sur le site FFHB ni dans Firebase.');
  }
  const parNumero = new Map(journees.map((j) => [j.number, j]));
  const finSaison = new Date(
    Math.max(...journees.map((j) => Date.parse(j.endDate))) + 30 * JOUR,
  ).toISOString();

  const matchs = bruts.map((b) => {
    const m = donnees ? fusionner(etat.matches.get(b.id), b) : { ...b };
    return { ...m, rescheduled: estDecale(m.kickoff, parNumero.get(m.journee)) };
  });

  const { notes, tauxNul } = calculerNotes(equipes.map((e) => e.id), matchs);
  const iso = maintenant.toISOString();
  const verrouParJournee = new Map();

  for (const j of journees) {
    const liste = matchs.filter((m) => m.journee === j.number);
    const { verrous, verrouJournee } = verrousTheoriques(liste, j, maintenant, finSaison);
    for (const m of liste) {
      const ancien = etat.matches.get(m.id);
      m.lockAt = verrouFinal(m, ancien?.lockAt, verrous.get(m.id), maintenant);
      if (m.excluded) {
        m.odds = null;
        m.frozenOdds = null;
      } else if (m.lockAt <= iso) {
        // Verrouillé : la dernière cote affichée devient définitive.
        m.odds = ancien?.odds ?? null;
        m.frozenOdds = ancien?.frozenOdds ?? ancien?.odds ?? null;
      } else {
        m.odds = calculerCotes(notes.get(m.homeId), notes.get(m.awayId), tauxNul);
        m.frozenOdds = null;
      }
      m.settledKey = ancien?.settledKey ?? null;
    }
    verrouParJournee.set(j.number, liste.some((m) => !m.excluded) ? verrouJournee : null);
  }

  return {
    matchs,
    equipes: equipes.map((e) => ({ ...e, ...notes.get(e.id) })),
    journees: journees.map((j) => ({
      number: j.number, startDate: j.startDate, endDate: j.endDate, lockAt: verrouParJournee.get(j.number),
    })),
    tauxNul,
  };
}
