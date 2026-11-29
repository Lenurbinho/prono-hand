// Points des joueurs et classements. Aucun accès réseau.

/** Arrondi de 10 × cote, sans surprise de virgule (1,15 donne 12). */
export const pointsDeLaCote = (cote) => Math.round(Math.round(cote * 100) / 10);

/** Ligne d'historique d'un joueur pour un match terminé. */
export function evaluer(match, choix, avecBonus) {
  const juste = choix === match.outcome;
  const cote = match.frozenOdds?.[choix] ?? 0;
  return {
    journee: match.journee,
    home: match.home ?? null,
    away: match.away ?? null,
    homeScore: match.homeScore ?? null,
    awayScore: match.awayScore ?? null,
    choice: choix,
    outcome: match.outcome,
    odds: cote,
    bonus: avecBonus,
    correct: juste,
    points: juste ? pointsDeLaCote(cote) * (avecBonus ? 3 : 1) : 0,
  };
}

/** Classement avec ex æquo : 1, 2, 2, 4. */
function classer(lignes) {
  lignes.sort((a, b) => b.points - a.points || b.correct - a.correct || a.pseudo.localeCompare(b.pseudo, 'fr'));
  return lignes.map((l, i) => {
    const premier = lignes.findIndex((x) => x.points === l.points && x.correct === l.correct);
    return { ...l, rank: Math.min(premier, i) + 1 };
  });
}

const totaliser = (uid, pseudo, entrees) => ({
  uid,
  pseudo,
  points: entrees.reduce((s, e) => s + e.points, 0),
  correct: entrees.filter((e) => e.correct).length,
  played: entrees.length,
});

/**
 * @param joueurs   [{ uid, pseudo, status }]
 * @param historique Map uid -> { matchId: ligne }
 */
export function classements(joueurs, historique, numeros) {
  const valides = joueurs.filter((j) => j.status === 'approved');
  const entrees = (uid) => Object.values(historique.get(uid) ?? {});
  const general = classer(valides.map((j) => totaliser(j.uid, j.pseudo, entrees(j.uid))));
  const parJournee = new Map(
    numeros.map((n) => [
      n,
      classer(
        valides
          .map((j) => totaliser(j.uid, j.pseudo, entrees(j.uid).filter((e) => e.journee === n)))
          .filter((l) => l.played > 0),
      ),
    ]),
  );
  return { general, parJournee };
}
