// Exécute le script Google avec de faux services Google.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const code = readFileSync(new URL('../google/declencheur.gs', import.meta.url), 'utf8');

function google({ reponse = 204, jeton = 'jeton-test', jour = 3, heure = 12, derniere } = {}) {
  const props = new Map([['GITHUB_TOKEN', jeton]].filter(([, v]) => v));
  if (derniere !== undefined) props.set('DERNIERE_SYNCHRO', String(derniere));
  const appels = [];
  const programmes = [];
  const ctx = vm.createContext({
    console: { log() {} }, Date, Number, String, JSON, Error,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (c) => props.get(c) ?? null, setProperty: (c, v) => props.set(c, v) }) },
    Utilities: { formatDate: (d, zone, f) => { assert.equal(zone, 'Europe/Paris'); return String(f === 'u' ? jour : heure); } },
    UrlFetchApp: { fetch: (url, options) => { appels.push({ url, options }); return { getResponseCode: () => reponse }; } },
    ScriptApp: {
      getProjectTriggers: () => [...programmes],
      deleteTrigger: (t) => programmes.splice(programmes.indexOf(t), 1),
      newTrigger: (nom) => ({ timeBased: () => ({ everyMinutes: (n) => ({ create: () => programmes.push({ n, getHandlerFunction: () => nom }) }) }) }),
    },
  });
  vm.runInContext(code, ctx);
  return { ctx, appels, programmes, props };
}

test('choix : week-end toutes les heures, semaine toutes les 4 h, rien la nuit', () => {
  const { choisir_ } = google().ctx;
  assert.equal(choisir_(6, 20, 60), 'synchro.yml');
  assert.equal(choisir_(6, 20, 30), 'admin.yml');
  assert.equal(choisir_(7, 0, 60), 'synchro.yml');
  assert.equal(choisir_(5, 18, 60), 'synchro.yml');
  assert.equal(choisir_(5, 12, 60), 'admin.yml');
  assert.equal(choisir_(2, 12, 240), 'synchro.yml');
  assert.equal(choisir_(2, 3, 999), null);
});

test('passage : bonne adresse, jeton dans l’en-tête seulement, mémoire à jour', () => {
  const g = google({ jour: 6, heure: 21, derniere: Date.now() - 3_600_000 });
  g.ctx.passage();
  assert.equal(g.appels.length, 1);
  const { url, options } = g.appels[0];
  assert.equal(url, 'https://api.github.com/repos/Lenurbinho/prono-hand/actions/workflows/synchro.yml/dispatches');
  assert.equal(options.headers.Authorization, 'Bearer jeton-test');
  assert.deepEqual(JSON.parse(options.payload), { ref: 'main' });
  g.ctx.passage();
  assert.match(g.appels[1].url, /admin\.yml/);
});

test('échec : message clair, sans le jeton, et nouvel essai au passage suivant', () => {
  for (const [reponse, motif] of [[401, /expiré/], [403, /droit/], [404, /droit/], [502, /502/]]) {
    const g = google({ reponse, jour: 6, derniere: 0 });
    assert.throws(() => g.ctx.passage(), (e) => motif.test(e.message) && !e.message.includes('jeton-test'));
    assert.equal(g.props.get('DERNIERE_SYNCHRO'), '0');
  }
  assert.throws(() => google({ jeton: null }).ctx.installer(), /GITHUB_TOKEN/);
});

test('installer deux fois ne programme qu’un seul passage', () => {
  const g = google();
  g.ctx.installer();
  g.ctx.installer();
  assert.equal(g.programmes.length, 1);
  assert.equal(g.programmes[0].n, 10);
  const refuse = google({ reponse: 401 });
  assert.throws(() => refuse.ctx.installer());
  assert.equal(refuse.programmes.length, 0);
});
