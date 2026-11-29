// Joue avec l'appli dans un vrai navigateur, sur un Firebase simulé.
// Lancé par GitHub (voir .github/workflows/appli.yml). Photos dans captures/.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { synchroniser } from '../../scripts/jeu/synchro.mjs';
import { ouvrirNavigateur, vider } from './outils.mjs';

const app = initializeApp({ projectId: 'demo-prono-hand' });
const db = getFirestore(app);

let outils;
let page;
const photo = (nom) => outils.photo(nom);
const dans = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
const jourDans = (h) => dans(h).slice(0, 10);

function donnees(resultat = {}) {
  const noms = ['Plœuc Hand', 'HBC Hénansal Erquy 1', 'Tinténiac Combourg HBC 2', 'Pays de Dinan HC', 'HB Beaussais Rance Frémur 1', 'SC Mévennais Handball', 'Émeraude 2', 'AL Cancale'];
  const m = (id, a, b, kickoff, plus = {}) => ({
    id, journee: 9, kickoff, homeId: `t${a}`, awayId: `t${b}`, home: noms[a], away: noms[b], status: 'scheduled',
    homeScore: null, awayScore: null, homeHalfTime: null, awayHalfTime: null, outcome: null, resultType: null,
    excluded: false, rescheduled: false, source: 'ffhb', ...plus,
  });
  return {
    teams: noms.map((name, i) => ({ id: `t${i}`, name, shortName: name.split(' ')[0], isMyTeam: i === 6 })),
    journees: [
      { number: 8, startDate: jourDans(-180), endDate: jourDans(-156) },
      { number: 9, startDate: jourDans(50), endDate: jourDans(60) },
    ],
    matches: [
      m('p1', 0, 2, dans(-170), { journee: 8, status: 'finished', outcome: '1', resultType: 'normal', homeScore: 35, awayScore: 20 }),
      m('m1', 0, 1, dans(50), resultat), m('m2', 2, 3, dans(51)), m('m3', 4, 5, dans(52)),
      m('em', 6, 7, dans(49), { excluded: true }),
    ],
    standings: noms.map((team, i) => ({ place: i + 1, teamId: `t${i}`, team, points: 24 - 2 * i, played: 8, won: 8 - i, drawn: 0, lost: i, diff: 60 - 15 * i })),
    warnings: [],
  };
}

before(async () => {
  await vider(db);
  await synchroniser(db, donnees());
  // Un second joueur, déjà validé, qui se trompe sur m1.
  await db.doc('users/bruno').set({ identifiant: 'bruno', pseudo: 'Bruno', status: 'approved', mustChangePassword: false, totalPoints: 0 });
  await db.doc('matches/m1/predictions/bruno').set({ choice: '1' });
  outils = await ouvrirNavigateur(5050);
  page = outils.page;
});
after(() => outils?.fermer());

const choix = (match, valeur) => page.locator(`[data-match="${match}"][data-choix="${valeur}"]`);
const texte = (t) => page.getByText(t, { exact: false }).first();
const uidDe = async (id) => (await db.doc(`usernames/${id}`).get()).data().uid;

test('inscription, puis compte en attente', async () => {
  await page.getByRole('button', { name: 'Créer un compte' }).click();
  await page.getByLabel('Identifiant').fill('Élodie B.');
  await texte('Il sera enregistré sous : elodieb').waitFor();
  await page.getByLabel('Pseudo').fill('Élo');
  await page.getByLabel('Mot de passe').fill('123');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await texte('au moins 6 caractères').waitFor();
  await photo('1-inscription');
  await page.getByLabel('Mot de passe').fill('secret-123');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await texte('Compte en attente').waitFor();
  await choix('m1', '1').waitFor();
  assert.equal(await choix('m1', '1').isDisabled(), true);
  await photo('2-en-attente');
  const u = (await db.doc(`users/${await uidDe('elodieb')}`).get()).data();
  assert.equal(u.status, 'pending');
  assert.equal(u.pseudo, 'Élo');
});

test('validation en direct, puis pronos enregistrés', async () => {
  const uid = await uidDe('elodieb');
  await db.doc(`users/${uid}`).update({ status: 'approved' });
  await page.locator('[data-match="m1"][data-choix="1"]:enabled').click();
  await texte('Enregistré').waitFor();
  await choix('m1', '2').click();
  await page.waitForFunction(() => document.querySelector('[data-id="m1"] .etat')?.textContent === 'Enregistré');
  await choix('m2', 'N').click();
  await page.waitForFunction(() => document.querySelector('[data-id="m2"] .etat')?.textContent === 'Enregistré');
  assert.equal((await db.doc(`matches/m1/predictions/${uid}`).get()).data().choice, '2');
  assert.equal(await page.locator('[data-match="em"]').count(), 0);
  await texte('2/3').waitFor();
});

test('bonus : poser, déplacer, retirer', async () => {
  const uid = await uidDe('elodieb');
  const lire = async () => (await db.doc(`bonuses/${uid}`).get()).data()?.matchId;
  const gain = await choix('m1', '2').locator('.gain').textContent();
  await page.locator('[data-bonus="m1"]').click();
  await texte('Bonus ×3 posé ici').waitFor();
  assert.equal(await lire(), 'm1');
  assert.equal(await choix('m1', '2').locator('.gain').textContent(), `+${Number(gain) * 3}`);
  await page.waitForTimeout(400);
  await photo('3-pronos');
  await page.locator('[data-bonus="m2"]').click();
  await page.locator('[data-bonus="m2"].actif').waitFor();
  assert.equal(await lire(), 'm2');
  await page.locator('[data-bonus="m2"]').click();
  await page.locator('[data-bonus="m2"]:not(.actif)').waitFor();
  assert.equal(await lire(), undefined);
  await page.locator('[data-bonus="m1"]').click();
  await page.locator('[data-bonus="m1"].actif').waitFor();
});

test('les choix sont toujours là après rechargement', async () => {
  await page.reload();
  await page.locator('[data-match="m1"][data-choix="2"].choisi').waitFor();
  await page.locator('[data-bonus="m1"].actif').waitFor();
});

test('hors ligne : on consulte, mais rien ne part', async () => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.context().setOffline(true);
  await page.reload();
  await texte('Hors ligne').waitFor();
  await page.locator('[data-match="m1"][data-choix="2"].choisi').waitFor();
  await photo('15-hors-ligne');
  await choix('m1', '1').click();
  await texte('ne peut pas partir').waitFor();
  assert.equal(await page.locator('[data-match="m1"][data-choix="2"].choisi').count(), 1);
  await page.context().setOffline(false);
  await page.waitForFunction(() => document.querySelector('.hors-ligne').textContent === '');
  await page.reload();
  await page.locator('[data-match="m1"][data-choix="2"].choisi:enabled').waitFor();
});

test('pas de débordement sur petit téléphone', async () => {
  await page.setViewportSize({ width: 320, height: 640 });
  const deborde = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  await photo('4-petit-telephone');
  assert.equal(deborde, false);
  await page.setViewportSize({ width: 390, height: 844 });
});

test('match verrouillé puis terminé : points affichés', async () => {
  const uid = await uidDe('elodieb');
  const cote = (await db.doc('matches/m1').get()).data().odds[2];
  for (const id of ['m1', 'm2', 'm3']) await db.doc(`matches/${id}`).update({ lockAt: new Date(Date.now() - 1000) });
  await page.locator('[data-match="m1"][data-choix="1"]:disabled').waitFor();
  await synchroniser(db, donnees({ status: 'finished', outcome: '2', resultType: 'normal', homeScore: 24, awayScore: 29 }));
  const points = Math.round(Math.round(cote * 100) / 10) * 3;
  await page.locator('[data-id="m1"] .etat.gagne').waitFor();
  assert.equal(await page.locator('[data-id="m1"] .etat').textContent(), `+${points} pts`);
  assert.equal((await db.doc(`users/${uid}`).get()).data().totalPoints, points);
  assert.equal(await page.locator('.rappel-bonus').count(), 0);
  assert.equal(await page.locator('.bilan b').textContent(), `+${points}`);
  await texte('1 bon sur 1').waitFor();
  await page.waitForTimeout(500);
  await photo('5-resultat');
});

test('pronos des autres, visibles après verrouillage', async () => {
  await page.locator('[data-devoiler="m1"]').click();
  await page.locator('.devoiles').getByText('Bruno').waitFor();
  await page.locator('.devoiles .gagnant').getByText('Élo').waitFor();
  await photo('5b-pronos-des-autres');
});

test('page des règles, et retour', async () => {
  await page.getByRole('button', { name: 'Comment ça marche ?' }).click();
  await texte('Comment sont calculées les cotes').waitFor();
  await photo('16-regles');
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Retour' }).click();
  await choix('m1', '1').waitFor();
});

test('classement des joueurs, journée et fiche', async () => {
  await page.getByRole('button', { name: 'Classement', exact: true }).click();
  await page.locator('.classement .moi').waitFor();
  assert.deepEqual(await page.locator('.classement b').allTextContents(), ['Élo', 'Bruno']);
  await page.waitForTimeout(600);
  await photo('8-classement');
  await page.locator('[data-joueur="bruno"]').click();
  await texte('Ses pronos passés').waitFor();
  await page.locator('.historique .faux').waitFor();
  await page.getByRole('button', { name: 'Retour au classement' }).click();
  await page.getByRole('button', { name: 'Par journée' }).click();
  await page.locator('.navette h1').getByText('9').waitFor();
  assert.equal(await page.locator('.classement li').count(), 2);
});

test('championnat : classement et résultats', async () => {
  await page.getByRole('button', { name: 'Championnat' }).click();
  await page.locator('.table .moi').getByText('Émeraude').waitFor();
  assert.equal(await page.locator('.table tbody tr').count(), 8);
  await photo('9-championnat');
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Résultats' }).click();
  await texte('35 – 20').waitFor();
  await page.getByRole('button', { name: 'Journée suivante' }).click();
  await texte('24 – 29').waitFor();
  await photo('10-resultats');
  await page.getByRole('button', { name: 'Pronos', exact: true }).click();
});

test('journée précédente, profil et déconnexion', async () => {
  await page.getByRole('button', { name: 'Journée précédente' }).click();
  await texte('35 – 20').waitFor();
  await page.getByRole('button', { name: 'Profil' }).click();
  await texte('Joueur validé').waitFor();
  await texte('Mettre l’appli sur l’écran d’accueil').waitFor();
  await page.locator('.historique .juste').waitFor();
  await texte('bonus ×3').waitFor();
  // Faux service de notification : le vrai n'existe pas dans ce navigateur de test.
  await page.context().grantPermissions(['notifications']);
  await page.evaluate(() => {
    let abonne = null;
    const faux = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/test',
      toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/test', keys: { p256dh: 'cle', auth: 'auth' } }),
      unsubscribe: async () => { abonne = null; return true; },
    };
    PushManager.prototype.getSubscription = async () => abonne;
    PushManager.prototype.subscribe = async () => { abonne = faux; return faux; };
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    Notification.requestPermission = async () => 'granted';
  });
  await db.doc('config/push').set({ publicKey: 'BOr0' });
  await page.getByRole('button', { name: 'Classement', exact: true }).click();
  await page.getByRole('button', { name: 'Profil' }).click();
  await page.getByRole('button', { name: 'Activer les rappels' }).click();
  await texte('Activés sur cet appareil').waitFor();
  assert.equal((await db.collection('devices').get()).docs[0].data().uid, await uidDe('elodieb'));
  await page.getByRole('button', { name: 'Couper' }).click();
  await page.getByRole('button', { name: 'Activer les rappels' }).waitFor();
  assert.equal((await db.collection('devices').get()).size, 0);
  await page.getByRole('button', { name: 'Activer les rappels' }).click();
  await texte('Activés sur cet appareil').waitFor();
  await photo('6-profil');
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await page.getByRole('heading', { name: 'Connexion' }).waitFor();
  assert.equal((await db.collection('devices').get()).size, 0); // coupés à la déconnexion
  await photo('7-connexion');
  await page.getByRole('button', { name: 'Comment ça marche ?' }).click();
  await texte('Le bonus ×3').waitFor();
  await page.getByRole('button', { name: 'Retour' }).click();
  await page.getByRole('heading', { name: 'Connexion' }).waitFor();
});

test('identifiant déjà pris et mauvais mot de passe', async () => {
  await page.getByLabel('Identifiant').fill('elodieb');
  await page.getByLabel('Mot de passe').fill('mauvais-mdp');
  await page.getByRole('button', { name: 'Entrer sur le terrain' }).click();
  await texte('Identifiant ou mot de passe incorrect').waitFor();
  await page.getByRole('button', { name: 'Créer un compte' }).click();
  await page.getByLabel('Identifiant').fill('ELODIEB');
  await page.getByLabel('Pseudo').fill('Pirate');
  await page.getByLabel('Mot de passe').fill('secret-456');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await texte('déjà pris').waitFor();
});

test('mot de passe oublié, puis changement obligatoire', async () => {
  await page.getByRole('button', { name: 'déjà un compte' }).click();
  await page.getByRole('button', { name: 'Mot de passe oublié' }).click();
  await page.getByLabel('Identifiant').fill('elodieb');
  await page.getByRole('button', { name: 'Prévenir' }).click();
  await texte('Demande envoyée').waitFor();
  assert.equal((await db.doc('resetRequests/elodieb').get()).data().status, 'pending');

  const uid = await uidDe('elodieb');
  await getAuth(app).updateUser(uid, { password: 'provisoire-1' });
  await db.doc(`users/${uid}`).update({ mustChangePassword: true });
  await page.getByRole('button', { name: 'Retour' }).click();
  await page.getByLabel('Identifiant').fill('elodieb');
  await page.getByLabel('Mot de passe').fill('provisoire-1');
  await page.getByRole('button', { name: 'Entrer sur le terrain' }).click();
  await page.getByLabel('Nouveau mot de passe').fill('definitif-1');
  await page.getByLabel('Le même').fill('definitif-1');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await choix('m1', '1').waitFor();
  assert.equal((await db.doc(`users/${uid}`).get()).data().mustChangePassword, false);
  assert.equal((await db.doc('resetRequests/elodieb').get()).exists, false);
});

test('compte refusé, et aucune erreur dans la page', async () => {
  await db.doc(`users/${await uidDe('elodieb')}`).update({ status: 'refused' });
  await texte('Accès refusé').waitFor();
  assert.deepEqual(outils.erreurs, []);
});
