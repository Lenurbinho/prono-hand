// Écran « Pronos » : matchs d'une journée, choix 1 / N / 2 et bonus ×3.
import {
  collection, db, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, serverTimestamp, setDoc, where,
} from './firebase.js';
import { annoncer, cote, dessin, duree, el, heureLisible, jourLisible } from './outils.js';
import { pointsDeLaCote } from '../scripts/jeu/points.mjs';

const TERRAIN = `<svg viewBox="0 0 400 170" preserveAspectRatio="xMidYMin slice"><g fill="none" stroke="currentColor" stroke-width="3"><path d="M60 0c0 80 60 125 140 125S340 80 340 0"/><path stroke-dasharray="14 11" d="M8 0c0 105 80 160 192 160S392 105 392 0"/></g></svg>`;
const FLECHE = `<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="3" d="M15 4l-8 8 8 8"/></svg>`;

const enDate = (t) => t?.toDate?.() ?? null;
const ouvert = (m) =>
  !m.excluded && ['scheduled', 'postponed'].includes(m.status) && m.lockAt && m.lockAt > new Date();
const lireMatch = (d) => {
  const m = { id: d.id, ...d.data() };
  return { ...m, kickoff: enDate(m.kickoff), lockAt: enDate(m.lockAt) };
};
const parHeure = (a, b) => (a.kickoff ?? Infinity) - (b.kickoff ?? Infinity) || a.id.localeCompare(b.id);

/** Monte l'écran dans `zone`. Renvoie { arreter, majProfil }. */
export function ecranPronos(zone, uid, profilInitial) {
  let profil = profilInitial;
  let journees = [];
  let index = -1;
  let matchs = [];
  let autres = new Map(); // matchs déplacés ou reportés d'autres journées, encore ouverts
  let bonus = null; // { matchId, ouvert }
  let stopJournee = () => {};
  let verrouConnu = '';
  const pronos = new Map(); // matchId -> choix
  const envois = new Map(); // matchId -> 'envoi' | 'ok' | 'erreur'
  const arrets = [];

  const peutJouer = () => profil.status === 'approved';
  const tousLesMatchs = () => [...matchs, ...autres.values()];
  // Version à jour du match qui porte le bonus, s'il est à l'écran.
  const matchBonus = () => tousLesMatchs().find((m) => m.id === bonus.matchId) ?? bonus.match;

  // ---------- Lecture ----------
  async function chargerPronos(liste) {
    const manquants = liste.filter((m) => !m.excluded && !pronos.has(m.id));
    for (const m of manquants) pronos.set(m.id, null);
    await Promise.all(manquants.map(async (m) => {
      try {
        const d = await getDoc(doc(db, 'matches', m.id, 'predictions', uid));
        // Ne pas écraser un choix fait pendant le chargement.
        if (!envois.has(m.id)) pronos.set(m.id, d.data()?.choice ?? null);
      } catch {
        pronos.delete(m.id);
      }
    }));
    dessiner();
  }

  function ouvrirJournee(i) {
    index = i;
    matchs = [];
    stopJournee();
    dessiner();
    stopJournee = onSnapshot(
      query(collection(db, 'matches'), where('journee', '==', journees[i].number)),
      (s) => {
        matchs = s.docs.map(lireMatch).sort(parHeure);
        dessiner();
        chargerPronos(matchs);
      },
      () => annoncer('Impossible de charger les matchs.', 'ko'),
    );
  }

  async function suivreBonus(d) {
    const matchId = d.data()?.matchId;
    if (!matchId) bonus = null;
    else {
      const local = tousLesMatchs().find((m) => m.id === matchId);
      const m = local ?? lireMatch(await getDoc(doc(db, 'matches', matchId)));
      bonus = { matchId, match: m };
    }
    dessiner();
  }

  async function demarrer() {
    const { docs } = await getDocs(collection(db, 'journees'));
    journees = docs
      .map((d) => ({ ...d.data(), lockAt: enDate(d.data().lockAt) }))
      .sort((a, b) => a.number - b.number);
    if (!journees.length) {
      zone.replaceChildren(el('p.chargement', {}, 'Le calendrier arrive bientôt.'));
      return;
    }
    const prochaine = journees.findIndex((j) => j.lockAt && j.lockAt > new Date());
    ouvrirJournee(prochaine >= 0 ? prochaine : journees.length - 1);

    for (const filtre of [where('rescheduled', '==', true), where('status', '==', 'postponed')]) {
      arrets.push(onSnapshot(query(collection(db, 'matches'), filtre), (s) => {
        for (const c of s.docChanges()) {
          if (c.type !== 'removed') autres.set(c.doc.id, lireMatch(c.doc));
          else {
            const m = autres.get(c.doc.id);
            // Un match peut quitter un filtre tout en restant dans l'autre.
            if (m && !(c.doc.data().rescheduled || c.doc.data().status === 'postponed')) autres.delete(c.doc.id);
          }
        }
        const visibles = [...autres.values()].filter(ouvert);
        dessiner();
        chargerPronos(visibles);
      }, () => {}));
    }
    arrets.push(onSnapshot(doc(db, 'bonuses', uid), suivreBonus, () => {}));
  }

  // ---------- Écriture ----------
  const refus = (e) =>
    e.code === 'permission-denied' ? 'Trop tard, ce match est verrouillé.' : 'Pas enregistré. Vérifie ta connexion.';

  async function choisir(m, choix) {
    if (!peutJouer()) return annoncer('Ton compte doit d’abord être validé par l’admin.', 'ko');
    if (!ouvert(m)) return annoncer('Trop tard, ce match est verrouillé.', 'ko');
    if (pronos.get(m.id) === choix || envois.get(m.id) === 'envoi') return undefined;
    const avant = pronos.get(m.id) ?? null;
    pronos.set(m.id, choix);
    envois.set(m.id, 'envoi');
    dessiner();
    try {
      await setDoc(doc(db, 'matches', m.id, 'predictions', uid), { choice: choix, updatedAt: serverTimestamp() });
      envois.set(m.id, 'ok');
    } catch (e) {
      pronos.set(m.id, avant);
      envois.set(m.id, 'erreur');
      annoncer(refus(e), 'ko');
    }
    return dessiner();
  }

  async function basculerBonus(m) {
    const actif = bonus?.matchId === m.id;
    try {
      const ref = doc(db, 'bonuses', uid);
      if (actif) await deleteDoc(ref);
      else await setDoc(ref, { matchId: m.id, updatedAt: serverTimestamp() });
      annoncer(actif ? 'Bonus retiré, tu peux encore t’en servir.' : 'Bonus ×3 posé. Modifiable jusqu’au verrouillage.');
    } catch (e) {
      annoncer(refus(e), 'ko');
    }
  }

  // ---------- Affichage ----------
  function tuile(m, valeur, libelle, actif) {
    const choix = pronos.get(m.id);
    const c = (m.frozenOdds ?? m.odds)?.[valeur];
    const x3 = bonus?.matchId === m.id ? 3 : 1;
    const etat = [];
    if (choix === valeur) etat.push('choisi');
    if (m.outcome) etat.push(m.outcome === valeur ? 'gagnant' : 'perdant');
    return el('button.tuile', {
      type: 'button',
      class: ['tuile', ...etat].join(' '),
      disabled: !actif,
      'aria-pressed': String(choix === valeur),
      'aria-label': c ? `${libelle}, ${pointsDeLaCote(c) * x3} points, cote ${cote(c)}` : libelle,
      'data-match': m.id,
      'data-choix': valeur,
      onclick: () => choisir(m, valeur),
    },
    el('span.signe', {}, valeur),
    el('span.gain', {}, c ? `+${pointsDeLaCote(c) * x3}` : '–'),
    el('span.cote', {}, c ? `cote ${cote(c)}` : 'sans cote'));
  }

  function ligneBonus(m) {
    if (!peutJouer() || !pronos.get(m.id)) return null;
    const ici = bonus?.matchId === m.id;
    if (!ouvert(m)) return ici ? el('p.bonus.fige', {}, 'Bonus ×3 joué sur ce match') : null;
    if (bonus && !ici && !ouvert(matchBonus())) return null; // déjà consommé
    const texte = ici ? 'Bonus ×3 posé ici · retirer' : bonus ? 'Déplacer mon bonus ×3 ici' : 'Jouer mon bonus ×3';
    return el('button.bonus', {
      type: 'button', class: ici ? 'bonus actif' : 'bonus', 'data-bonus': m.id, 'aria-pressed': String(ici),
      onclick: () => basculerBonus(m),
    }, texte);
  }

  function etatMatch(m) {
    const envoi = envois.get(m.id);
    if (m.outcome) {
      const choix = pronos.get(m.id);
      const c = m.frozenOdds?.[choix];
      if (!choix) return el('span.etat', {}, 'Pas de prono');
      if (choix !== m.outcome) return el('span.etat.rate', {}, 'Raté');
      return el('span.etat.gagne', {}, `+${pointsDeLaCote(c ?? 0) * (bonus?.matchId === m.id ? 3 : 1)} pts`);
    }
    if (m.status === 'cancelled') return el('span.etat', {}, 'Annulé');
    if (!ouvert(m)) return el('span.etat', {}, { live: 'En cours', awaiting: 'Résultat attendu' }[m.status] ?? 'Verrouillé');
    if (envoi === 'envoi') return el('span.etat', {}, 'Envoi…');
    if (pronos.get(m.id)) return el('span.etat.ok', {}, 'Enregistré');
    return null;
  }

  function scoreOuHeure(m) {
    if (m.resultType === 'forfeit') return el('span.heure', {}, 'Forfait');
    if (m.resultType === 'penalty') return el('span.heure', {}, 'Pénalité');
    if (m.homeScore !== null && m.awayScore !== null) return el('span.score', {}, `${m.homeScore} – ${m.awayScore}`);
    if (m.status === 'postponed') return el('span.heure', {}, 'Reporté');
    return el('span.heure', {}, m.kickoff ? heureLisible(m.kickoff) : 'Heure à fixer');
  }

  function carte(m, avecJournee) {
    const actif = peutJouer() && ouvert(m);
    return el('article.match', { 'data-id': m.id },
      el('div.entete', {},
        scoreOuHeure(m),
        avecJournee ? el('span.rappel', {}, `Journée ${m.journee}${m.kickoff ? ` · ${jourLisible(m.kickoff)}` : ''}`) : null,
        etatMatch(m)),
      el('div.affiche', {}, el('span.dom', {}, m.home), el('span.contre', { 'aria-hidden': 'true' }, ''), el('span.ext', {}, m.away)),
      el('div.choix', { role: 'group', 'aria-label': `${m.home} contre ${m.away}` },
        tuile(m, '1', `Victoire ${m.home}`, actif),
        tuile(m, 'N', 'Match nul', actif),
        tuile(m, '2', `Victoire ${m.away}`, actif)),
      ligneBonus(m));
  }

  function bandeauEmeraude(m) {
    const suite = m.outcome || m.homeScore !== null
      ? scoreOuHeure(m)
      : el('span.heure', {}, m.kickoff ? `${jourLisible(m.kickoff)}, ${heureLisible(m.kickoff)}` : 'Date à fixer');
    return el('aside.emeraude', {},
      el('span.titre', {}, 'Le match d’Émeraude 2'),
      el('span.equipes', {}, `${m.home} – ${m.away}`), suite,
      el('span.note', {}, 'Pas de prono : celui-là se joue sur le terrain.'));
  }

  function entete() {
    const j = journees[index];
    const bouton = (pas, libelle) => el('button.fleche', {
      type: 'button', 'aria-label': libelle, disabled: !journees[index + pas], class: pas > 0 ? 'fleche droite' : 'fleche',
      onclick: () => ouvrirJournee(index + pas),
    }, dessin(FLECHE));
    const aFaire = matchs.filter((m) => !m.excluded);
    const faits = aFaire.filter((m) => pronos.get(m.id)).length;
    return el('header.terrain', {},
      dessin(TERRAIN, 'lignes'),
      el('div.navette', {}, bouton(-1, 'Journée précédente'),
        el('h1', {}, el('small', {}, 'Journée'), String(j.number)), bouton(1, 'Journée suivante')),
      el('p.decompte', { id: 'decompte' }),
      aFaire.length ? el('p.jauge', { 'aria-label': `${faits} pronos sur ${aFaire.length}` },
        aFaire.map((m) => el('i', { class: pronos.get(m.id) ? 'plein' : '' })), el('span', {}, `${faits}/${aFaire.length}`)) : null);
  }

  function majDecompte() {
    const p = document.getElementById('decompte');
    const j = journees[index];
    if (!p || !j) return;
    const reste = j.lockAt ? j.lockAt - new Date() : 0;
    p.textContent = reste > 0 ? `Verrouillage dans ${duree(reste)}` : 'Journée verrouillée';
    // Redessine à l'instant où un match se verrouille.
    const etat = tousLesMatchs().map((m) => (ouvert(m) ? 1 : 0)).join('');
    const change = verrouConnu !== etat;
    verrouConnu = etat; // avant de redessiner, sinon les deux fonctions s'appellent sans fin
    if (change) dessiner();
  }

  function dessiner() {
    if (index < 0) return;
    const focus = document.activeElement?.dataset ?? {};
    const contenu = [entete()];
    if (profil.status === 'pending') {
      contenu.push(el('p.attente', {}, 'Compte en attente : tu pourras pronostiquer dès que l’admin t’aura validé.'));
    }
    const consomme = bonus && !ouvert(matchBonus());
    if (peutJouer() && !consomme) {
      contenu.push(el('p.rappel-bonus', {}, bonus
        ? `Ton bonus ×3 : ${matchBonus().home} – ${matchBonus().away}`
        : 'Bonus ×3 disponible, une seule fois dans la saison.'));
    }
    if (!matchs.length) contenu.push(el('p.chargement', {}, 'Chargement des matchs…'));

    let jour = '';
    for (const m of matchs.filter((x) => !x.excluded)) {
      const t = m.kickoff ? jourLisible(m.kickoff) : 'Date à fixer';
      if (t !== jour) contenu.push(el('h2.jour', {}, t));
      jour = t;
      contenu.push(carte(m));
    }
    contenu.push(...matchs.filter((m) => m.excluded).map(bandeauEmeraude));

    const ailleurs = [...autres.values()].filter((m) => ouvert(m) && m.journee !== journees[index].number).sort(parHeure);
    if (ailleurs.length) {
      contenu.push(el('h2.jour', {}, 'Matchs déplacés à pronostiquer'), ...ailleurs.map((m) => carte(m, true)));
    }
    zone.replaceChildren(...contenu);
    // Garde la position du clavier après un nouveau dessin.
    if (focus.match) zone.querySelector(`[data-match="${focus.match}"][data-choix="${focus.choix}"]`)?.focus({ preventScroll: true });
    else if (focus.bonus) zone.querySelector(`[data-bonus="${focus.bonus}"]`)?.focus({ preventScroll: true });
    majDecompte();
  }

  zone.replaceChildren(el('p.chargement', {}, 'Échauffement…'));
  demarrer().catch(() => zone.replaceChildren(el('p.chargement', {}, 'Impossible de charger le calendrier. Vérifie ta connexion.')));
  const horloge = setInterval(majDecompte, 1000);

  return {
    majProfil(p) { profil = p; dessiner(); },
    arreter() {
      clearInterval(horloge);
      stopJournee();
      for (const stop of arrets) stop();
    },
  };
}
