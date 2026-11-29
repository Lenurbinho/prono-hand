// Notes de force (type Elo) et cotes 1 / N / 2. Aucun accès réseau.

export const REGLAGES = {
  noteDepart: 1500,
  vitesse: 60, // de combien une note bouge par match
  avantageDomicile: 50,
  ecartMax: 12, // au-delà, l'écart de buts ne compte plus
  poidsForme: 40, // effet maximal (en points de note) des 3 derniers matchs
  nulAttendu: 0.07,
  poidsNulAttendu: 60, // nombre de matchs « fictifs » : évite de surréagir à peu de nuls
  coteMin: 1.1,
  coteMax: 5,
  resserrement: 0.8, // 1 = cotes brutes ; plus petit = écarts réduits entre favori et outsider
};

const borner = (v, min, max) => Math.min(max, Math.max(min, v));

export const chances = (ecartNotes) => 1 / (1 + 10 ** (-ecartNotes / 400));

/** Effet de l'écart de buts : 1 pour une victoire d'un but, environ 2,2 au plafond. */
export function effetEcart(match, r = REGLAGES) {
  if (match.resultType !== 'normal') return 1; // forfait, pénalité : pas de vrai score
  const ecart = Math.abs(match.homeScore - match.awayScore);
  return 1 + 0.5 * Math.log(Math.max(1, Math.min(ecart, r.ecartMax)));
}

/** Rejoue tous les matchs terminés, dans l'ordre, et renvoie les notes de chaque équipe. */
export function calculerNotes(idsEquipes, matchs, r = REGLAGES) {
  const equipes = new Map(idsEquipes.map((id) => [id, { rating: r.noteDepart, ecarts: [], resultats: [] }]));
  const joues = matchs
    .filter((m) => m.outcome)
    .sort((a, b) => (a.kickoff ?? '').localeCompare(b.kickoff ?? '') || a.id.localeCompare(b.id));

  for (const m of joues) {
    const dom = equipes.get(m.homeId);
    const ext = equipes.get(m.awayId);
    const attendu = chances(dom.rating + r.avantageDomicile - ext.rating);
    const reel = { 1: 1, N: 0.5, 2: 0 }[m.outcome];
    const mouvement = r.vitesse * effetEcart(m, r) * (reel - attendu);
    dom.rating += mouvement;
    ext.rating -= mouvement;
    dom.ecarts.push(reel - attendu);
    ext.ecarts.push(attendu - reel);
    dom.resultats.push({ 1: 'V', N: 'N', 2: 'D' }[m.outcome]);
    ext.resultats.push({ 1: 'D', N: 'N', 2: 'V' }[m.outcome]);
  }

  const nuls = joues.filter((m) => m.outcome === 'N').length;
  const tauxNul = borner(
    (nuls + r.nulAttendu * r.poidsNulAttendu) / (joues.length + r.poidsNulAttendu), 0.05, 0.1,
  );
  const notes = new Map();
  for (const [id, e] of equipes) {
    const derniers = e.ecarts.slice(-3);
    const moyenne = derniers.length ? derniers.reduce((a, b) => a + b, 0) / 3 : 0;
    notes.set(id, {
      rating: Math.round(e.rating),
      form: Math.round(moyenne * r.poidsForme),
      lastResults: e.resultats.slice(-5),
    });
  }
  return { notes, tauxNul };
}

/** Probabilités d'un match à partir des notes des deux équipes. */
export function probabilites(dom, ext, tauxNul, r = REGLAGES) {
  const ecart = dom.rating + dom.form + r.avantageDomicile - ext.rating - ext.form;
  const p = chances(ecart * r.resserrement);
  // Le nul est plus probable entre équipes proches que sur un match déséquilibré.
  const nul = tauxNul * 2 * Math.sqrt(p * (1 - p));
  return { 1: p * (1 - nul), N: nul, 2: (1 - p) * (1 - nul) };
}

export function enCote(probabilite, r = REGLAGES) {
  return Math.round(Math.round(borner(1 / probabilite, r.coteMin, r.coteMax) * 20) * 5) / 100;
}

export function calculerCotes(dom, ext, tauxNul, r = REGLAGES) {
  const p = probabilites(dom, ext, tauxNul, r);
  return { 1: enCote(p[1], r), N: enCote(p.N, r), 2: enCote(p[2], r) };
}
