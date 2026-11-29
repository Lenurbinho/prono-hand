// Fabrique un résumé lisible sur téléphone (data/resume.md).

const JOUR_HEURE = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
});

const dateLisible = (iso) => (iso ? JOUR_HEURE.format(new Date(iso)) : 'date à fixer');

function resultat(m) {
  if (m.resultType === 'forfeit' || m.resultType === 'penalty') {
    const gagnant = m.outcome === '1' ? m.home : m.away;
    return `${gagnant} gagne (${m.resultType === 'forfeit' ? 'forfait' : 'pénalité'})`;
  }
  if (m.status === 'finished') return `**${m.homeScore} – ${m.awayScore}**`;
  return { live: 'en cours', awaiting: 'résultat attendu', cancelled: 'annulé' }[m.status] ?? 'à jouer';
}

export function ecrireResume(d) {
  const L = ['# Championnat : résumé', '', `${d.pool.name}. Récupéré le ${dateLisible(d.fetchedAt)}.`, ''];
  L.push('⭐ = match d’Émeraude 2 (pas de prono). 🔁 = match déplacé hors de son week-end.', '');
  L.push('## Alertes', '', ...(d.warnings.length ? d.warnings.map((w) => `- ${w}`) : ['Aucune.']), '');
  L.push('## Classement', '', '| | Équipe | Pts | J | V | N | D | Diff |', '|--:|---|--:|--:|--:|--:|--:|--:|');
  for (const s of d.standings) {
    L.push(`| ${s.place} | ${s.team} | ${s.points} | ${s.played} | ${s.won} | ${s.drawn} | ${s.lost} | ${s.diff} |`);
  }
  for (const j of d.journees) {
    L.push('', `## Journée ${j.number}`, '', '| Quand | Match | Résultat |', '|---|---|---|');
    for (const m of d.matches.filter((x) => x.journee === j.number)) {
      const marques = `${m.excluded ? ' ⭐' : ''}${m.rescheduled ? ' 🔁' : ''}`;
      L.push(`| ${dateLisible(m.kickoff)} | ${m.home} – ${m.away}${marques} | ${resultat(m)} |`);
    }
  }
  return `${L.join('\n')}\n`;
}
