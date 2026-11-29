import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import * as webpush from 'web-push';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { adresseValide, assurerCles, facteur } from '../../scripts/jeu/push.mjs';
import { etapeDue, messageRappel, rappeler, souhaiterBienvenue } from '../../scripts/jeu/rappels.mjs';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('À lancer sur l’émulateur uniquement.');
const db = getFirestore(initializeApp({ projectId: 'demo-rappels' }));
const H = 3_600_000;
const VERROU = new Date('2026-12-05T19:00:00Z');
const avant = (h) => new Date(VERROU.getTime() - h * H);
const recus = [];
const envoyer = async (uid, message) => { recus.push([uid, message.title]); return 1; };
const passage = async (quand) => {
  recus.length = 0;
  await rappeler(db, envoyer, quand);
  return [...recus].sort();
};

before(async () => {
  for (const c of await db.listCollections()) await db.recursiveDelete(c);
  const match = (id, plus = {}) => db.doc(`matches/${id}`).set({ excluded: false, status: 'scheduled', lockAt: VERROU, ...plus });
  await match('m1');
  await match('m2');
  await match('em', { excluded: true });
  await match('annule', { status: 'cancelled' });
  for (const [u, status] of [['ana', 'approved'], ['bob', 'approved'], ['attente', 'pending']]) await db.doc(`users/${u}`).set({ status });
  await db.doc('matches/m1/predictions/ana').set({ choice: '1' });
  await db.doc('matches/m2/predictions/ana').set({ choice: '1' });
  await db.doc('matches/m1/predictions/bob').set({ choice: '1' });
});

test('quand rappeler', () => {
  assert.equal(etapeDue(30 * H), null);
  assert.equal(etapeDue(20 * H), '24h');
  assert.equal(etapeDue(2 * H), '2h');
  assert.equal(etapeDue(60_000), null);
});

test('texte du rappel', () => {
  assert.deepEqual(messageRappel(3, VERROU), { title: 'Il te manque 3 pronos', body: 'Verrouillage samedi à 20 h.', tag: 'rappel' });
  assert.equal(messageRappel(1, avant(0.25)).body, 'Verrouillage samedi à 19 h 45.');
});

test('seulement ceux à qui il manque des pronos, une fois par étape', async () => {
  assert.deepEqual(await passage(avant(30)), []);
  assert.deepEqual(await passage(avant(23.9)), [['bob', 'Il te manque 1 prono']]);
  assert.deepEqual(await passage(avant(23.7)), []);
  assert.deepEqual(await passage(avant(1.9)), [['bob', 'Il te manque 1 prono']]);
  assert.deepEqual(await passage(avant(1.7)), []);
  assert.deepEqual(await passage(avant(-1)), []);
});

test('clés : créées une seule fois, la privée à part', async () => {
  const un = await assurerCles(db);
  assert.deepEqual(await assurerCles(db), un);
  assert.deepEqual((await db.doc('config/push').get()).data(), { publicKey: un.publicKey });
});

test('adresses : vrais services de notification seulement', () => {
  for (const a of ['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://db5p.notify.windows.com/w/?t=x']) assert.ok(adresseValide(a), a);
  for (const a of ['http://fcm.googleapis.com/x', 'https://pirate.fr/x', 'https://fcm.googleapis.com.pirate.fr/x', 'https://fcm.googleapis.com@pirate.fr/', null]) assert.ok(!adresseValide(a), a);
});

test('envoi : message chiffré valable, appareils morts effacés', async () => {
  const cles = await assurerCles(db);
  const telephone = createECDH('prime256v1');
  telephone.generateKeys();
  const appareil = {
    uid: 'bob', p256dh: telephone.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url'), welcomed: false,
  };
  await db.doc('devices/bob_01').set({ ...appareil, endpoint: 'https://fcm.googleapis.com/fcm/send/bon' });
  await db.doc('devices/bob_02').set({ ...appareil, endpoint: 'https://web.push.apple.com/mort' });
  await db.doc('devices/bob_03').set({ ...appareil, endpoint: 'https://web.push.apple.com/panne' });
  await db.doc('devices/bob_04').set({ ...appareil, endpoint: 'https://pirate.fr/x' });
  const transport = async (abonnement, texte, options) => {
    // Vérifie le chiffrement et la signature sans rien envoyer.
    const requete = webpush.generateRequestDetails(abonnement, texte, { ...options, timeout: undefined });
    assert.match(requete.headers.Authorization, /^vapid t=/);
    assert.ok(requete.body.length > 80);
    if (abonnement.endpoint.endsWith('mort')) throw Object.assign(new Error(), { statusCode: 410 });
    if (abonnement.endpoint.endsWith('panne')) throw Object.assign(new Error(), { statusCode: 500 });
  };
  const { envoyer: poster, envoyerA } = facteur(db, cles, transport);
  assert.equal(await poster('bob', { title: 'Essai' }, 60), 1);
  const restants = (await db.collection('devices').get()).docs.map((d) => d.id);
  assert.deepEqual(restants, ['bob_01', 'bob_03']);

  assert.equal(await souhaiterBienvenue(db, envoyerA), 1);
  assert.equal((await db.doc('devices/bob_01').get()).data().welcomed, true);
  assert.equal(await souhaiterBienvenue(db, envoyerA), 0);
});
