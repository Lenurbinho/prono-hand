// Sert l'appli en local et ouvre un navigateur de la taille d'un téléphone.
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('À lancer sur l’émulateur uniquement.');
const RACINE = new URL('../../', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

export async function vider(db) {
  for (const c of await db.listCollections()) await db.recursiveDelete(c);
}

export async function ouvrirNavigateur(port) {
  await mkdir('captures', { recursive: true });
  const serveur = createServer(async (req, res) => {
    const chemin = normalize(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html');
    try {
      const corps = await readFile(join(RACINE, chemin));
      res.writeHead(200, { 'content-type': TYPES[extname(chemin)] ?? 'application/octet-stream' }).end(corps);
    } catch {
      res.writeHead(404).end();
    }
  }).listen(port, '127.0.0.1');
  const navigateur = await chromium.launch();
  const erreurs = [];
  const nouvellePage = async () => {
    const contexte = await navigateur.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'fr-FR' });
    const page = await contexte.newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (e) => erreurs.push(e.message));
    await page.goto(`http://127.0.0.1:${port}/?emulateur`);
    return page;
  };
  const page = await nouvellePage();
  return {
    page,
    nouvellePage,
    erreurs,
    photo: (nom) => page.screenshot({ path: `captures/${nom}.png`, fullPage: true }),
    async fermer() {
      await navigateur.close();
      serveur.close();
    },
  };
}
