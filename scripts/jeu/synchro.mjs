// Lit et écrit dans Firebase. N'écrit que ce qui a changé (l'offre gratuite est limitée).

import { isDeepStrictEqual } from 'node:util';
import { Timestamp } from 'firebase-admin/firestore';
import { cleDePoints, preparer } from './matchs.mjs';
import { classements, evaluer } from './points.mjs';

const CHAMPS_DATE = ['kickoff', 'ffhbKickoff', 'lockAt'];
const CHAMPS_MATCH = [
  'journee', 'kickoff', 'ffhbKickoff', 'homeId', 'awayId', 'home', 'away', 'status',
  'homeScore', 'awayScore', 'homeHalfTime', 'awayHalfTime', 'outcome', 'resultType',
  'excluded', 'rescheduled', 'source', 'lockAt', 'odds', 'frozenOdds', 'settledKey',
];

const depuisBase = (doc) => {
  const d = doc.data();
  for (const c of CHAMPS_DATE) if (d[c] instanceof Timestamp) d[c] = d[c].toDate().toISOString();
  return d;
};
const versBase = (donnees) => {
  const d = { ...donnees };
  for (const c of CHAMPS_DATE) if (typeof d[c] === 'string') d[c] = Timestamp.fromDate(new Date(d[c]));
  return d;
};

/** Regroupe les écritures et ne garde que les vrais changements. */
class Ecritures {
  constructor(db) {
    this.db = db;
    this.lot = [];
    this.total = 0;
  }

  /** ancien : { data, version } lu dans la base, ou undefined si le document n'existe pas. */
  poser(chemin, champs, ancien) {
    if (!ancien) {
      this.lot.push((b) => b.set(this.db.doc(chemin), versBase(champs), { merge: true }));
      return;
    }
    const change = Object.fromEntries(
      Object.entries(champs).filter(([c, v]) => !isDeepStrictEqual(v, ancien.data[c])),
    );
    if (!Object.keys(change).length) return;
    // La version protège contre une correction de l'admin faite au même instant.
    this.lot.push((b) => b.update(this.db.doc(chemin), versBase(change), { lastUpdateTime: ancien.version }));
  }

  supprimer(chemin) {
    this.lot.push((b) => b.delete(this.db.doc(chemin)));
  }

  async envoyer() {
    while (this.lot.length) {
      const paquet = this.lot.splice(0, 400);
      const b = this.db.batch();
      for (const action of paquet) action(b);
      await b.commit();
      this.total += paquet.length;
    }
  }
}

async function lireCollection(db, nom) {
  const { docs } = await db.collection(nom).get();
  return new Map(docs.map((d) => [d.id, { data: depuisBase(d), version: d.updateTime }]));
}

/** Ajoute, corrige ou retire les points des matchs dont le résultat a changé. */
async function attribuer(db, aTraiter, histo, ecrire) {
  if (!aTraiter.length) return;
  const bonus = new Map((await db.collection('bonuses').get()).docs.map((d) => [d.id, d.data().matchId]));

  for (const m of aTraiter) {
    for (const entrees of histo.values()) delete entrees[m.id];
    const cle = cleDePoints(m);
    if (cle === 'cancelled') {
      // Match annulé : aucun point, et le bonus posé dessus est rendu.
      for (const [uid, matchId] of bonus) if (matchId === m.id) ecrire.supprimer(`bonuses/${uid}`);
    } else if (cle) {
      const { docs } = await db.collection(`matches/${m.id}/predictions`).get();
      for (const d of docs) {
        if (!histo.has(d.id)) histo.set(d.id, {});
        histo.get(d.id)[m.id] = evaluer(m, d.data().choice, bonus.get(d.id) === m.id);
      }
    }
    m.settledKey = cle;
  }
}

export async function synchroniser(db, donnees, maintenant = new Date()) {
  const [matches, teams, journees, users, history, standings] = await Promise.all(
    ['matches', 'teams', 'journees', 'users', 'history', 'standings'].map((c) => lireCollection(db, c)),
  );
  const donneesDe = (collection) => new Map([...collection].map(([id, d]) => [id, { id, ...d.data }]));
  const etat = { matches: donneesDe(matches), teams: donneesDe(teams), journees: donneesDe(journees) };

  const p = preparer(donnees, etat, maintenant);
  const ecrire = new Ecritures(db);

  // 1. Points. L'historique est écrit avant la clé du match : si tout s'arrête
  // au milieu, le passage suivant refait simplement le calcul.
  const histo = new Map([...history].map(([uid, d]) => [uid, structuredClone(d.data.matches ?? {})]));
  const aTraiter = p.matchs.filter((m) => cleDePoints(m) !== m.settledKey);
  await attribuer(db, aTraiter, histo, ecrire);
  for (const [uid, entrees] of histo) ecrire.poser(`history/${uid}`, { matches: entrees }, history.get(uid));
  await ecrire.envoyer();

  // 2. Classements des joueurs.
  const joueurs = [...users].map(([uid, d]) => ({ uid, ...d.data }));
  const { general, parJournee } = classements(joueurs, histo, p.journees.map((j) => j.number));
  ecrire.poser('standings/players', { ranking: general }, standings.get('players'));
  for (const l of general) ecrire.poser(`users/${l.uid}`, { totalPoints: l.points }, users.get(l.uid));

  // 3. Championnat.
  for (const m of p.matchs) {
    const champs = Object.fromEntries(CHAMPS_MATCH.map((c) => [c, m[c] ?? null]));
    ecrire.poser(`matches/${m.id}`, champs, matches.get(m.id));
  }
  for (const { id, ...e } of p.equipes) ecrire.poser(`teams/${id}`, e, teams.get(id));
  for (const j of p.journees) {
    const id = String(j.number);
    ecrire.poser(`journees/${id}`, { ...j, ranking: parJournee.get(j.number) }, journees.get(id));
  }
  if (donnees) ecrire.poser('standings/current', { table: donnees.standings }, standings.get('current'));
  await ecrire.envoyer();

  return { ecritures: ecrire.total, matchsTraites: aTraiter.length, matchs: p.matchs, equipes: p.equipes };
}
