// Installation sur l'écran d'accueil, et bandeau hors ligne.
import { el } from './outils.js';

let invitation = null; // proposée par Chrome sur Android
const ecouteurs = new Set();
const prevenir = () => ecouteurs.forEach((f) => f());

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // on affiche notre propre bouton, dans le profil
  invitation = e;
  prevenir();
});
addEventListener('appinstalled', () => { invitation = null; prevenir(); });

export const installee = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const iPhone = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Bloc « Installer l'appli ». Renvoie { bloc, arreter }. */
export function blocInstallation() {
  const bloc = el('div', {});
  const dessiner = () => {
    if (installee()) return bloc.replaceChildren();
    let contenu;
    if (invitation) {
      contenu = [el('button.principal', {
        type: 'button',
        async onclick() {
          const i = invitation;
          invitation = null;
          await i.prompt();
          dessiner();
        },
      }, 'Installer')];
    } else if (iPhone()) {
      contenu = [el('ol', {},
        el('li', {}, 'Ouvre cette page dans Safari.'),
        el('li', {}, 'Touche le bouton Partager (un carré avec une flèche vers le haut).'),
        el('li', {}, 'Choisis « Sur l’écran d’accueil », puis Ajouter.'))];
    } else {
      contenu = [el('ol', {},
        el('li', {}, 'Ouvre cette page dans Chrome.'),
        el('li', {}, 'Touche le menu ⋮ en haut à droite.'),
        el('li', {}, 'Choisis « Ajouter à l’écran d’accueil » ou « Installer l’application ».'))];
    }
    return bloc.replaceChildren(el('section.installer', {}, el('h2', {}, 'Mettre l’appli sur l’écran d’accueil'), contenu));
  };
  ecouteurs.add(dessiner);
  dessiner();
  return { bloc, arreter: () => ecouteurs.delete(dessiner) };
}

export function preparerAppli() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  const bandeau = el('p.hors-ligne', { role: 'status' });
  document.body.prepend(bandeau);
  const maj = () => {
    bandeau.textContent = navigator.onLine ? '' : 'Hors ligne : les infos peuvent dater et les pronos ne partent pas.';
  };
  addEventListener('online', maj);
  addEventListener('offline', maj);
  maj();
}
