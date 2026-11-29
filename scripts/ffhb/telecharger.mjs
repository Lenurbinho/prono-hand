// Télécharge les pages FFHB et en extrait les données brutes.
//
// Le site range ses données dans la page elle-même, dans des balises
//   <smartfire-component name='…' attributes="{…JSON…}">
// Aucun navigateur ni point d'accès caché n'est nécessaire.

const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));

const ENTITES = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&', nbsp: ' ' };

export function decoderHtml(texte) {
  return texte.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (tout, hexa, decimal, nom) => {
    if (hexa) return String.fromCodePoint(parseInt(hexa, 16));
    if (decimal) return String.fromCodePoint(Number(decimal));
    return ENTITES[nom] ?? tout;
  });
}

/** Renvoie les données d'un composant de la page, ou lève une erreur claire. */
export function lireComposant(html, nom) {
  const balise = new RegExp(
    `<smartfire-component\\s+name=(['"])${nom}\\1\\s+attributes=(?:"([^"]*)"|'([^']*)')`,
  ).exec(html);
  if (!balise) throw new Error(`Composant « ${nom} » introuvable : la page FFHB a peut-être changé.`);
  try {
    return JSON.parse(decoderHtml(balise[2] ?? balise[3]));
  } catch (cause) {
    throw new Error(`Composant « ${nom} » illisible : la page FFHB a peut-être changé.`, { cause });
  }
}

async function telechargerPage(url, essais = 3) {
  for (let essai = 1; ; essai++) {
    try {
      const reponse = await fetch(url, {
        headers: { 'user-agent': 'Mozilla/5.0', 'accept-language': 'fr' },
        signal: AbortSignal.timeout(30_000),
      });
      if (!reponse.ok) throw new Error(`réponse ${reponse.status}`);
      return await reponse.text();
    } catch (cause) {
      if (essai === essais) {
        throw new Error(`Page FFHB inaccessible (${cause.message}) : ${url}`, { cause });
      }
      await attendre(2000 * essai);
    }
  }
}

/** Récupère toute la poule : journées, équipes, matchs et classement. */
export async function telechargerPoule(pouleUrl, { suivi = () => {} } = {}) {
  const accueil = await telechargerPage(pouleUrl);
  const { poule } = lireComposant(accueil, 'competitions---rencontre-list');
  const { equipes } = lireComposant(accueil, 'competitions---calendar-button');
  const journees = JSON.parse(poule.journees);

  const rencontres = [];
  for (const { journee_numero: numero } of journees) {
    await attendre(300); // ne pas bousculer le site de la fédération
    const page = await telechargerPage(`${pouleUrl}journee-${numero}/`);
    const liste = lireComposant(page, 'competitions---rencontre-list');
    if (Number(liste.selected_numero_journee) !== Number(numero)) {
      throw new Error(`La page de la journée ${numero} affiche la journée ${liste.selected_numero_journee}.`);
    }
    rencontres.push(...liste.rencontres);
    suivi(`Journée ${numero} : ${liste.rencontres.length} matchs`);
  }

  const pageClassement = await telechargerPage(`${pouleUrl}classements/`);
  const { classements } = lireComposant(pageClassement, 'competitions---classement');

  return { poule, equipes, journees, rencontres, classements };
}
