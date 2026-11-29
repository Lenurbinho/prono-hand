// Vérifie que les scripts lancés par GitHub se chargent (bibliothèques comprises).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import * as webpush from 'web-push';

test('les scripts se chargent', async () => {
  for (const f of ['alertes', 'motsdepasse', 'push', 'rappels', 'synchro']) {
    await import(`../scripts/jeu/${f}.mjs`);
  }
});

test('une notification se chiffre et se signe', () => {
  const cles = webpush.generateVAPIDKeys();
  const tel = createECDH('prime256v1');
  tel.generateKeys();
  const r = webpush.generateRequestDetails(
    { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: tel.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } },
    '{"title":"Essai"}',
    { TTL: 60, urgency: 'high', vapidDetails: { subject: 'https://lenurbinho.github.io/prono-hand/', ...cles } },
  );
  assert.match(r.headers.Authorization, /^vapid t=/);
  assert.ok(r.body.length > 80);
});
