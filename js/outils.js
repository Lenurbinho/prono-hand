// Petites fonctions partagées par tous les écrans.

/** Fabrique un élément. Les textes sont toujours insérés sans interprétation HTML. */
export function el(nom, attributs = {}, ...enfants) {
  const [balise, ...classes] = nom.split('.');
  const e = document.createElement(balise || 'div');
  if (classes.length) e.className = classes.join(' ');
  for (const [cle, valeur] of Object.entries(attributs)) {
    if (valeur === null || valeur === undefined || valeur === false) continue;
    if (cle.startsWith('on')) e.addEventListener(cle.slice(2), valeur);
    else if (valeur === true) e.setAttribute(cle, '');
    else e.setAttribute(cle, valeur);
  }
  e.append(...enfants.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}

/** Dessin SVG écrit dans le code (jamais de texte venant d'un joueur). */
export function dessin(svg, classe = '') {
  const boite = el(`span${classe ? `.${classe}` : ''}`, { 'aria-hidden': 'true' });
  boite.innerHTML = svg;
  return boite;
}

let minuterie;
export function annoncer(texte, genre = 'ok') {
  const zone = document.getElementById('annonce');
  zone.textContent = texte;
  zone.className = `visible ${genre}`;
  clearTimeout(minuterie);
  minuterie = setTimeout(() => { zone.className = ''; }, 3500);
}

const ZONE = { timeZone: 'Europe/Paris' };
const JOUR = new Intl.DateTimeFormat('fr-FR', { ...ZONE, weekday: 'long', day: 'numeric', month: 'long' });
const HEURE = new Intl.DateTimeFormat('fr-FR', { ...ZONE, hour: '2-digit', minute: '2-digit' });

export const jourLisible = (date) => {
  const t = JOUR.format(date).replace(/ 1 /, ' 1er ');
  return t[0].toUpperCase() + t.slice(1);
};
export const heureLisible = (date) => HEURE.format(date).replace(':', ' h ');
export const cote = (n) => n.toFixed(2).replace('.', ',');

/** « 2 j 4 h », « 3 h 12 min », « 4 min 09 s ». */
export function duree(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const j = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const min = Math.floor((s % 3600) / 60);
  if (j) return `${j} j ${h} h`;
  if (h) return `${h} h ${String(min).padStart(2, '0')} min`;
  return `${min} min ${String(s % 60).padStart(2, '0')} s`;
}

/** « Élodie B. » devient « elodieb ». */
export const normaliser = (texte) =>
  texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
