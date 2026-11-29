// Prévient l'admin par un ticket GitHub (GitHub envoie l'email).
// Le dépôt est public : uniquement des nombres, jamais de pseudo ni d'identifiant.

const TITRE = 'À traiter dans Prono Émeraude';
const LIEN = 'https://lenurbinho.github.io/prono-hand/';

const pluriel = (n, un, plusieurs) => (n ? [`${n} ${n > 1 ? plusieurs : un}`] : []);

export function texteAlerte({ joueurs, demandes, prets }) {
  return [
    ...pluriel(joueurs, 'joueur à valider', 'joueurs à valider'),
    ...pluriel(demandes, 'mot de passe à réinitialiser', 'mots de passe à réinitialiser'),
    ...pluriel(prets, 'mot de passe provisoire à donner', 'mots de passe provisoires à donner'),
  ].join(', ');
}

/** Ce qui attend l'admin. Les clés servent à reconnaître ce qui est nouveau. */
async function aTraiter(db) {
  const [joueurs, demandes] = await Promise.all([
    db.collection('users').where('status', '==', 'pending').get(),
    db.collection('resetRequests').where('status', 'in', ['pending', 'ready', 'error']).get(),
  ]);
  const prets = demandes.docs.filter((d) => d.data().status === 'ready').length;
  return {
    joueurs: joueurs.size,
    prets,
    demandes: demandes.size - prets,
    cles: [
      ...joueurs.docs.map((d) => `j:${d.id}`),
      ...demandes.docs.map((d) => `m:${d.id}:${d.data().status}:${d.data().createdAt?.toMillis?.() ?? 0}`),
    ].sort(),
  };
}

/** Renvoie 'alerte', 'ferme' ou 'rien'. */
export async function alerter(db, tickets, aussi = async () => {}) {
  const memoire = db.doc('meta/alertes'); // lisible par l'admin seul
  const connues = (await memoire.get()).data()?.cles ?? [];
  const etat = await aTraiter(db);
  const nouveau = etat.cles.some((c) => !connues.includes(c));
  const change = nouveau || connues.length !== etat.cles.length;
  if (!change) return 'rien';

  let resultat = 'rien';
  if (nouveau) {
    await tickets.prevenir(TITRE, `@Lenurbinho ${texteAlerte(etat)}.\n\n${LIEN} > Profil > Espace admin`);
    await aussi(texteAlerte(etat)).catch(() => {});
    resultat = 'alerte';
  } else if (!etat.cles.length) {
    await tickets.fermer(TITRE);
    resultat = 'ferme';
  }
  await memoire.set({ cles: etat.cles }); // après l'envoi : en cas d'échec, on réessaie
  return resultat;
}

/** Tickets GitHub, avec le jeton temporaire de la tâche. */
export function ticketsGitHub(depot, jeton) {
  const appel = async (chemin, methode = 'GET', corps) => {
    const r = await fetch(`https://api.github.com/repos/${depot}/${chemin}`, {
      method: methode,
      headers: { authorization: `Bearer ${jeton}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
      body: corps && JSON.stringify(corps),
    });
    if (!r.ok) throw new Error(`GitHub a répondu ${r.status}`);
    return r.json();
  };
  const ouvert = async (titre) =>
    (await appel('issues?state=open&creator=github-actions%5Bbot%5D&per_page=100')).find((i) => i.title === titre);
  return {
    async prevenir(titre, texte) {
      const ticket = await ouvert(titre);
      if (ticket) await appel(`issues/${ticket.number}/comments`, 'POST', { body: texte });
      else await appel('issues', 'POST', { title: titre, body: texte });
    },
    async fermer(titre) {
      const ticket = await ouvert(titre);
      if (ticket) await appel(`issues/${ticket.number}`, 'PATCH', { state: 'closed' });
    },
  };
}
