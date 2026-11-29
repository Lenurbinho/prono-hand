import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { alerter, texteAlerte } from '../../scripts/jeu/alertes.mjs';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('À lancer sur l’émulateur uniquement.');
const db = getFirestore(initializeApp({ projectId: 'demo-alertes' }));
const envois = [];
const tickets = {
  async prevenir(titre, texte) { envois.push(texte); },
  async fermer() { envois.push('fermé'); },
};
const passage = async () => {
  envois.length = 0;
  return [await alerter(db, tickets), ...envois];
};

before(async () => {
  for (const c of await db.listCollections()) await db.recursiveDelete(c);
});

test('texte : des nombres, bien accordés', () => {
  assert.equal(texteAlerte({ joueurs: 2, demandes: 1, prets: 0 }), '2 joueurs à valider, 1 mot de passe à réinitialiser');
  assert.equal(texteAlerte({ joueurs: 1, demandes: 0, prets: 2 }), '1 joueur à valider, 2 mots de passe provisoires à donner');
});

test('alerte une seule fois, sans nom, puis ferme', async () => {
  assert.deepEqual(await passage(), ['rien']);
  await db.doc('users/u1').set({ status: 'pending', pseudo: 'Secret', identifiant: 'secret1' });
  const [resultat, texte] = await passage();
  assert.equal(resultat, 'alerte');
  assert.match(texte, /1 joueur à valider/);
  assert.doesNotMatch(texte, /secret|u1/i);
  assert.deepEqual(await passage(), ['rien']);

  await db.doc('users/u2').set({ status: 'pending', pseudo: 'Autre' });
  assert.match((await passage())[1], /2 joueurs à valider/);
  await db.doc('users/u1').update({ status: 'approved' });
  assert.deepEqual(await passage(), ['rien']);
  await db.doc('users/u2').update({ status: 'refused' });
  assert.deepEqual(await passage(), ['ferme', 'fermé']);
  assert.deepEqual(await passage(), ['rien']);
});

test('mot de passe : alerte à la demande, puis quand il est prêt', async () => {
  const demande = db.doc('resetRequests/secret1');
  await demande.set({ status: 'pending', createdAt: new Date() });
  assert.match((await passage())[1], /1 mot de passe à réinitialiser/);
  await demande.update({ status: 'ready', tempPassword: 'abcd-efgh-jkmn' });
  const texte = (await passage())[1];
  assert.match(texte, /1 mot de passe provisoire à donner/);
  assert.doesNotMatch(texte, /secret1|abcd/);
  await demande.delete();
  assert.deepEqual(await passage(), ['ferme', 'fermé']);
});

test('si GitHub échoue, on réessaie au passage suivant', async () => {
  await db.doc('users/u3').set({ status: 'pending' });
  await assert.rejects(alerter(db, { async prevenir() { throw new Error('panne'); } }));
  assert.equal((await passage())[0], 'alerte');
});
