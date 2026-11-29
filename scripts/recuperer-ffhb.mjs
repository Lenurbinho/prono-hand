// Récupère le championnat sur le site FFHB et l'écrit dans data/.
// Utilisation : npm run ffhb
//
// En cas de problème, le script s'arrête avec un message et ne touche pas
// aux fichiers déjà présents.

import { mkdir, writeFile } from 'node:fs/promises';
import { POULE_URL } from './ffhb/config.mjs';
import { telechargerPoule } from './ffhb/telecharger.mjs';
import { transformer } from './ffhb/transformer.mjs';
import { ecrireResume } from './ffhb/resume.mjs';

const DOSSIER = new URL('../data/', import.meta.url);

try {
  const brut = await telechargerPoule(POULE_URL, { suivi: console.log });
  const maintenant = new Date();
  const donnees = { fetchedAt: maintenant.toISOString(), ...transformer(brut, maintenant) };
  const resume = ecrireResume(donnees);

  await mkdir(DOSSIER, { recursive: true });
  await writeFile(new URL('championnat.json', DOSSIER), `${JSON.stringify(donnees, null, 2)}\n`);
  await writeFile(new URL('resume.md', DOSSIER), resume);

  const compte = Object.groupBy(donnees.matches, (m) => m.status);
  console.log(`\nOK : ${donnees.matches.length} matchs, ${donnees.teams.length} équipes.`);
  for (const [statut, liste] of Object.entries(compte)) console.log(`  ${statut} : ${liste.length}`);
  console.log(`Alertes : ${donnees.warnings.length}`);
  for (const alerte of donnees.warnings) console.log(`  - ${alerte}`);
} catch (erreur) {
  console.error(`\nÉCHEC de la récupération FFHB : ${erreur.message}`);
  process.exitCode = 1;
}
