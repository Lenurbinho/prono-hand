// Parcours de l'admin dans un vrai navigateur, sur un Firebase simulé.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { calculDemande, traiterDemandes } from '../../scripts/jeu/motsdepasse.mjs';
import { synchroniser } from '../../scripts/jeu/synchro.mjs';
import { ouvrirNavigateur } from './outils.mjs';

const app = initializeApp({ projectId: 'demo-prono-hand' });
const db = getFirestore(app);
const auth = getAuth(app);
let outils;
let page;

const dans = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
const match = (id, home, away, kickoff) => ({
  id, journee: 9, kickoff, homeId: home, awayId: away, home, away, status: 'scheduled', homeScore: null, awayScore: null,
  homeHalfTime: null, awayHalfTime: null, outcome: null, resultType: null, excluded: false, rescheduled: false, source: 'ffhb',
});
const donnees = () => ({
  teams: ['Plœuc', 'Cancale', 'Paimpol', 'Léhon'].map((id) => ({ id, name: id, shortName: id })),
  journees: [{ number: 9, startDate: dans(50).slice(0, 10), endDate: dans(60).slice(0, 10) }],
  matches: [match('m1', 'Plœuc', 'Cancale', dans(50)), match('m2', 'Paimpol', 'Léhon', dans(51))],
  standings: [],
  warnings: ['Alerte de test'],
});
const compte = async (id, plus = {}) => {
  await auth.createUser({ uid: id, email: `${id}@prono-hand.invalid`, password: 'secret-123' });
  await db.doc(`usernames/${id}`).set({ uid: id });
  await db.doc(`users/${id}`).set({ identifiant: id, pseudo: id, status: 'approved', mustChangePassword: false, totalPoints: 0, ...plus });
};
const lire = async (chemin) => (await db.doc(chemin).get()).data();
const texte = (t) => page.getByText(t, { exact: false }).first();
const carte = (id) => page.locator(`[data-corriger="${id}"]`);
const attendre = async (condition) => {
  for (let i = 0; i < 100; i++) {
    if (await condition()) return;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  assert.fail('condition jamais remplie');
};

before(async () => {
  for (const c of ['matches', 'users', 'usernames', 'admins', 'teams', 'journees', 'standings', 'history', 'bonuses', 'resetRequests', 'commands', 'meta']) {
    await db.recursiveDelete(db.collection(c));
  }
  await synchroniser(db, donnees());
  await compte('chef');
  await compte('nouveau', { status: 'pending', pseudo: 'Le Nouveau' });
  await compte('tete', { pseudo: 'Tête en l’air' });
  await db.doc('admins/chef').set({ role: 'admin' });
  await db.doc('meta/sync').set({ lastRun: new Date(Date.now() - 3_600_000), error: null, warnings: ['Alerte de test'] });
  await db.doc('resetRequests/tete').set({ status: 'pending', createdAt: new Date() });
  outils = await ouvrirNavigateur(5051);
  page = outils.page;
});
after(() => outils?.fermer());

const connecter = async (id, mdp = 'secret-123') => {
  await page.getByLabel('Identifiant').fill(id);
  await page.getByLabel('Mot de passe').fill(mdp);
  await page.getByRole('button', { name: 'Entrer sur le terrain' }).click();
};

test('un joueur normal ne voit pas l’espace admin', async () => {
  await connecter('tete');
  await page.getByRole('button', { name: 'Profil' }).click();
  await texte('Joueur validé').waitFor();
  assert.equal(await page.getByRole('button', { name: /Espace admin/ }).count(), 0);
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
});

test('valider un inscrit et changer un pseudo', async () => {
  await connecter('chef');
  await page.getByRole('button', { name: 'Profil' }).click();
  await page.getByRole('button', { name: 'Espace admin (2 à traiter)' }).click();
  const fiche = page.locator('[data-inscrit="nouveau"]');
  await outils.photo('11-admin-joueurs');
  await fiche.getByRole('button', { name: 'Valider' }).click();
  await attendre(async () => (await lire('users/nouveau')).status === 'approved');
  await fiche.getByText('Changer le pseudo').click();
  await fiche.getByRole('textbox').fill('Nono');
  await fiche.getByRole('button', { name: 'Enregistrer' }).click();
  await attendre(async () => (await lire('users/nouveau')).pseudo === 'Nono');
});

test('mot de passe oublié : valider, générer, donner, changer', async () => {
  await page.getByRole('button', { name: 'Mots de passe' }).click();
  await page.getByRole('button', { name: 'C’est bien elle' }).click();
  await texte('en préparation').waitFor();
  assert.deepEqual(await traiterDemandes(db, auth), { faites: 1, ratees: 0 });
  const provisoire = await page.locator('.provisoire').textContent();
  assert.match(provisoire, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  await outils.photo('12-admin-mot-de-passe');
  assert.equal((await lire('users/tete')).mustChangePassword, true);

  const autre = await outils.nouvellePage();
  const principale = page;
  page = autre;
  await connecter('tete', provisoire);
  await page.getByLabel('Nouveau mot de passe').fill('nouveau-mdp');
  await page.getByLabel('Le même').fill('nouveau-mdp');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.locator('[data-match="m1"]').first().waitFor();
  page = principale;
  await texte('Aucune demande de mot de passe').waitFor();
});

test('demande sur un compte disparu : signalée, sans bloquer', async () => {
  await db.doc('resetRequests/fantome').set({ status: 'approved', createdAt: new Date() });
  assert.deepEqual(await traiterDemandes(db, auth), { faites: 0, ratees: 1 });
  await texte('n’a pas pu être réinitialisé').waitFor();
  await page.getByRole('button', { name: 'Effacer' }).click();
  await texte('Aucune demande').waitFor();
});

test('corriger un score : les points suivent', async () => {
  await db.doc('matches/m1/predictions/tete').set({ choice: '2' });
  await page.getByRole('button', { name: 'Matchs' }).click();
  await carte('m1').getByRole('button', { name: 'Corriger' }).click();
  await carte('m1').getByLabel('État du match').selectOption('finished');
  await carte('m1').getByRole('button', { name: 'Enregistrer la correction' }).click();
  await texte('Indique les deux scores').waitFor();
  await carte('m1').getByLabel('Plœuc').fill('20');
  await carte('m1').getByLabel('Cancale').fill('25');
  await outils.photo('13-admin-correction');
  await carte('m1').getByRole('button', { name: 'Enregistrer la correction' }).click();
  await texte('corrigé par toi').waitFor();
  const m = await lire('matches/m1');
  assert.deepEqual([m.outcome, m.homeScore, m.status, m.source], ['2', 20, 'finished', 'manual']);
  assert.equal(await calculDemande(db), true);
  await synchroniser(db, donnees());
  assert.ok((await lire('users/tete')).totalPoints > 0);
});

test('revenir aux données FFHB', async () => {
  await carte('m1').getByRole('button', { name: 'Corriger' }).click();
  await carte('m1').getByRole('button', { name: 'Annuler ma correction' }).click();
  await attendre(async () => (await lire('matches/m1')).source === 'ffhb');
  await synchroniser(db, donnees());
  assert.equal((await lire('matches/m1')).outcome, null);
  assert.equal((await lire('users/tete')).totalPoints, 0);
});

test('reporter, changer la date, annuler', async () => {
  const corriger = async (etat, action) => {
    await carte('m2').getByRole('button', { name: 'Corriger' }).click();
    await carte('m2').getByLabel('État du match').selectOption(etat);
    await action?.();
    await carte('m2').getByRole('button', { name: 'Enregistrer la correction' }).click();
    await carte('m2').getByRole('button', { name: 'Corriger' }).waitFor();
  };
  await corriger('postponed');
  await synchroniser(db, donnees());
  let m = await lire('matches/m2');
  assert.equal(m.kickoff, null);
  assert.ok(m.lockAt.toMillis() > Date.now() + 20 * 86_400_000);

  const plusTard = new Date(Date.now() + 15 * 86_400_000);
  plusTard.setSeconds(0, 0);
  const local = new Date(plusTard.getTime() - plusTard.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  await corriger('scheduled', () => carte('m2').getByLabel('Date et heure').fill(local));
  await synchroniser(db, donnees());
  m = await lire('matches/m2');
  assert.equal(m.rescheduled, true);
  assert.equal(m.lockAt.toMillis(), m.kickoff.toMillis());

  await corriger('cancelled');
  await synchroniser(db, donnees());
  assert.equal((await lire('matches/m2')).status, 'cancelled');
});

test('mise à jour : état, alertes, relance', async () => {
  await page.getByRole('button', { name: 'Mise à jour' }).click();
  await texte('Alerte de test').waitFor();
  await db.doc('meta/sync').update({ lastRun: new Date(Date.now() + 1000) });
  await page.getByRole('button', { name: 'Relancer le calcul' }).waitFor();
  await outils.photo('14-admin-synchro');
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Relancer le calcul' }).click();
  await texte('Calcul demandé').waitFor();
  assert.deepEqual(outils.erreurs, []);
});
