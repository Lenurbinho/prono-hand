import test from 'node:test';
import assert from 'node:assert/strict';
import { calculerCotes, calculerNotes, enCote, probabilites } from '../scripts/jeu/cotes.mjs';
import { cleDePoints, fusionner, minuitParis, preparer, verrouFinal, verrousTheoriques } from '../scripts/jeu/matchs.mjs';
import { classements, evaluer, mouvements, pointsDeLaCote } from '../scripts/jeu/points.mjs';

const joue = (id, homeId, awayId, outcome, homeScore, awayScore, kickoff) =>
  ({ id, homeId, awayId, outcome, homeScore, awayScore, kickoff, resultType: 'normal' });

test('cotes : bornées entre 1,10 et 5,00, au pas de 0,05', () => {
  assert.equal(enCote(0.99), 1.1);
  assert.equal(enCote(0.01), 5);
  assert.equal(enCote(0.7), 1.45);
  for (let p = 0.02; p < 1; p += 0.01) assert.ok(Number.isInteger(Math.round(enCote(p) * 1e6) / 5e4));
});

test('probabilités : total 1, favori à domicile entre égaux, nul rare', () => {
  const e = { rating: 1500, form: 0 };
  const p = probabilites(e, e, 0.07);
  assert.ok(Math.abs(p[1] + p.N + p[2] - 1) < 1e-9);
  assert.ok(p[1] > p[2]);
  assert.ok(Math.abs(p.N - 0.07) < 0.005);
  const ecrase = probabilites({ rating: 2300, form: 0 }, e, 0.07);
  assert.ok(ecrase.N < 0.03 && ecrase[2] > 0);
});

test('notes : le vainqueur monte, un large écart compte plus, mais plafonné', () => {
  const note = (a, b) => calculerNotes(['A', 'B'], [joue('1', 'A', 'B', '1', a, b, '2026-09-12')]).notes.get('A').rating;
  assert.ok(note(30, 29) > 1500);
  assert.ok(note(40, 30) > note(30, 29));
  assert.equal(note(50, 20), note(42, 30));
});

test('notes : ordre chronologique et résultats récents', () => {
  const { notes } = calculerNotes(['A', 'B'], [
    joue('2', 'B', 'A', '1', 30, 20, '2026-09-19'),
    joue('1', 'A', 'B', '1', 30, 20, '2026-09-12'),
  ]);
  assert.deepEqual(notes.get('A').lastResults, ['V', 'D']);
});

test('points : 10 × cote arrondi, bonus ×3', () => {
  assert.equal(pointsDeLaCote(1.4), 14);
  assert.equal(pointsDeLaCote(1.15), 12);
  assert.equal(pointsDeLaCote(6), 60);
  const m = { journee: 9, outcome: '2', frozenOdds: { 1: 1.4, N: 6, 2: 4.15 } };
  assert.equal(evaluer(m, '2', false).points, 42);
  assert.equal(evaluer(m, '2', true).points, 126);
  assert.equal(evaluer(m, '1', true).points, 0);
});

test('classement : ex æquo, joueurs validés seulement', () => {
  const joueurs = ['a', 'b', 'c', 'd'].map((uid) => ({ uid, pseudo: uid, status: 'approved' }));
  joueurs.push({ uid: 'x', pseudo: 'x', status: 'refused' });
  const ligne = (points, journee = 9) => ({ m: { points, journee, correct: points > 0 } });
  const h = new Map([['a', ligne(10)], ['b', ligne(20)], ['c', ligne(20)], ['x', ligne(99)]]);
  const { general, parJournee } = classements(joueurs, h, [9, 10]);
  assert.deepEqual(general.map((l) => [l.uid, l.rank]), [['b', 1], ['c', 1], ['a', 3], ['d', 4]]);
  assert.equal(parJournee.get(9).length, 3);
  assert.equal(parJournee.get(10).length, 0);
});

test('mouvements au classement après la dernière journée', () => {
  const l = (uid, points, rank) => ({ uid, pseudo: uid, points, correct: 0, rank });
  const general = [l('a', 50, 1), l('b', 40, 2), l('c', 30, 3)];
  assert.equal(mouvements(general, [{ ranking: [l('a', 50, 1)] }]).size, 0);
  const m = mouvements(general, [{ ranking: [l('b', 40, 1)] }, { ranking: [l('a', 50, 1)] }, { ranking: [] }]);
  assert.deepEqual([...m], [['a', 2], ['b', -1], ['c', -1]]);
});

test('minuit à Paris, hiver et été', () => {
  assert.equal(minuitParis('2027-01-09'), '2027-01-08T23:00:00.000Z');
  assert.equal(minuitParis('2027-04-17'), '2027-04-16T22:00:00.000Z');
});

const J9 = { number: 9, startDate: '2026-12-05', endDate: '2026-12-06' };
const LUNDI = new Date('2026-11-30T12:00:00Z');
const FIN = '2027-06-22T00:00:00.000Z';
const prevu = (id, kickoff, plus = {}) => ({
  id, journee: 9, kickoff, status: 'scheduled', outcome: null, excluded: false, rescheduled: false, ...plus,
});

test('verrou : premier match à pronostiquer, Émeraude ignorée, sans heure avec les autres', () => {
  const { verrous, verrouJournee } = verrousTheoriques([
    prevu('em', '2026-12-05T18:00:00.000Z', { excluded: true }),
    prevu('a', '2026-12-05T19:00:00.000Z'),
    prevu('b', '2026-12-05T20:30:00.000Z'),
    prevu('c', null),
  ], J9, FIN);
  assert.equal(verrouJournee, '2026-12-05T19:00:00.000Z');
  for (const id of ['a', 'b', 'c']) assert.equal(verrous.get(id), verrouJournee);
});

test('verrou : match déplacé ou reporté à part, aucune heure connue = minuit', () => {
  const { verrous } = verrousTheoriques([
    prevu('a', '2026-12-05T19:00:00.000Z'),
    prevu('tot', '2026-12-01T19:00:00.000Z', { rescheduled: true }),
    prevu('rep', '2026-12-05T18:00:00.000Z', { status: 'postponed', kickoff: null }),
    prevu('rep2', '2027-01-20T19:00:00.000Z', { status: 'postponed' }),
    prevu('passe', '2026-11-20T19:00:00.000Z', { status: 'postponed' }),
  ], J9, FIN);
  assert.equal(verrous.get('a'), '2026-12-05T19:00:00.000Z');
  assert.equal(verrous.get('tot'), '2026-12-01T19:00:00.000Z');
  assert.equal(verrous.get('rep'), FIN);
  assert.equal(verrous.get('rep2'), '2027-01-20T19:00:00.000Z');
  assert.equal(verrous.get('passe'), '2026-11-20T19:00:00.000Z'); // ne se rouvre pas
  assert.equal(verrousTheoriques([prevu('x', null)], J9, FIN).verrouJournee, '2026-12-04T23:00:00.000Z');
});

test('verrou passé : ne rouvre que pour un vrai report', () => {
  const passe = '2026-11-28T17:30:00.000Z';
  const futur = '2026-12-05T19:00:00.000Z';
  assert.equal(verrouFinal(prevu('a', futur), passe, futur, LUNDI), passe);
  assert.equal(verrouFinal(prevu('a', futur, { rescheduled: true }), passe, futur, LUNDI), futur);
  assert.equal(verrouFinal(prevu('a', futur, { rescheduled: true, outcome: '1', status: 'finished' }), passe, futur, LUNDI), passe);
  assert.equal(verrouFinal(prevu('a', futur, { status: 'cancelled', rescheduled: true }), passe, futur, LUNDI), passe);
  assert.equal(verrouFinal(prevu('a', futur, { status: 'finished', outcome: '1' }), null, futur, LUNDI), LUNDI.toISOString());
});

test('correction admin : gardée, sauf résultat FFHB nouveau ou nouvelle date après report', () => {
  const ffhb = prevu('a', '2026-12-05T19:00:00.000Z', { source: 'ffhb' });
  const manuel = { ...ffhb, source: 'manual', ffhbKickoff: ffhb.kickoff };
  const avecScore = { ...ffhb, status: 'finished', outcome: '2' };
  assert.equal(fusionner({ ...manuel, status: 'finished', outcome: '1' }, avecScore).outcome, '1');
  assert.equal(fusionner({ ...manuel, kickoff: '2026-12-06T10:00:00.000Z' }, ffhb).kickoff, '2026-12-06T10:00:00.000Z');
  assert.equal(fusionner({ ...manuel, kickoff: '2026-12-06T10:00:00.000Z' }, avecScore).outcome, '2');
  assert.equal(fusionner({ ...manuel, status: 'cancelled' }, avecScore).status, 'cancelled');
  assert.equal(fusionner({ ...manuel, status: 'postponed', kickoff: null }, ffhb).status, 'postponed');
  assert.equal(fusionner({ ...manuel, status: 'postponed', kickoff: null }, { ...ffhb, kickoff: '2027-01-20T19:00:00.000Z' }).status, 'scheduled');
});

test('points à refaire : selon l’état du match', () => {
  const m = { excluded: false, status: 'finished', outcome: '1', frozenOdds: { 1: 1.4 }, homeScore: 30, awayScore: 20 };
  assert.equal(cleDePoints(m), '1@1.4@30-20');
  assert.equal(cleDePoints({ ...m, excluded: true }), null);
  assert.equal(cleDePoints({ ...m, status: 'cancelled' }), 'cancelled');
  assert.equal(cleDePoints({ ...m, status: 'live', outcome: null }), null);
});

test('cotes figées au verrouillage, même si un résultat arrive ensuite', () => {
  const donnees = {
    teams: ['A', 'B', 'C'].map((id) => ({ id, name: id })),
    journees: [J9],
    matches: [
      { ...prevu('a', '2026-12-05T19:00:00.000Z'), homeId: 'A', awayId: 'B' },
      { ...prevu('b', '2026-12-06T15:00:00.000Z'), homeId: 'B', awayId: 'C' },
    ],
  };
  const vide = { matches: new Map(), teams: new Map(), journees: new Map() };
  const avant = preparer(donnees, vide, LUNDI);
  const cote = avant.matchs[1].odds;
  assert.ok(cote[1] >= 1.1);
  assert.equal(avant.matchs[1].frozenOdds, null);

  const apres = structuredClone(donnees);
  Object.assign(apres.matches[0], { status: 'finished', outcome: '2', resultType: 'normal', homeScore: 20, awayScore: 40 });
  const etat = { ...vide, matches: new Map(avant.matchs.map((m) => [m.id, m])) };
  const samedi = preparer(apres, etat, new Date('2026-12-05T23:00:00Z'));
  assert.deepEqual(samedi.matchs[1].frozenOdds, cote);
  assert.deepEqual(samedi.matchs[1].odds, cote);
  assert.notEqual(samedi.equipes[0].rating, 1500);

  // Site FFHB en panne : on repart des données enregistrées.
  const enBase = {
    matches: new Map(samedi.matchs.map((m) => [m.id, m])),
    teams: new Map(samedi.equipes.map((e) => [e.id, e])),
    journees: new Map(samedi.journees.map((j) => [String(j.number), j])),
  };
  const panne = preparer(null, enBase, new Date('2026-12-06T08:00:00Z'));
  assert.deepEqual(panne.matchs[1].frozenOdds, cote);
  assert.throws(() => preparer(null, vide, LUNDI), /Aucune donnée/);
});

test('cotes : calcul complet cohérent', () => {
  const c = calculerCotes({ rating: 1700, form: 0 }, { rating: 1400, form: 0 }, 0.06);
  assert.ok(c[1] < c[2] && c.N === 5);
});
