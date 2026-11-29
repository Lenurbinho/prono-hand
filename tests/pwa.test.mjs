import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const existe = (f) => existsSync(new URL(`../${f}`, import.meta.url));
const sw = lire('sw.js');

test('hors ligne : tous les fichiers de l’appli sont en réserve', () => {
  for (const f of readdirSync(new URL('../js/', import.meta.url))) assert.ok(sw.includes(`'js/${f}'`), f);
  const bloc = sw.slice(sw.indexOf('FICHIERS = ['), sw.indexOf('];'));
  for (const [, f] of bloc.matchAll(/'([^']+)'/g)) assert.ok(f === './' || existe(f), f);
});

test('hors ligne : même version de Firebase que l’appli', () => {
  const version = /firebasejs\/([\d.]+)\//;
  assert.equal(version.exec(sw)[1], version.exec(lire('js/firebase.js'))[1]);
});

test('manifeste : icônes présentes', () => {
  const m = JSON.parse(lire('manifest.webmanifest'));
  for (const i of m.icons) assert.ok(existe(i.src), i.src);
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  assert.ok(existe('icones/apple-180.png'));
});
