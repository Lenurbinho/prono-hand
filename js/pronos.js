// Écran « Pronos » : matchs d'une journée, choix 1 / N / 2 et bonus ×3.
import {
  collection, db, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, serverTimestamp, setDoc, where,
} from './firebase.js';
import { annoncer, cote, duree, el, heureLisible, jourLisible } from './outils.js';
import { enteteTerrain, lireJournees, lireMatch, navette, parHeure } from './navigation.js';
import { pointsDeLaCote } from '../scripts/jeu/points.mjs';

const ouvert = (m) =>
  !m.excluded && ['scheduled', 'postponed'].includes(m.status) && m.lockAt && m.lockAt > new Date();

/** Monte l'écran dans `zone`. Renvoie { arreter, majProfil }. */
export function ecranPronos(zone, uid, profilInitial, ouvrirRegles) {
  const bilansVus = new Set(); // l'animation du bilan ne joue qu'une fois par journée
  let profil = profilInitial;
  let journees = [];
  let index = -1;
  let matchs = [];
  let autres = new Map(); // matchs déplacés ou reportés d'autres journées, encore ouverts
  let bonus = null; // { matchId, ouvert }
  let stopJournee = () => {};
  let verrouConnu = '';
  let bonusEnCours = false;
  const pronos = new Map(); // matchId -> choix
  const envois = new Map(); // matchId -> 'envoi' | 'ok' | 'erreur'
  const enSuspens = new Set(); // matchs dont le choix n'est pas encore parti
  const devoiles = new Map(); // matchId -> pronos des joueurs (null pendant le chargement)
  let joueurs = null; // uid -> pseudo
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
        // Choix fait juste avant une coupure, pas encore reçu par Google.
        if (d.metadata.hasPendingWrites && !envois.has(m.id)) enSuspens.add(m.id);
        else enSuspens.delete(m.id);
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
    if (d.metadata.hasPendingWrites) return; // n'affiche le bonus qu'une fois reçu par Google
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
    journees = lireJournees(docs);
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
    arrets.push(onSnapshot(doc(db, 'bonuses', uid), { includeMetadataChanges: true }, suivreBonus, () => {}));
  }

  // ---------- Écriture ----------
  const refus = (e) =>
    e.code === 'permission-denied' ? 'Trop tard, ce match est verrouillé.' : 'Pas enregistré. Vérifie ta connexion.';

  async function choisir(m, choix) {
    if (!peutJouer()) return annoncer('Ton compte doit d’abord être validé par l’admin.', 'ko');
    if (!ouvert(m)) return annoncer('Trop tard, ce match est verrouillé.', 'ko');
    if (!navigator.onLine) return annoncer('Hors ligne : ton prono ne peut pas partir.', 'ko');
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
    if (bonusEnCours) return undefined;
    const actif = bonus?.matchId === m.id;
    if (!navigator.onLine) return annoncer('Hors ligne : ton bonus ne peut pas partir.', 'ko');
    bonusEnCours = true;
    try {
      const ref = doc(db, 'bonuses', uid);
      if (actif) await deleteDoc(ref);
      else await setDoc(ref, { matchId: m.id, updatedAt: serverTimestamp() });
      annoncer(actif ? 'Bonus retiré, tu peux encore t’en servir.' : 'Bonus ×3 posé. Modifiable jusqu’au verrouillage.');
    } catch (e) {
      annoncer(refus(e), 'ko');
    } finally {
      bonusEnCours = false;
    }
    return undefined;
  }

  // ---------- Pronos des autres (lisibles seulement après verrouillage) ----------
  async function devoiler(m) {
    if (devoiles.has(m.id)) {
      devoiles.delete(m.id);
      return dessiner();
    }
    devoiles.set(m.id, null);
    dessiner();
    try {
      joueurs ??= new Map((await getDocs(collection(db, 'users'))).docs.map((d) => [d.id, d.data().pseudo]));
      const { docs } = await getDocs(collection(db, 'matches', m.id, 'predictions'));
      devoiles.set(m.id, docs.map((d) => ({ uid: d.id, choice: d.data().choice, pseudo: joueurs.get(d.id) ?? 'Joueur' }))
        .sort((a, b) => a.pseudo.localeCompare(b.pseudo, 'fr')));
    } catch {
      devoiles.delete(m.id);
      annoncer('Impossible de charger les pronos.', 'ko');
    }
    return dessiner();
  }

  function pronosDesAutres(m) {
    if (!m.lockAt || m.lockAt > new Date() || m.status === 'cancelled') return null;
    const liste = devoiles.get(m.id);
    const ouvertIci = devoiles.has(m.id);
    const bouton = el('button.devoiler', {
      type: 'button', 'data-devoiler': m.id, 'aria-expanded': String(ouvertIci), onclick: () => devoiler(m),
    }, ouvertIci ? 'Masquer les pronos' : 'Voir les pronos des joueurs');
    if (!ouvertIci) return [bouton];
    if (!liste) return [bouton, el('p.note-pronos', {}, 'Chargement…')];
    if (!liste.length) return [bouton, el('p.note-pronos', {}, 'Personne n’a pronostiqué ce match.')];
    return [bouton, el('div.devoiles', {}, ['1', 'N', '2'].map((v) => {
      const noms = liste.filter((p) => p.choice === v);
      return el('div', { class: m.outcome === v ? 'gagnant' : '' },
        el('b', {}, `${v} · ${noms.length}`),
        noms.map((p) => el('span', { class: p.uid === uid ? 'moi' : '' }, p.pseudo)));
    }))];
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
      if (!choix) return el('span.etat', {}, 'Pas de prono');
      if (choix !== m.outcome) return el('span.etat.rate', {}, 'Raté');
      return el('span.etat.gagne', {}, `+${pointsGagnes(m)} pts`);
    }
    if (m.status === 'cancelled') return el('span.etat', {}, 'Annulé');
    if (!ouvert(m)) return el('span.etat', {}, { live: 'En cours', awaiting: 'Résultat attendu' }[m.status] ?? 'Verrouillé');
    if (envoi === 'envoi' || (!envoi && enSuspens.has(m.id))) return el('span.etat', {}, 'Envoi…');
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
      ligneBonus(m),
      pronosDesAutres(m));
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

  const pointsGagnes = (m) =>
    (pronos.get(m.id) === m.outcome ? pointsDeLaCote(m.frozenOdds?.[m.outcome] ?? 0) * (bonus?.matchId === m.id ? 3 : 1) : 0);

  /** « +126 pts, 3 bons sur 5 » dès qu'un match pronostiqué est terminé. */
  function bilan(aFaire) {
    const comptes = aFaire.filter((m) => m.outcome && pronos.get(m.id));
    if (!comptes.length) return null;
    const total = comptes.reduce((s, m) => s + pointsGagnes(m), 0);
    const bons = comptes.filter((m) => pronos.get(m.id) === m.outcome).length;
    const fini = aFaire.every((m) => m.outcome || m.status === 'cancelled');
    const cle = `${journees[index].number}-${total}`;
    const neuf = !bilansVus.has(cle);
    bilansVus.add(cle);
    return el('p', { class: neuf ? 'bilan neuf' : 'bilan' },
      el('b', {}, `+${total}`),
      el('span', {}, `${bons} ${bons > 1 ? 'bons' : 'bon'} sur ${comptes.length}${fini ? '' : ', en attendant la suite'}`));
  }

  /** Rappel quand la journée ferme bientôt et qu'il manque des pronos. */
  function rappel(aFaire) {
    const j = journees[index];
    const manque = aFaire.filter((m) => ouvert(m) && pronos.has(m.id) && !pronos.get(m.id)).length;
    const reste = j.lockAt ? j.lockAt - new Date() : 0;
    if (!peutJouer() || !manque || reste <= 0 || reste > 48 * 3_600_000) return null;
    return el('p.manque', {}, manque > 1 ? `Il te manque ${manque} pronos` : 'Il te manque 1 prono');
  }

  function entete() {
    const aFaire = matchs.filter((m) => !m.excluded);
    const faits = aFaire.filter((m) => pronos.get(m.id)).length;
    return enteteTerrain(
      navette(journees, index, ouvrirJournee),
      bilan(aFaire),
      el('p.decompte', { id: 'decompte' }),
      aFaire.length ? el('p.jauge', { 'aria-label': `${faits} pronos sur ${aFaire.length}` },
        aFaire.map((m) => el('i', { class: pronos.get(m.id) ? 'plein' : '' })), el('span', {}, `${faits}/${aFaire.length}`)) : null,
      rappel(aFaire));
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
    contenu.push(el('p.vers-regles', {}, el('button.lien', { type: 'button', onclick: ouvrirRegles }, 'Comment ça marche ?')));
    zone.replaceChildren(...contenu);
    // Garde la position du clavier après un nouveau dessin.
    if (focus.match) zone.querySelector(`[data-match="${focus.match}"][data-choix="${focus.choix}"]`)?.focus({ preventScroll: true });
    else if (focus.devoiler) zone.querySelector(`[data-devoiler="${focus.devoiler}"]`)?.focus({ preventScroll: true });
    else if (focus.bonus) zone.querySelector(`[data-bonus="${focus.bonus}"]`)?.focus({ preventScroll: true });
    majDecompte();
  }

  zone.replaceChildren(el('p.chargement', {}, 'Échauffement…'));
  demarrer().catch(() => zone.replaceChildren(el('p.chargement', {}, 'Impossible de charger le calendrier. Vérifie ta connexion.')));
  const horloge = setInterval(majDecompte, 1000);

  // Au retour du réseau, vérifie que les choix en suspens sont bien partis.
  const auRetour = () => {
    for (const id of enSuspens) { pronos.delete(id); envois.delete(id); }
    if (enSuspens.size) chargerPronos(tousLesMatchs());
  };
  addEventListener('online', auRetour);

  return {
    majProfil(p) { profil = p; dessiner(); },
    arreter() {
      clearInterval(horloge);
      removeEventListener('online', auRetour);
      stopJournee();
      for (const stop of arrets) stop();
    },
  };
}
