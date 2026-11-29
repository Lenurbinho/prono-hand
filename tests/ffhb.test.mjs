import test from 'node:test';
import assert from 'node:assert/strict';
import { decoderHtml, lireComposant } from '../scripts/ffhb/telecharger.mjs';
import { comparerAuClassement, estDecale, lireResultat, lireStatut, transformer } from '../scripts/ffhb/transformer.mjs';

const H = 3_600_000;
const KO = new Date('2026-11-28T20:00:00+01:00');
const apres = (heures) => new Date(KO.getTime() + heures * H);

test('décode le HTML en une seule passe', () => {
  assert.equal(decoderHtml('L&#039;Hand &amp;quot; &#x41; &quot;'), 'L\'Hand &quot; A "');
});

test('lit un composant, et échoue clairement sinon', () => {
  const html = `<smartfire-component name='a---b' attributes="{&quot;x&quot;:&quot;l&#039;eau&quot;}"></smartfire-component>`;
  assert.deepEqual(lireComposant(html, 'a---b'), { x: "l'eau" });
  assert.throws(() => lireComposant('<p></p>', 'a---b'), /introuvable/);
  assert.throws(() => lireComposant(`<smartfire-component name='a---b' attributes="{oups"`, 'a---b'), /illisible/);
});

test('résultats : scores, forfaits, pénalités, inconnus', () => {
  assert.deepEqual(lireResultat('30', '27'), { type: 'normal', outcome: '1' });
  assert.deepEqual(lireResultat('9', '10'), { type: 'normal', outcome: '2' });
  assert.deepEqual(lireResultat('32', '32'), { type: 'normal', outcome: 'N' });
  assert.deepEqual(lireResultat('20', 'FO'), { type: 'forfeit', outcome: '1' });
  assert.deepEqual(lireResultat('FO', '20'), { type: 'forfeit', outcome: '2' });
  assert.deepEqual(lireResultat('20', 'PE'), { type: 'penalty', outcome: '1' });
  assert.deepEqual(lireResultat('FO', 'FO'), { type: 'double', outcome: null });
  assert.deepEqual(lireResultat(null, null), { type: null, outcome: null });
  assert.deepEqual(lireResultat('20', 'ZZ'), { type: 'unknown', outcome: null });
  assert.deepEqual(lireResultat('20', null), { type: 'unknown', outcome: null });
});

test('état du match selon l’heure', () => {
  assert.equal(lireStatut(null, KO, apres(-1)), 'scheduled');
  assert.equal(lireStatut(null, null, apres(0)), 'scheduled');
  assert.equal(lireStatut(null, KO, apres(1)), 'live');
  assert.equal(lireStatut('normal', KO, apres(0.5)), 'live');
  assert.equal(lireStatut('normal', KO, apres(2)), 'finished');
  assert.equal(lireStatut(null, KO, apres(5)), 'awaiting');
  assert.equal(lireStatut('forfeit', KO, apres(-24)), 'finished');
  assert.equal(lireStatut('unknown', KO, apres(5)), 'awaiting');
});

test('match déplacé hors de son week-end', () => {
  const j2 = { startDate: '2026-09-19', endDate: '2026-09-20' };
  assert.equal(estDecale('2026-10-30T20:00:00+01:00', j2), true);
  assert.equal(estDecale('2026-09-18T20:00:00+02:00', j2), false);
  assert.equal(estDecale('2026-09-19T21:00:00+02:00', j2), false);
  assert.equal(estDecale('2026-09-10T21:00:00+02:00', j2), true);
  assert.equal(estDecale(null, j2), false);
});

const miniPoule = (modif = {}) => ({
  poule: { ext_pouleId: '1', libelle: 'Test' },
  equipes: [{ id: 'a', ext_equipeId: 'A' }, { id: 'b', ext_equipeId: 'B' }],
  journees: [
    { journee_numero: 1, date_debut: '2026-09-12', date_fin: '2026-09-13' },
    { journee_numero: 2, date_debut: '2026-09-19', date_fin: '2026-09-20' },
  ],
  rencontres: [
    { ext_rencontreId: 'm1', equipe1Id: 'a', equipe2Id: 'b', equipe1Score: '30', equipe2Score: '20', date: '2026-09-12T20:00:00+02:00', journeeNumero: '1' },
    { ext_rencontreId: 'm2', equipe1Id: 'b', equipe2Id: 'a', equipe1Score: null, equipe2Score: null, date: null, journeeNumero: '2' },
  ],
  classements: [
    { equipeId: 'a', equipe_libelle: '+16M TER EMERAUDE 2 DOL', place: '1', gagne: '1', nul: '0', perdu: '0' },
    { equipeId: 'b', equipe_libelle: 'PLOEUC HAND', place: '2', gagne: '0', nul: '0', perdu: '1' },
  ],
  ...modif,
});

test('transforme une poule complète et convertit l’heure', () => {
  const d = transformer(miniPoule(), new Date('2026-09-15T12:00:00Z'));
  assert.equal(d.myTeamId, 'A');
  assert.equal(d.matches[0].kickoff, '2026-09-12T18:00:00.000Z');
  assert.equal(d.matches[0].outcome, '1');
  assert.equal(d.matches[0].excluded, true);
  assert.equal(d.matches[1].kickoff, null);
  assert.deepEqual(d.warnings, []);
});

test('refuse un calendrier incomplet ou sans Émeraude 2', () => {
  const p = miniPoule();
  assert.throws(() => transformer({ ...p, rencontres: p.rencontres.slice(1) }), /incomplet/);
  assert.throws(() => transformer({ ...p, rencontres: [p.rencontres[0], p.rencontres[0]] }), /deux fois/);
  const sans = p.classements.map((c) => ({ ...c, equipe_libelle: 'PLOEUC HAND' }));
  assert.throws(() => transformer({ ...p, classements: sans }), /une seule équipe/);
});

test('accepte un match retour inversé après un forfait', () => {
  const p = miniPoule();
  const inverse = { ...p.rencontres[1], equipe1Id: 'a', equipe2Id: 'b' };
  assert.equal(transformer({ ...p, rencontres: [p.rencontres[0], inverse] }).matches.length, 2);
});

test('signale un écart avec le classement FFHB', () => {
  const classement = [
    { teamId: 'A', team: 'A', won: 0, drawn: 0, lost: 0 },
    { teamId: 'B', team: 'B', won: 0, drawn: 0, lost: 1 },
  ];
  const ecarts = comparerAuClassement([{ homeId: 'A', awayId: 'B', outcome: '1' }], classement);
  assert.equal(ecarts.length, 1);
  assert.match(ecarts[0], /^A : /);
});
