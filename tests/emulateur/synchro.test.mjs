// Joue une saison miniature sur un Firebase simulé (npm run test:regles).
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { synchroniser } from '../../scripts/jeu/synchro.mjs';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('À lancer sur l’émulateur uniquement.');
const PROJET = 'demo-synchro';
const db = getFirestore(initializeApp({ projectId: PROJET }));

const lundi = new Date('2026-11-30T12:00:00Z');
const dimanche = new Date('2026-12-06T22:00:00Z');
const base = (id, homeId, awayId, kickoff, plus = {}) => ({
  id, journee: 9, kickoff, homeId, awayId, home: homeId, away: awayId, status: 'scheduled',
  homeScore: null, awayScore: null, homeHalfTime: null, awayHalfTime: null, outcome: null,
  resultType: null, excluded: false, rescheduled: false, source: 'ffhb', ...plus,
});
const ffhb = (...modifs) => ({
  teams: ['A', 'B', 'C', 'D', 'E', 'F'].map((id) => ({ id, name: id, isMyTeam: id === 'E' })),
  journees: [{ number: 9, startDate: '2026-12-05', endDate: '2026-12-06' }],
  matches: [
    base('m1', 'A', 'B', '2026-12-05T19:00:00.000Z', modifs[0]),
    base('m2', 'C', 'D', '2026-12-05T20:00:00.000Z', modifs[1]),
    base('em', 'E', 'F', '2026-12-05T18:00:00.000Z', { excluded: true }),
  ],
  standings: [{ place: 1, team: 'A' }],
  warnings: [],
});
const fini = (outcome, homeScore, awayScore) => ({ status: 'finished', resultType: 'normal', outcome, homeScore, awayScore });
const lire = async (chemin) => (await db.doc(chemin).get()).data();

before(async () => {
  await fetch(
    `http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJET}/databases/(default)/documents`,
    { method: 'DELETE' },
  );
  for (const u of ['ana', 'bob']) {
    await db.doc(`users/${u}`).set({ pseudo: u, status: 'approved', totalPoints: 0, mustChangePassword: false });
  }
});

test('première synchro, puis rien à réécrire', async () => {
  const un = await synchroniser(db, ffhb(), lundi);
  assert.ok(un.ecritures > 10);
  assert.equal((await lire('matches/m2')).lockAt.toDate().toISOString(), '2026-12-05T19:00:00.000Z');
  assert.equal((await lire('matches/em')).odds, null);
  const deux = await synchroniser(db, ffhb(), lundi);
  assert.equal(deux.ecritures, 0);
});

test('points, bonus et classement après les matchs', async () => {
  await db.doc('matches/m1/predictions/ana').set({ choice: '1' });
  await db.doc('matches/m2/predictions/ana').set({ choice: '1' });
  await db.doc('matches/m1/predictions/bob').set({ choice: '2' });
  await db.doc('bonuses/ana').set({ matchId: 'm1' });
  await db.doc('bonuses/bob').set({ matchId: 'm1' });

  await synchroniser(db, ffhb(fini('1', 30, 20), fini('2', 20, 25)), dimanche);
  const cote = (await lire('matches/m1')).frozenOdds[1];
  const attendu = Math.round(Math.round(cote * 100) / 10) * 3;
  assert.equal((await lire('users/ana')).totalPoints, attendu);
  assert.equal((await lire('users/bob')).totalPoints, 0);
  const { ranking } = await lire('standings/players');
  assert.deepEqual(ranking.map((l) => [l.uid, l.rank, l.correct, l.played]), [['ana', 1, 1, 2], ['bob', 2, 0, 1]]);
  assert.equal((await lire('journees/9')).ranking[0].points, attendu);
  assert.equal((await synchroniser(db, ffhb(fini('1', 30, 20), fini('2', 20, 25)), dimanche)).ecritures, 0);
});

test('correction de l’admin : les points sont refaits', async () => {
  await db.doc('matches/m1').update({ outcome: '2', homeScore: 20, awayScore: 30, source: 'manual' });
  await synchroniser(db, ffhb(fini('1', 30, 20), fini('2', 20, 25)), dimanche);
  assert.equal((await lire('users/ana')).totalPoints, 0);
  assert.ok((await lire('users/bob')).totalPoints > 0);
});

test('site FFHB en panne : la correction compte quand même', async () => {
  await db.doc('matches/m1').update({ outcome: '1', homeScore: 30, awayScore: 20 });
  await synchroniser(db, null, dimanche);
  assert.ok((await lire('users/ana')).totalPoints > 0);
  assert.equal((await lire('users/bob')).totalPoints, 0);
});

test('match annulé : points retirés et bonus rendu', async () => {
  await db.doc('matches/m1').update({ status: 'cancelled', outcome: null });
  await synchroniser(db, ffhb(fini('1', 30, 20), fini('2', 20, 25)), dimanche);
  assert.equal((await lire('users/ana')).totalPoints, 0);
  assert.equal(await lire('bonuses/ana'), undefined);
  assert.equal((await lire('history/ana')).matches.m1, undefined);
  assert.equal((await synchroniser(db, ffhb(fini('1', 30, 20), fini('2', 20, 25)), dimanche)).ecritures, 0);
});
