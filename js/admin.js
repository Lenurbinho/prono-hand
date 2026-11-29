// Espace admin : inscrits, mots de passe oubliés, correction des matchs, synchro.
// Les droits sont vérifiés par les règles Firestore, pas seulement par cet écran.
import {
  collection, db, deleteDoc, doc, getDocs, onSnapshot, query, serverTimestamp, setDoc, Timestamp, updateDoc, where,
} from './firebase.js';
import { annoncer, el, heureLisible, jourLisible } from './outils.js';
import { bascule, enDate, enteteTitre, lireJournees, lireMatch, parHeure } from './navigation.js';

const ACTIONS = 'https://github.com/Lenurbinho/prono-hand/actions/workflows/';
const STATUTS = { pending: 'En attente', approved: 'Validé', refused: 'Refusé' };

/** Suit ce qui attend l'admin : appelle `rendu(nombre)`. */
export function suivreAFaire(rendu) {
  let inscrits = 0;
  let demandes = 0;
  const maj = () => rendu(inscrits + demandes);
  const stops = [
    onSnapshot(query(collection(db, 'users'), where('status', '==', 'pending')), (s) => { inscrits = s.size; maj(); }, () => {}),
    onSnapshot(query(collection(db, 'resetRequests'), where('status', 'in', ['pending', 'ready'])), (s) => { demandes = s.size; maj(); }, () => {}),
  ];
  return () => stops.forEach((stop) => stop());
}

/** Lance une écriture, bloque le bouton et annonce le résultat. */
async function agir(bouton, action, reussite) {
  if (bouton) bouton.disabled = true;
  try {
    await action();
    annoncer(reussite);
    return true;
  } catch (e) {
    annoncer(e.code === 'permission-denied' ? 'Refusé : tu n’as pas les droits pour ça.' : e.code ? 'Pas enregistré. Vérifie ta connexion.' : e.message, 'ko');
    return false;
  } finally {
    if (bouton) bouton.disabled = false;
  }
}
const bouton = (texte, action, reussite, classe = 'petit') =>
  el('button', { type: 'button', class: classe, onclick: (e) => agir(e.currentTarget, action, reussite) }, texte);

const relancer = () => setDoc(doc(db, 'commands', 'recalc'), { requestedAt: serverTimestamp() });
const moment = (date) => (date ? `${jourLisible(date)} à ${heureLisible(date)}` : 'jamais');

// ---------- Inscrits ----------
function vueJoueurs(zone) {
  return onSnapshot(collection(db, 'users'), (s) => {
    const joueurs = s.docs.map((d) => ({ uid: d.id, ...d.data() }))
      .sort((a, b) => a.pseudo.localeCompare(b.pseudo, 'fr'));
    const changer = (j, champs) => () => updateDoc(doc(db, 'users', j.uid), champs);
    const fiche = (j) => {
      const nom = el('input', { value: j.pseudo, maxlength: 20, 'aria-label': `Pseudo de ${j.pseudo}` });
      return el('li', { 'data-inscrit': j.identifiant },
        el('div.qui', {}, el('b', {}, j.pseudo), el('small', {}, `identifiant : ${j.identifiant} · ${STATUTS[j.status]}`)),
        el('div.gestes', {},
          j.status !== 'approved' && bouton('Valider', changer(j, { status: 'approved' }), `${j.pseudo} peut jouer.`, 'petit fort'),
          j.status !== 'refused' && bouton(j.status === 'approved' ? 'Exclure' : 'Refuser', changer(j, { status: 'refused' }), `${j.pseudo} n’a plus accès.`)),
        el('details', {}, el('summary', {}, 'Changer le pseudo'),
          el('div.renommer', {}, nom, bouton('Enregistrer', () => {
            const texte = nom.value.trim();
            if (texte.length < 2) throw new Error('Le pseudo doit faire au moins 2 caractères.');
            return updateDoc(doc(db, 'users', j.uid), { pseudo: texte });
          }, 'Pseudo changé.'))));
    };
    const groupe = (statut, titre) => {
      const liste = joueurs.filter((j) => j.status === statut);
      return liste.length ? [el('h2.jour', {}, `${titre} (${liste.length})`), el('ul.admin-liste', {}, liste.map(fiche))] : [];
    };
    const attente = groupe('pending', 'À valider');
    zone.replaceChildren(
      ...(attente.length ? attente : [el('p.vide', {}, 'Personne n’attend de validation.')]),
      ...groupe('approved', 'Joueurs'), ...groupe('refused', 'Refusés'),
    );
  }, () => zone.replaceChildren(el('p.vide', {}, 'Impossible de charger les joueurs.')));
}

// ---------- Mots de passe oubliés ----------
function vueMotsDePasse(zone) {
  return onSnapshot(collection(db, 'resetRequests'), (s) => {
    const demandes = s.docs.map((d) => ({ id: d.id, ...d.data() }));
    const effacer = (d) => () => deleteDoc(doc(db, 'resetRequests', d.id));
    const fiche = (d) => {
      const tete = el('div.qui', {}, el('b', {}, d.id), el('small', {}, `demande : ${moment(enDate(d.createdAt))}`));
      let corps;
      if (d.status === 'pending') {
        corps = [el('p', {}, 'Vérifie que c’est bien cette personne qui te l’a demandé, de vive voix ou par message.'),
          el('div.gestes', {},
            bouton('C’est bien elle, valider', () => updateDoc(doc(db, 'resetRequests', d.id), { status: 'approved' }), 'Validé. Le mot de passe arrive.', 'petit fort'),
            bouton('Ignorer', effacer(d), 'Demande effacée.'))];
      } else if (d.status === 'approved') {
        corps = [el('p', {}, 'Mot de passe provisoire en préparation (10 minutes environ, parfois plus).'),
          el('a.lien', { href: `${ACTIONS}admin.yml`, target: '_blank', rel: 'noopener' }, 'Le faire tout de suite (Run workflow)')];
      } else if (d.status === 'ready') {
        corps = [el('p', {}, 'Donne-lui ce mot de passe provisoire. L’appli lui demandera d’en choisir un autre.'),
          el('output.provisoire', {}, d.tempPassword ?? ''),
          el('div.gestes', {},
            bouton('Copier', () => navigator.clipboard.writeText(d.tempPassword), 'Copié.'),
            bouton('Effacer', effacer(d), 'Effacé de la liste. Le mot de passe provisoire reste valable.'))];
      } else {
        corps = [el('p', {}, d.message ?? 'Cette demande n’a pas pu être traitée.'), el('div.gestes', {}, bouton('Effacer', effacer(d), 'Demande effacée.'))];
      }
      return el('li', { 'data-demande': d.id }, tete, corps);
    };
    zone.replaceChildren(demandes.length
      ? el('ul.admin-liste', {}, demandes.map(fiche))
      : el('p.vide', {}, 'Aucune demande de mot de passe.'));
  }, () => zone.replaceChildren(el('p.vide', {}, 'Impossible de charger les demandes.')));
}

// ---------- Correction des matchs ----------
const pourChamp = (date) => {
  if (!date) return '';
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};

function correctionDepuis(form) {
  const v = Object.fromEntries(new FormData(form));
  const kickoff = v.kickoff ? Timestamp.fromDate(new Date(v.kickoff)) : null;
  const vide = { homeScore: null, awayScore: null, outcome: null, resultType: null, source: 'manual' };
  if (v.etat === 'scheduled') {
    if (!kickoff) throw new Error('Indique la date et l’heure. Si tu ne les connais pas, choisis « Reporté ».');
    return { ...vide, kickoff, status: 'scheduled' };
  }
  if (v.etat === 'postponed') return { ...vide, kickoff: null, status: 'postponed' };
  if (v.etat === 'cancelled') return { ...vide, kickoff, status: 'cancelled' };
  if (v.etat === 'forfait1' || v.etat === 'forfait2') {
    return { ...vide, kickoff, status: 'finished', resultType: 'forfeit', outcome: v.etat === 'forfait1' ? '2' : '1' };
  }
  if (!/^\d{1,2}$/.test(v.homeScore) || !/^\d{1,2}$/.test(v.awayScore)) throw new Error('Indique les deux scores.');
  const a = Number(v.homeScore);
  const b = Number(v.awayScore);
  return {
    kickoff, status: 'finished', homeScore: a, awayScore: b, resultType: 'normal', source: 'manual',
    outcome: a > b ? '1' : a < b ? '2' : 'N',
  };
}

function formulaireMatch(m, fermer) {
  const etatActuel = m.resultType === 'forfeit' ? (m.outcome === '2' ? 'forfait1' : 'forfait2')
    : m.status === 'finished' ? 'finished'
      : ['postponed', 'cancelled'].includes(m.status) ? m.status : 'scheduled';
  const etat = el('select', { name: 'etat' }, [
    ['scheduled', 'À jouer (changer la date)'], ['finished', 'Terminé'], ['postponed', 'Reporté, date inconnue'],
    ['cancelled', 'Annulé (aucun point, bonus rendu)'],
    ['forfait1', `Forfait de ${m.home}`], ['forfait2', `Forfait de ${m.away}`],
  ].map(([val, texte]) => el('option', { value: val, selected: val === etatActuel }, texte)));
  const date = el('label.champ', {}, el('span.libelle', {}, 'Date et heure'),
    el('input', { type: 'datetime-local', name: 'kickoff', value: pourChamp(m.kickoff) }));
  const score = (nom, equipe, val) => el('label.champ', {}, el('span.libelle', {}, equipe),
    el('input', { name: nom, inputmode: 'numeric', maxlength: 2, value: val ?? '' }));
  const scores = el('div.scores', {}, score('homeScore', m.home, m.homeScore), score('awayScore', m.away, m.awayScore));
  const adapter = () => {
    scores.hidden = etat.value !== 'finished';
    date.hidden = etat.value !== 'scheduled';
  };
  etat.addEventListener('change', adapter);
  adapter();

  const form = el('form.formulaire.correction', {
    novalidate: true,
    async onsubmit(e) {
      e.preventDefault();
      const ok = await agir(e.submitter, async () => {
        await updateDoc(doc(db, 'matches', m.id), correctionDepuis(form));
        await relancer();
      }, 'Corrigé. Les points seront refaits à la prochaine mise à jour.');
      if (ok) fermer();
    },
  },
  el('label.champ', {}, el('span.libelle', {}, 'État du match'), etat), date, scores,
  el('button.principal', { type: 'submit' }, 'Enregistrer la correction'),
  m.source === 'manual' ? bouton('Annuler ma correction, revenir à la FFHB', async () => {
    await updateDoc(doc(db, 'matches', m.id), { source: 'ffhb' });
    await relancer();
    fermer();
  }, 'La prochaine mise à jour reprendra les données FFHB.') : null,
  el('button.lien', { type: 'button', onclick: fermer }, 'Fermer'));
  return form;
}

function vueMatchs(zone) {
  let journees = [];
  let choisie = null;
  let matchs = null;
  let ouvert = null;
  let stop = () => {};

  function ouvrir(numero) {
    choisie = numero;
    matchs = null;
    ouvert = null;
    stop();
    stop = onSnapshot(query(collection(db, 'matches'), where('journee', '==', numero)), (s) => {
      matchs = s.docs.map(lireMatch).sort(parHeure);
      // Ne pas effacer un formulaire en cours de saisie.
      if (!ouvert) dessiner();
    }, () => zone.replaceChildren(el('p.vide', {}, 'Impossible de charger les matchs.')));
    dessiner();
  }

  function dessiner() {
    const choix = el('select', { 'aria-label': 'Journée', onchange: (e) => ouvrir(Number(e.target.value)) },
      journees.map((j) => el('option', { value: j.number, selected: j.number === choisie }, `Journée ${j.number}`)));
    const ligne = (m) => {
      const resume = m.resultType === 'forfeit' ? 'forfait'
        : m.homeScore !== null && m.awayScore !== null ? `${m.homeScore} – ${m.awayScore}`
          : m.status === 'postponed' ? 'reporté' : m.status === 'cancelled' ? 'annulé'
            : m.kickoff ? moment(m.kickoff) : 'date à fixer';
      return el('li', { 'data-corriger': m.id },
        el('div.qui', {}, el('b', {}, `${m.home} – ${m.away}`),
          el('small', {}, `${resume}${m.source === 'manual' ? ' · corrigé par toi' : ''}`)),
        ouvert === m.id
          ? formulaireMatch(m, () => { ouvert = null; dessiner(); })
          : el('div.gestes', {}, el('button.petit', { type: 'button', onclick: () => { ouvert = m.id; dessiner(); } }, 'Corriger')));
    };
    zone.replaceChildren(el('div.choix-journee', {}, choix),
      matchs ? el('ul.admin-liste', {}, matchs.map(ligne)) : el('p.chargement', {}, 'Chargement…'));
  }

  getDocs(collection(db, 'journees')).then(({ docs }) => {
    journees = lireJournees(docs);
    if (!journees.length) return zone.replaceChildren(el('p.vide', {}, 'Le calendrier arrive bientôt.'));
    const jour = new Date().toISOString().slice(0, 10);
    const prochaine = journees.findIndex((j) => j.endDate >= jour);
    return ouvrir(journees[prochaine < 0 ? journees.length - 1 : prochaine].number);
  }).catch(() => zone.replaceChildren(el('p.vide', {}, 'Impossible de charger le calendrier.')));
  return () => stop();
}

// ---------- Synchro ----------
function vueSynchro(zone) {
  let sync = null;
  let demande = null;
  const dessiner = () => {
    if (!sync) return;
    const dernier = enDate(sync.lastRun);
    const enAttente = demande && (!dernier || demande > dernier);
    zone.replaceChildren(el('div.synchro', {},
      el('dl', {},
        el('div', {}, el('dt', {}, 'Dernier passage'), el('dd', {}, moment(dernier))),
        el('div', {}, el('dt', {}, 'Dernière lecture FFHB réussie'), el('dd', {}, moment(enDate(sync.lastSuccess))))),
      sync.error ? el('p.erreur', {}, `Problème : ${sync.error}`) : el('p.etat.ok', {}, 'Tout va bien.'),
      sync.warnings?.length ? el('ul.alertes', {}, sync.warnings.map((a) => el('li', {}, a))) : null,
      enAttente
        ? el('p', {}, 'Calcul demandé : il partira au prochain passage (10 minutes environ, parfois plus).')
        : bouton('Relancer le calcul', relancer, 'Demandé.', 'principal'),
      el('a.lien', { href: `${ACTIONS}synchro.yml`, target: '_blank', rel: 'noopener' }, 'Lancer tout de suite sur GitHub (Run workflow)')));
  };
  zone.replaceChildren(el('p.chargement', {}, 'Chargement…'));
  const enErreur = () => zone.replaceChildren(el('p.vide', {}, 'Impossible de charger l’état de la synchro.'));
  const stops = [
    onSnapshot(doc(db, 'meta', 'sync'), (d) => { sync = d.data() ?? {}; dessiner(); }, enErreur),
    onSnapshot(doc(db, 'commands', 'recalc'), (d) => { demande = enDate(d.data()?.requestedAt); dessiner(); }, enErreur),
  ];
  return () => stops.forEach((s) => s());
}

const VUES = { joueurs: vueJoueurs, motsdepasse: vueMotsDePasse, matchs: vueMatchs, synchro: vueSynchro };

export function ecranAdmin(zone, retour) {
  let stop = () => {};
  function montrer(nom) {
    stop();
    const corps = el('div', {}, el('p.chargement', {}, 'Chargement…'));
    zone.replaceChildren(
      enteteTitre('Admin'),
      bascule([['joueurs', 'Joueurs'], ['motsdepasse', 'Mots de passe'], ['matchs', 'Matchs'], ['synchro', 'Mise à jour']], nom, montrer),
      corps,
      el('div.sortie', {}, el('button.secondaire', { type: 'button', onclick: retour }, 'Retour au profil')));
    stop = VUES[nom](corps);
  }
  montrer('joueurs');
  return { majProfil() {}, arreter() { stop(); } };
}
