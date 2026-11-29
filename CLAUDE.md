# Prono Émeraude (dépôt `prono-hand`) — contexte projet pour Claude Code

## Qui est l'utilisateur
- Alexandre Brunel. Il joue à **Émeraude 2** (HBC Dol de Bretagne, couleurs **vert émeraude et noir**).
- **Pas de bagage en code** : explique tout en français simple, sans jargon (ou avec le jargon expliqué).
- Veut des **fichiers complets et prêts à l'emploi**, jamais des bouts de code à recoller.
- Travaille **par itérations** : il teste sur son téléphone entre les sessions et revient avec les vrais bugs. Chaque session doit se terminer sur quelque chose qui marche et un mode d'emploi court pour tester.
- Il a déjà d'autres dépôts sur le compte GitHub `Lenurbinho` (ex. `emeraude`, `quiz-camemberts`), dont plusieurs sont publiés avec GitHub Pages.

## Le projet en une phrase
Un jeu de pronostics façon « Mon Petit Prono » sur le championnat de hand d'Alexandre : à chaque journée, les joueurs choisissent **1 / N / 2** pour chaque match (sauf ceux d'Émeraude 2). Les points dépendent d'une **cote calculée par l'appli**.

Le cahier des charges complet est dans `docs/cahier-des-charges.md`. **Lis-le avant de commencer.**

## Championnat
- FFHB, saison 2026-2027, **+16 ans masculins, 1re division territoriale**, poule 190425.
- URL : https://www.ffhandball.fr/competitions/saison-2026-2027-22/regional/16-ans-1ere-division-territoriale-masculine-30529/poule-190425/
- **Source des données (étape 1, faite)** : tout est dans le HTML, en JSON, dans les attributs des balises `<smartfire-component name='…' attributes="…">`. Pas d'API ni de navigateur nécessaires. Pages lues : la poule, `journee-1/` à `journee-22/`, `classements/`. Script : `npm run ffhb` (code dans `scripts/ffhb/`, export dans `data/championnat.json` et `data/resume.md`), tests : `npm test`.
- **Pièges connus** : utiliser `ext_rencontreId` et `ext_equipeId` comme identifiants (le champ `id` semble changer quand un match est modifié) ; codes `FO` (forfait) et `PE` (pénalité) à la place d'un score ; dates vides pour beaucoup de matchs futurs ; matchs déplacés de plusieurs semaines (J2 jouée fin octobre) ; match retour inversé après un forfait ; cache d'environ 1 h côté FFHB.
- La saison a déjà commencé : il faut récupérer **tout l'historique** déjà joué.
- Émeraude 2 s'appelle **« +16M TER EMERAUDE 2 DOL »** sur le site FFHB (équipe 2119096). Ses matchs sont exclus des pronos, mais gardés dans le classement et le calcul des cotes.

## Choix techniques (validés)
- **Front** : appli web installable (**PWA**) hébergée sur **GitHub Pages**. HTML/CSS/JS sans étape de compilation : modules JS natifs, et SDK Firebase chargé depuis le CDN officiel. Alexandre doit pouvoir déployer en poussant simplement sur `main`.
- **Back** : **Firebase**, offre gratuite Spark (Google).
  - Firebase Authentication. Les joueurs se connectent avec **identifiant + mot de passe, sans email** : un email factice est fabriqué en interne et n'est jamais montré. Le mot de passe oublié est géré par l'admin, sans envoi d'email : voir le cahier des charges, section 2.
  - Cloud Firestore pour les données.
  - **Règles de sécurité Firestore** pour tout ce qui doit être infalsifiable : verrouillage des pronos au premier match de la journée, joueur validé obligatoire, bonus unique, écrans réservés à l'admin.
  - **Pas de Cloud Functions** : elles exigent l'offre payante Blaze.
- **Automatisation** : **GitHub Actions** planifiées (cron, plusieurs fois par jour le week-end). Un script Node utilise `firebase-admin` avec une clé de compte de service, stockée dans les *Secrets* du dépôt. Ce script :
  1. récupère calendrier et résultats sur le site FFHB ;
  2. met à jour les matchs dans Firestore ;
  3. recalcule les notes des équipes et les cotes des matchs à venir ;
  4. **fige les cotes** de la journée à son verrouillage (coup d'envoi de son premier match) ;
  5. attribue les points des matchs terminés et met à jour le classement.

  Une seconde Action, plus fréquente (environ toutes les 10 min) et lançable à la main, traite les **réinitialisations de mot de passe** validées par l'admin.
- **Hors ligne** : `sw.js` (réseau d'abord). Tout nouveau fichier de `js/` doit être ajouté à sa liste (vérifié par `npm test`). Icônes : `python scripts/outils/icones.py`.
- **Retards GitHub** : sur ce compte, les tâches planifiées partent avec 4 à 10 h de retard (constaté en novembre 2026). Le vrai déclencheur est un script Google Apps Script (`google/declencheur.gs`, guide `docs/guide-declencheur.md`) qui lance `synchro.yml` et `admin.yml`. Le jeton GitHub est dans les propriétés du script Google, jamais dans le dépôt.
- **Plan B obligatoire** : un écran admin permet de saisir ou corriger à la main un résultat, une date ou un report, si la récupération casse.
- Tout doit rester **100 % gratuit** et sans carte bancaire.

## Design
- **Référence : la vraie appli « Mon Petit Prono » (MPP)**. On s'en inspire au maximum pour l'ergonomie et l'ambiance : navigation par onglets en bas d'écran (Pronos, Résultats, Classements…), grandes cartes de match avec les trois choix 1 / N / 2 et leur cote bien visible, ton fun et sportif, fort sentiment de jeu (points gagnés mis en valeur, classement animé).
- **Couleurs : celles d'Émeraude, vert émeraude + noir**, à la place des couleurs de MPP.
- **Limite** : s'inspirer, pas copier. On ne reprend ni le nom, ni le logo, ni la mascotte, ni les illustrations ou icônes de MPP. Tout est dessiné pour Prono Hand, avec un vocabulaire et des visuels autour du hand.
- **Au début de l'étape design, demander à Alexandre 3 ou 4 captures d'écran de MPP** (écran des pronos, classement, résultats) pour travailler sur sa vraie référence et pas de mémoire.
- **Direction retenue (étape 4)** : terrain vert, nuit noire, lignes à la craie ; titres en Big Shoulders Display, textes en Archivo ; l'orange « résine » est réservé au bonus. Alexandre a fourni 3 captures de MPP : on garde les points affichés sur chaque choix et les onglets en bas, sans copier l'habillage.
- Pas de rendu « standard IA » : pas de dégradés violets, pas de cartes génériques arrondies avec emojis, pas de police Inter par défaut.
- Pensé **mobile d'abord**, avec de grosses zones tactiles pour choisir 1 / N / 2.
- Consulter le skill `frontend-design` s'il est disponible.

## Façon de travailler
- Avancer par étapes, dans l'ordre du cahier des charges (section « Feuille de route »). À la fin de chaque étape : **commit** + explication simple de ce qui a changé + comment tester sur téléphone.
- Les décisions prises sont dans le cahier des charges, section 6.
- Ne jamais committer de clé secrète. La configuration web Firebase (`apiKey`, etc.) est publique par nature : c'est normal qu'elle soit dans le code, la sécurité vient des règles Firestore. La clé du **compte de service** reste dans les Secrets GitHub.
