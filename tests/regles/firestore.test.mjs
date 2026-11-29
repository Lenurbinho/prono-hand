// Tests des règles de sécurité, sur un Firebase simulé. Commande : npm run test:regles
import test, { after, before, beforeEach } from 'node:test';
import { readFile } from 'node:fs/promises';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';

const HEURE = 3_600_000;
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-prono-hand',
    firestore: { rules: await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(() => env.cleanup());

const base = (nom) => env.authenticatedContext(nom, { email: `${nom}@prono-hand.invalid` }).firestore();
const anonyme = () => env.unauthenticatedContext().firestore();

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const joueur = (uid, plus = {}) =>
      setDoc(doc(db, 'users', uid), {
        identifiant: uid, pseudo: uid, status: 'approved', mustChangePassword: false, totalPoints: 0, ...plus,
      });
    for (const u of ['alice', 'bruno', 'chef']) await joueur(u);
    await joueur('attente', { status: 'pending' });
    await joueur('refuse', { status: 'refused' });
    await joueur('provisoire', { mustChangePassword: true });
    for (const u of ['alice', 'bruno', 'chef']) await setDoc(doc(db, 'usernames', u), { uid: u });
    await setDoc(doc(db, 'admins', 'chef'), {});

    const match = (id, plus = {}) =>
      setDoc(doc(db, 'matches', id), {
        excluded: false, status: 'scheduled', kickoff: new Date(Date.now() + HEURE),
        lockAt: new Date(Date.now() + HEURE), homeScore: null, awayScore: null,
        outcome: null, resultType: null, source: 'ffhb', odds: { 1: 1.5, N: 6, 2: 3 }, ...plus,
      });
    await match('ouvert');
    await match('ouvert2');
    await match('verrouille', { lockAt: new Date(Date.now() - HEURE) });
    await match('emeraude', { excluded: true });
    await match('annule', { status: 'cancelled' });
    await match('sansverrou', { lockAt: null });
    for (const m of ['ouvert', 'ouvert2', 'verrouille', 'emeraude', 'annule', 'sansverrou']) {
      await setDoc(doc(db, 'matches', m, 'predictions', 'bruno'), { choice: '1', updatedAt: new Date(), points: 0 });
    }
    await setDoc(doc(db, 'meta', 'sync'), { ok: true });
  });
});

const prono = (db, match, uid, choice = '1', plus = {}) =>
  setDoc(doc(db, 'matches', match, 'predictions', uid), { choice, updatedAt: serverTimestamp(), ...plus });
const bonus = (db, uid, matchId, plus = {}) =>
  setDoc(doc(db, 'bonuses', uid), { matchId, updatedAt: serverTimestamp(), ...plus });
const sansRegles = (fn) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()));

function inscrire(nom, { user = {}, uidNom = nom, uid = nom, compte = nom } = {}) {
  const db = base(compte);
  const lot = writeBatch(db);
  lot.set(doc(db, 'usernames', nom), { uid: uidNom });
  lot.set(doc(db, 'users', uid), {
    identifiant: nom, pseudo: 'Nouveau', status: 'pending', mustChangePassword: false,
    totalPoints: 0, createdAt: serverTimestamp(), ...user,
  });
  return lot.commit();
}

test('inscription normale', () => assertSucceeds(inscrire('nouveau')));
test('inscription : impossible de se valider soi-même', () => assertFails(inscrire('nouveau', { user: { status: 'approved' } })));
test('inscription : impossible de partir avec des points', () => assertFails(inscrire('nouveau', { user: { totalPoints: 50 } })));
test('inscription : champ en trop refusé', () => assertFails(inscrire('nouveau', { user: { admin: true } })));
test('inscription : pseudo trop court ou trop long', async () => {
  await assertFails(inscrire('nouveau', { user: { pseudo: 'x' } }));
  await assertFails(inscrire('nouveau', { user: { pseudo: 'x'.repeat(21) } }));
});
test('inscription : identifiant déjà pris', () => assertFails(inscrire('alice', { uidNom: 'pirate', uid: 'pirate', compte: 'pirate' })));
test('inscription : identifiant différent de celui du compte', () =>
  assertFails(inscrire('libre', { uidNom: 'pirate', uid: 'pirate', compte: 'pirate' })));
test('inscription : users sans identifiant réservé', () =>
  assertFails(setDoc(doc(base('nouveau'), 'users', 'nouveau'), {
    identifiant: 'nouveau', pseudo: 'Nouveau', status: 'pending', mustChangePassword: false, totalPoints: 0, createdAt: serverTimestamp(),
  })));
test('inscription : majuscules et accents refusés dans l’identifiant', () =>
  assertFails(setDoc(doc(base('Élodie'), 'usernames', 'Élodie'), { uid: 'Élodie' })));
test('inscription : visiteur non connecté', () => assertFails(setDoc(doc(anonyme(), 'usernames', 'nouveau'), { uid: 'nouveau' })));

test('compte : le joueur ne change ni son statut, ni ses points, ni son pseudo', async () => {
  const moi = (champs) => updateDoc(doc(base('attente'), 'users', 'attente'), champs);
  await assertFails(moi({ status: 'approved' }));
  await assertFails(moi({ totalPoints: 999 }));
  await assertFails(moi({ pseudo: 'Alice' }));
  await assertFails(updateDoc(doc(base('alice'), 'users', 'bruno'), { mustChangePassword: false }));
});
test('compte : nouveau mot de passe choisi', () =>
  assertSucceeds(updateDoc(doc(base('provisoire'), 'users', 'provisoire'), { mustChangePassword: false })));
test('admin : valide et refuse, sans toucher aux points', async () => {
  await assertSucceeds(updateDoc(doc(base('chef'), 'users', 'attente'), { status: 'approved' }));
  await assertSucceeds(updateDoc(doc(base('chef'), 'users', 'attente'), { status: 'refused' }));
  await assertFails(updateDoc(doc(base('chef'), 'users', 'attente'), { status: 'roi' }));
  await assertFails(updateDoc(doc(base('chef'), 'users', 'chef'), { totalPoints: 999 }));
  await assertFails(updateDoc(doc(base('alice'), 'users', 'attente'), { status: 'approved' }));
});
test('admin : personne ne s’attribue le rôle', async () => {
  await assertFails(setDoc(doc(base('alice'), 'admins', 'alice'), {}));
  await assertFails(setDoc(doc(base('chef'), 'admins', 'alice'), {}));
  await assertSucceeds(getDoc(doc(base('alice'), 'admins', 'alice')));
  await assertFails(getDoc(doc(base('alice'), 'admins', 'chef')));
});

test('lecture : en attente oui, refusé et visiteur non', async () => {
  await assertSucceeds(getDocs(collection(base('attente'), 'matches')));
  await assertSucceeds(getDocs(collection(base('attente'), 'users')));
  await assertFails(getDocs(collection(base('refuse'), 'matches')));
  await assertFails(getDocs(collection(base('refuse'), 'users')));
  await assertSucceeds(getDoc(doc(base('refuse'), 'users', 'refuse')));
  await assertFails(getDocs(collection(anonyme(), 'matches')));
  await assertFails(getDocs(collection(anonyme(), 'users')));
});
test('lecture : un compte tout neuf voit sa fiche vide', () => assertSucceeds(getDoc(doc(base('nouveau'), 'users', 'nouveau'))));
test('données du championnat : personne n’y écrit', async () => {
  for (const chemin of ['teams/x', 'journees/1', 'standings/current', 'history/alice', 'meta/sync', 'matches/nouveau']) {
    await assertFails(setDoc(doc(base('chef'), chemin), { a: 1 }));
    await assertFails(setDoc(doc(base('alice'), chemin), { a: 1 }));
  }
  await assertFails(setDoc(doc(base('chef'), 'autre/x'), { a: 1 }));
});
test('synchro : lue par l’admin seul', async () => {
  await assertSucceeds(getDoc(doc(base('chef'), 'meta', 'sync')));
  await assertFails(getDoc(doc(base('alice'), 'meta', 'sync')));
});
test('relancer le calcul : admin seul', async () => {
  await assertSucceeds(setDoc(doc(base('chef'), 'commands', 'recalc'), { requestedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(base('alice'), 'commands', 'recalc'), { requestedAt: serverTimestamp() }));
});

test('prono : créer puis changer d’avis', async () => {
  await assertSucceeds(prono(base('alice'), 'ouvert', 'alice', '1'));
  await assertSucceeds(prono(base('alice'), 'ouvert', 'alice', 'N'));
});
test('prono : refusé si match verrouillé, exclu, annulé, sans heure ou inexistant', async () => {
  for (const m of ['verrouille', 'emeraude', 'annule', 'sansverrou', 'inexistant']) {
    await assertFails(prono(base('alice'), m, 'alice'));
  }
  for (const m of ['verrouille', 'emeraude', 'annule', 'sansverrou']) {
    await assertFails(updateDoc(doc(base('bruno'), 'matches', m, 'predictions', 'bruno'), { choice: '2', updatedAt: serverTimestamp() }));
  }
});
test('prono : joueur validé obligatoire', async () => {
  for (const u of ['attente', 'refuse', 'provisoire']) await assertFails(prono(base(u), 'ouvert', u));
  await assertFails(prono(anonyme(), 'ouvert', 'alice'));
});
test('prono : pas à la place d’un autre, pas de choix inventé, pas de points', async () => {
  await assertFails(prono(base('alice'), 'ouvert', 'bruno'));
  await assertFails(prono(base('chef'), 'ouvert', 'bruno'));
  await assertFails(prono(base('alice'), 'ouvert', 'alice', 'X'));
  await assertFails(prono(base('alice'), 'ouvert', 'alice', '1', { points: 60 }));
  await assertFails(updateDoc(doc(base('bruno'), 'matches', 'ouvert', 'predictions', 'bruno'), { points: 60, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(base('alice'), 'matches', 'ouvert', 'predictions', 'alice'), { choice: '1', updatedAt: new Date(0) }));
});
test('prono : pas de suppression', () => assertFails(deleteDoc(doc(base('bruno'), 'matches', 'ouvert', 'predictions', 'bruno'))));
test('pronos des autres : cachés avant, visibles après, même pour l’admin', async () => {
  await assertFails(getDocs(collection(base('alice'), 'matches/ouvert/predictions')));
  await assertFails(getDoc(doc(base('alice'), 'matches/ouvert/predictions/bruno')));
  await assertFails(getDocs(collection(base('chef'), 'matches/ouvert/predictions')));
  await assertSucceeds(getDoc(doc(base('bruno'), 'matches/ouvert/predictions/bruno')));
  await assertSucceeds(getDoc(doc(base('alice'), 'matches/ouvert/predictions/alice')));
  await assertSucceeds(getDocs(collection(base('alice'), 'matches/verrouille/predictions')));
  await assertFails(getDocs(collection(base('refuse'), 'matches/verrouille/predictions')));
});

test('bonus : poser, déplacer, retirer avant verrouillage', async () => {
  const db = base('bruno');
  await assertSucceeds(bonus(db, 'bruno', 'ouvert'));
  await assertSucceeds(bonus(db, 'bruno', 'ouvert2'));
  await assertSucceeds(deleteDoc(doc(db, 'bonuses', 'bruno')));
});
test('bonus : en même temps que le prono', async () => {
  const db = base('alice');
  const lot = writeBatch(db);
  lot.set(doc(db, 'matches/ouvert/predictions/alice'), { choice: '2', updatedAt: serverTimestamp() });
  lot.set(doc(db, 'bonuses/alice'), { matchId: 'ouvert', updatedAt: serverTimestamp() });
  await assertSucceeds(lot.commit());
});
test('bonus : refusé sans prono, sur match fermé, ou pour un autre', async () => {
  await assertFails(bonus(base('alice'), 'alice', 'ouvert'));
  for (const m of ['verrouille', 'emeraude', 'annule', 'inexistant']) await assertFails(bonus(base('bruno'), 'bruno', m));
  await assertFails(bonus(base('alice'), 'bruno', 'ouvert'));
  await assertFails(bonus(base('bruno'), 'bruno', 'ouvert', { multiplicateur: 10 }));
});
test('bonus : consommé une fois le match verrouillé', async () => {
  await sansRegles((db) => setDoc(doc(db, 'bonuses', 'bruno'), { matchId: 'verrouille', updatedAt: new Date() }));
  await assertFails(bonus(base('bruno'), 'bruno', 'ouvert'));
  await assertFails(deleteDoc(doc(base('bruno'), 'bonuses', 'bruno')));
});
test('bonus des autres : caché avant, visible après', async () => {
  await sansRegles((db) => setDoc(doc(db, 'bonuses', 'bruno'), { matchId: 'ouvert', updatedAt: new Date() }));
  await assertFails(getDoc(doc(base('alice'), 'bonuses', 'bruno')));
  await assertFails(getDoc(doc(base('chef'), 'bonuses', 'bruno')));
  await assertFails(getDocs(collection(base('alice'), 'bonuses')));
  await sansRegles((db) => setDoc(doc(db, 'bonuses', 'bruno'), { matchId: 'verrouille', updatedAt: new Date() }));
  await assertSucceeds(getDoc(doc(base('alice'), 'bonuses', 'bruno')));
});

test('correction de match : admin seul, sans cotes ni verrouillage', async () => {
  const corriger = (db, champs) => updateDoc(doc(db, 'matches', 'ouvert'), champs);
  const resultat = { status: 'finished', homeScore: 30, awayScore: 28, outcome: '1', resultType: 'normal', source: 'manual' };
  await assertFails(corriger(base('alice'), resultat));
  await assertFails(corriger(base('chef'), { ...resultat, lockAt: new Date(Date.now() + 9 * HEURE) }));
  await assertFails(corriger(base('chef'), { ...resultat, odds: { 1: 6 } }));
  await assertFails(corriger(base('chef'), { ...resultat, outcome: 'X' }));
  await assertFails(corriger(base('chef'), { ...resultat, homeScore: 'trente' }));
  await assertSucceeds(corriger(base('chef'), resultat));
  await assertSucceeds(corriger(base('chef'), { status: 'postponed', kickoff: null, outcome: null }));
  await assertFails(deleteDoc(doc(base('chef'), 'matches', 'ouvert')));
});

test('mot de passe oublié : demande sans être connecté, une seule, identifiant existant', async () => {
  const demande = { status: 'pending', createdAt: serverTimestamp() };
  await assertFails(setDoc(doc(anonyme(), 'resetRequests', 'inconnu'), demande));
  await assertFails(setDoc(doc(anonyme(), 'resetRequests', 'alice'), { ...demande, status: 'approved' }));
  await assertFails(setDoc(doc(anonyme(), 'resetRequests', 'alice'), { ...demande, tempPassword: 'x' }));
  await assertSucceeds(setDoc(doc(anonyme(), 'resetRequests', 'alice'), demande));
  await assertFails(setDoc(doc(anonyme(), 'resetRequests', 'alice'), demande));
});
test('mot de passe provisoire : lu par l’admin seul, validé par l’admin, effacé par l’intéressé', async () => {
  await sansRegles((db) => setDoc(doc(db, 'resetRequests', 'alice'), { status: 'pending', createdAt: new Date() }));
  for (const db of [anonyme(), base('alice'), base('bruno')]) {
    await assertFails(getDoc(doc(db, 'resetRequests', 'alice')));
    await assertFails(updateDoc(doc(db, 'resetRequests', 'alice'), { status: 'approved' }));
  }
  await assertFails(updateDoc(doc(base('chef'), 'resetRequests', 'alice'), { tempPassword: 'x' }));
  await assertSucceeds(updateDoc(doc(base('chef'), 'resetRequests', 'alice'), { status: 'approved' }));
  await assertSucceeds(getDocs(collection(base('chef'), 'resetRequests')));
  await assertFails(deleteDoc(doc(anonyme(), 'resetRequests', 'alice')));
  await assertFails(deleteDoc(doc(base('bruno'), 'resetRequests', 'alice')));
  await assertSucceeds(deleteDoc(doc(base('alice'), 'resetRequests', 'alice')));
});

test('notifications : chacun son appareil, vraie adresse, clé privée cachée', async () => {
  const appareil = (db, id, plus = {}) => setDoc(doc(db, 'devices', id), {
    uid: 'alice', endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'x', auth: 'y', welcomed: false, createdAt: serverTimestamp(), ...plus,
  });
  await assertSucceeds(appareil(base('alice'), 'alice_0f'));
  await assertSucceeds(appareil(base('alice'), 'alice_0f'));
  await assertSucceeds(getDoc(doc(base('alice'), 'devices', 'alice_0f')));
  await assertFails(appareil(base('alice'), 'bruno_0f'));
  await assertFails(appareil(base('alice'), 'alice_zz'));
  await assertFails(appareil(base('alice'), 'alice_0f', { uid: 'bruno' }));
  await assertFails(appareil(base('alice'), 'alice_0f', { endpoint: 'https://pirate.fr/x' }));
  await assertFails(appareil(base('alice'), 'alice_0f', { endpoint: 'https://fcm.googleapis.com.pirate.fr/x' }));
  await assertFails(appareil(base('alice'), 'alice_0f', { welcomed: true }));
  await assertFails(appareil(base('refuse'), 'refuse_0f', { uid: 'refuse' }));
  await assertFails(getDoc(doc(base('bruno'), 'devices', 'alice_0f')));
  await assertFails(getDoc(doc(base('chef'), 'devices', 'alice_0f')));
  await assertFails(deleteDoc(doc(base('bruno'), 'devices', 'alice_0f')));
  await assertSucceeds(deleteDoc(doc(base('alice'), 'devices', 'alice_0f')));
  await assertFails(getDoc(doc(base('chef'), 'secrets', 'push')));
  await assertSucceeds(getDoc(doc(base('alice'), 'config', 'push')));
  await assertFails(setDoc(doc(base('chef'), 'config', 'push'), { publicKey: 'x' }));
});
