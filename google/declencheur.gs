// Déclencheur Google Apps Script pour Prono Émeraude.
// Google lance les mises à jour GitHub à l'heure, car GitHub a des heures de retard.
// Installation : docs/guide-declencheur.md
//
// Le jeton GitHub n'est PAS dans ce fichier : il est dans les propriétés du script
// (Paramètres du projet > Propriétés du script > GITHUB_TOKEN).

var DEPOT = 'Lenurbinho/prono-hand';

/** À lancer une seule fois, à la main : vérifie le jeton et programme les passages. */
function installer() {
  lancer_('synchro.yml');
  PropertiesService.getScriptProperties().setProperty('DERNIERE_SYNCHRO', String(Date.now()));
  desinstaller();
  ScriptApp.newTrigger('passage').timeBased().everyMinutes(10).create();
  console.log('Installé. La synchro vient d’être lancée sur GitHub.');
}

/** Pour tout arrêter. */
function desinstaller() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'passage') ScriptApp.deleteTrigger(t);
  });
}

/** Lancé par Google toutes les 10 minutes. */
function passage() {
  var maintenant = new Date();
  var jour = Number(Utilities.formatDate(maintenant, 'Europe/Paris', 'u')); // 1 = lundi, 7 = dimanche
  var heure = Number(Utilities.formatDate(maintenant, 'Europe/Paris', 'H'));
  var memoire = PropertiesService.getScriptProperties();
  var derniere = Number(memoire.getProperty('DERNIERE_SYNCHRO')) || 0;

  var action = choisir_(jour, heure, (maintenant.getTime() - derniere) / 60000);
  if (!action) return;
  lancer_(action);
  if (action === 'synchro.yml') memoire.setProperty('DERNIERE_SYNCHRO', String(maintenant.getTime()));
}

/** Choisit quoi lancer : la synchro complète, les demandes de l'admin, ou rien. */
function choisir_(jour, heure, minutesDepuisSynchro) {
  if (heure >= 1 && heure < 7) return null; // la nuit
  var jourDeMatch = jour >= 6 || (jour === 5 && heure >= 17);
  var ecart = jourDeMatch ? 55 : 235; // environ 1 h le week-end, 4 h en semaine
  return minutesDepuisSynchro >= ecart ? 'synchro.yml' : 'admin.yml';
}

/** Appuie sur « Run workflow » à ta place. */
function lancer_(fichier) {
  var jeton = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!jeton) throw new Error('Propriété GITHUB_TOKEN absente (guide, partie 3).');
  var reponse = UrlFetchApp.fetch(
    'https://api.github.com/repos/' + DEPOT + '/actions/workflows/' + fichier + '/dispatches',
    {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: 'Bearer ' + jeton.trim(),
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      },
      payload: JSON.stringify({ ref: 'main' }),
      muteHttpExceptions: true
    }
  );
  var code = reponse.getResponseCode();
  if (code >= 200 && code < 300) return;
  if (code === 401) throw new Error('Jeton GitHub refusé : expiré ou mal copié (guide, parties 1 et 3).');
  if (code === 403 || code === 404) throw new Error('Jeton sans le droit « Actions : lecture et écriture » sur prono-hand (guide, partie 1).');
  throw new Error('GitHub a répondu ' + code + ', nouvel essai dans 10 minutes.');
}
