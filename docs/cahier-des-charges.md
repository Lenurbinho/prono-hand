# Cahier des charges — Prono Émeraude

## 1. Principe du jeu
- À chaque **journée** du championnat, chaque joueur pronostique **1** (victoire à domicile), **N** (nul) ou **2** (victoire à l'extérieur) sur chaque match.
- **Les matchs d'Émeraude 2 sont exclus des pronos.** Ils restent affichés dans les résultats et le classement, et comptent dans le calcul des cotes.
- On ne pronostique pas le score exact.
- **Les points dépendent d'une cote** calculée par l'appli : un bon prono sur un outsider rapporte plus qu'un bon prono sur un favori.
- **Bonus ×3** : utilisable **une seule fois dans la saison**. Si le prono est bon, les points gagnés sont multipliés par 3. S'il est faux, le bonus est quand même consommé.

## 2. Comptes et rôles
- **Connexion par identifiant + mot de passe, SANS email** (décision d'Alexandre). Aucun email n'est demandé ni envoyé aux joueurs.
  - Technique : Firebase Auth exige un email. On fabrique donc en interne un email factice à partir de l'identifiant, par exemple `identifiant@prono-hand.invalid`. Le joueur ne le voit jamais.
  - L'identifiant est normalisé (minuscules, sans accents ni espaces) et doit être unique. On le réserve avec un document `usernames/{identifiant}`, protégé par les règles Firestore.
- **Inscription** libre (identifiant, pseudo affiché, mot de passe). Le compte reste « en attente » tant que l'admin ne l'a pas validé.
- **Mot de passe oublié, géré par l'admin** (pas d'email de réinitialisation) :
  1. Sur l'écran de connexion, le joueur clique sur « Mot de passe oublié » et saisit son identifiant. Cela crée une demande dans `resetRequests`.
  2. L'admin voit la demande dans son écran, vérifie que c'est bien la bonne personne, puis clique sur « Valider ».
  3. Une GitHub Action, avec `firebase-admin`, génère un **mot de passe provisoire**. Elle tourne toutes les ~10 min, et l'admin peut aussi la lancer à la main avec le bouton « Run workflow ». Le mot de passe provisoire est stocké dans un document lisible **par l'admin uniquement**.
  4. L'admin transmet ce mot de passe au joueur, en direct ou par SMS. À sa prochaine connexion, le joueur est **obligé de choisir un nouveau mot de passe**. Le mot de passe provisoire est alors effacé.
  - Il faut l'Action parce que le navigateur ne peut pas changer le mot de passe d'un autre compte : seul `firebase-admin` le peut, et les Cloud Functions sont payantes.
- Un joueur en attente peut se connecter et consulter, mais **ne peut pas pronostiquer**.
- **Admin** : Alexandre. Il valide ou refuse les inscrits, et peut corriger les matchs (résultat, date, report).
- Le rôle admin est défini côté Firebase : un document `admins/{uid}` créé à la main dans la console. Le client ne peut pas se l'attribuer.

## 3. Écrans
*Charte graphique : inspirée au maximum de Mon Petit Prono pour l'ergonomie et l'ambiance, aux couleurs d'Émeraude (vert émeraude + noir), sans reprendre le nom, le logo ni les visuels de MPP. Détails dans CLAUDE.md, section Design.*

1. **Connexion / inscription**, et écran « compte en attente de validation ».
2. **Journée en cours** : la liste des matchs avec leur cote 1 / N / 2, le choix du joueur, le compte à rebours avant verrouillage et le bouton bonus.
3. **Classement des joueurs** : général, plus le classement de la journée.
4. **Championnat** : le classement FFHB de la poule et les résultats de toutes les journées passées.
5. **Historique perso** : mes pronos passés, juste ou faux, points gagnés, bonus utilisé.
6. **Admin** : inscrits à valider, correction manuelle des matchs, bouton « relancer le calcul ».

## 4. Calcul des cotes
Le modèle doit rester **simple, explicable et stable** :
- **Point de départ (décision d'Alexandre)** : les cotes du début du jeu se basent sur **les matchs déjà joués cette saison**. Pas de données des saisons précédentes.
- **Note de force (type Elo)** pour chaque équipe :
  - à l'initialisation, on rejoue toute la saison déjà disputée dans l'ordre chronologique, au départ depuis une note égale pour tous ;
  - chaque match fait bouger la note selon le résultat, l'écart de buts (avec un effet plafonné) et la note de l'adversaire.
- **Avantage à domicile** : quelques points de note ajoutés à l'équipe qui reçoit.
- **Forme** : léger ajustement selon les 3 derniers matchs.
- La différence de notes donne les probabilités de victoire domicile, de nul et de victoire extérieur. **Le nul est rare au hand** : sa probabilité de base est faible, de l'ordre de 5 à 10 %, et pourra être ajustée selon le taux de nuls réellement observé dans la poule.
- **Cote = 1 / probabilité**, bornée entre **1,10 et 5,00**, puis arrondie à 0,05.
- **Points d'un bon prono = arrondi(10 × cote)**, × 3 si bonus. Prono faux ou absent = 0.
- La cote affichée au joueur est celle qui compte : elle est **figée au verrouillage de la journée** et stockée sur le match (avant : au coup d'envoi de chaque match ; modifié pour suivre la décision sur le délai de prono).
- Prévoir une petite page « Comment sont calculées les cotes ? » en langage simple.

- **Réglages retenus** (`scripts/jeu/cotes.mjs`) : vitesse 60, avantage à domicile 50, écart de buts plafonné à 12, forme jusqu'à ±40, **cotes resserrées de 20 %** à la demande d'Alexandre. En rejouant la saison (34 matchs testés), le favori gagne environ 3 fois sur 4. Conséquence du plafond à 5,00 : **le nul est presque toujours à 5,00** (50 points).

## 5. Règles particulières
- **Verrouillage** (décision d'Alexandre) : toute la journée se verrouille **au coup d'envoi de son premier match**. Le contrôle est fait par les règles Firestore (`request.time < match.lockAt`). Valeurs par défaut, en place depuis l'étape 3 :
  - le « premier match » est le premier match **à pronostiquer** : ceux d'Émeraude 2 ne comptent pas ;
  - un match déplacé hors du week-end de sa journée (`rescheduled`) se verrouille à son propre coup d'envoi, sans bloquer les autres ;
  - un match sans heure connue se verrouille avec le reste de sa journée, ou à défaut au premier jour de la journée à 0 h.
- **Match reporté** : par défaut, les pronos sont conservés et le match reste ouvert jusqu'à son nouveau coup d'envoi. S'il est annulé, il ne rapporte de points à personne et le bonus éventuellement placé dessus est rendu.
- **Verrou définitif** : un match verrouillé ne rouvre que s'il est vraiment reporté à une date future. Ses pronos ont alors déjà été visibles.
- **Correction de l'admin** : elle prime sur la FFHB, sauf si la FFHB publie un résultat que l'admin n'a pas saisi, ou une nouvelle date pour un match reporté.
- **Forfait ou match perdu par pénalité** (codes FFHB « FO » et « PE ») : par défaut, il compte comme une victoire normale de l'équipe déclarée gagnante.
- **Pronos des autres** : par défaut, ils deviennent visibles une fois le match verrouillé.

## 6. Décisions prises (29 novembre 2026)
| Question | Décision d'Alexandre |
|---|---|
| Délai de prono | **Au premier match de la journée** (toute la journée se verrouille d'un coup) |
| Bonus ×3 | Un seul match |
| Pronos des autres | Visibles après verrouillage |
| Nom de l'appli | **Prono Émeraude** (d'abord « MPP Émeraude », abandonné car c'est le nom de Mon Petit Prono) |
| Nombre de joueurs | Une vingtaine (15 à 25) |
| Classements | Général + journée |
| Notifications de rappel | Oui (étape 9, faite) |
| Barème | 10 × cote |

## 7. Modèle de données Firestore
Les droits sont dans `firestore.rules`, testés par `npm run test:regles` (sur GitHub, car il faut Java).
- `usernames/{identifiant}` : uid. L'identifiant fait 3 à 20 caractères (lettres et chiffres).
- `resetRequests/{identifiant}` : `createdAt`, `status` (`pending` / `approved` / `ready` / `error`), `tempPassword` écrit par l'Action (lisible par l'admin seulement). **Le document est supprimé** par le joueur quand il a choisi son nouveau mot de passe : une nouvelle demande devient alors possible.
- `users/{uid}` : identifiant, pseudo, `mustChangePassword` (bool), `status` (`pending` / `approved` / `refused`), `totalPoints`, `createdAt`.
- `admins/{uid}` : existence = droits admin.
- `teams/{teamId}` : nom, nom court, note de force, forme, `isMyTeam` (Émeraude 2).
- `journees/{numero}` : dates, classement de la journée.
- `matches/{matchId}` : journée, date et heure (`kickoff`), domicile, extérieur, `status` (`scheduled` / `live` / `finished` / `postponed` / `cancelled`, et `awaiting` : joué, résultat pas encore publié), `lockAt` (heure de verrouillage), `rescheduled` (déplacé hors de son week-end), score, type de résultat (normal / forfait / pénalité), cotes courantes, cotes figées, `excluded` (true si Émeraude 2), source (`ffhb` / `manual`).
- `matches/{matchId}/predictions/{uid}` : `choice` (`1` / `N` / `2`), `updatedAt`. Placé sous le match pour que la règle « visible seulement après verrouillage » soit infalsifiable.
- `bonuses/{uid}` : `matchId`, `updatedAt`. Séparé de `users`, qui est lisible par tous : sinon on verrait où les autres posent leur bonus. Déplaçable ou retirable tant que le match n'est pas verrouillé.
- `history/{uid}` : bilan du joueur (choix, cote, bonus, points par match), écrit par le script, uniquement sur des matchs verrouillés.
- `standings/players` : classement général des joueurs. Celui de chaque journée est dans `journees/{numero}.ranking`.
- `standings/current` : classement FFHB de la poule, recopié par le script.
- `meta/sync` : date de la dernière synchro réussie et éventuelle erreur (admin seulement).
- `commands/recalc` : `requestedAt`, écrit par le bouton « relancer le calcul », lu par l'Action.

L'admin peut corriger date, état et score d'un match, mais **pas** les cotes, les points ni `lockAt` : il est aussi joueur. C'est le script qui recalcule `lockAt`.

## 8. Feuille de route
1. ✅ **Données FFHB** *(fait, voir CLAUDE.md, section Championnat)* : comprendre la source et écrire le script de récupération (calendrier, résultats, classement). Le tester en local, avec un export JSON lisible.
2. ✅ **Mise en place de Firebase** *(faite, voir `docs/guide-firebase.md`)* : guider Alexandre pas à pas (création du projet, activation de l'authentification et de Firestore, clé de compte de service, Secrets GitHub). Écrire les règles de sécurité.
3. ✅ **GitHub Action** de synchro + calcul des cotes + attribution des points *(faite ; `.github/workflows/synchro.yml`)*. L'Action des mots de passe oubliés et du bouton « relancer le calcul » (toutes les 10 min) est `.github/workflows/admin.yml`.
4. ✅ **Appli** : connexion/inscription, journée en cours et pronos, bonus *(faite : https://lenurbinho.github.io/prono-hand/ ; parcours testés par `npm run test:appli` sur GitHub)*.
5. ✅ **Écrans** classement joueurs (général, par journée, fiche de chaque joueur), championnat (classement, résultats), historique (onglet Profil) et pronos des autres après verrouillage *(faits)*.
6. ✅ **Admin** : onglet Profil > Espace admin *(fait : inscrits, mots de passe oubliés, correction des matchs, état de la mise à jour ; `.github/workflows/admin.yml`)*. Alertes à l'admin par ticket GitHub, sans aucun nom (`scripts/jeu/alertes.mjs`).
7. ✅ **PWA** *(faite)* : manifeste, icônes, installation sur l'écran d'accueil (iPhone et Android), mode hors ligne léger.
8. ✅ **Finitions design** et page « Comment ça marche » *(faites, à ajuster selon les retours)*. La direction artistique s'inspire de l'ergonomie de Mon Petit Prono, aux couleurs d'Émeraude Handball, sans reprendre son nom, son logo ni ses visuels (voir CLAUDE.md, section Design).
9. ✅ **Notifications de rappel** *(faites)* : la veille puis 2 h avant le verrouillage, aux joueurs validés à qui il manque des pronos ; aussi pour l'admin. Standard Web Push, envoyé par `scripts/taches-admin.mjs`. Clés dans Firestore (`secrets/push`, privée ; `config/push`, publique), appareils dans `devices/{uid}_{xx}`.

## 9. Contraintes
- 100 % gratuit, sans carte bancaire : GitHub Pages, GitHub Actions, Firebase Spark.
- Compatible tous smartphones récents : Safari iOS et Chrome Android en priorité.
- Le site FFHB peut changer à tout moment. La synchro doit échouer proprement, en signalant l'erreur dans l'admin, et le plan B manuel doit toujours fonctionner.
