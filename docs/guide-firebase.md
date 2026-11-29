# Guide : installer Firebase (environ 15 minutes)

Firebase est le service gratuit de Google qui garde les comptes et les pronos.
À faire **sur ordinateur**, une seule fois. Aucune carte bancaire n'est nécessaire :
si on t'en demande une, tu es sur la mauvaise page (offre « Blaze »), reviens en arrière.

Les noms des boutons peuvent changer un peu d'une version à l'autre du site.

## 1. Créer le projet
1. Va sur https://console.firebase.google.com et connecte-toi avec ton compte Google.
2. Clique sur **Créer un projet**.
3. Nom du projet : `prono-hand`. Les joueurs ne le verront jamais. Firebase ajoute peut-être des chiffres derrière, c'est normal.
4. Si on te propose **Google Analytics** ou **Gemini**, désactive-les : on n'en a pas besoin.
5. Termine, puis attends l'écran d'accueil du projet. L'offre affichée doit être **Spark** (gratuite).

## 2. Activer la connexion des joueurs
1. Menu de gauche : **Authentication** (parfois rangé sous « Sécurité » ou « Créer »), puis **Commencer**.
2. Onglet **Mode de connexion** : choisis **Adresse e-mail/Mot de passe**.
3. Active **la première ligne seulement**. Laisse « Lien envoyé par e-mail (connexion sans mot de passe) » **désactivé**.
4. **Enregistrer**.

Les joueurs ne donneront pas d'email : l'appli en fabrique un faux, invisible pour eux.

## 3. Créer la base de données
1. Menu de gauche : **Firestore Database** (parfois rangé sous « Bases de données » ou « Créer »), puis **Créer une base de données**.
2. Si on te demande une édition : **Standard**.
3. Identifiant : laisse **(default)**.
4. Emplacement : **europe-west9 (Paris)**, ou **eur3 (Europe)** s'il n'est pas proposé. **Ce choix est définitif.**
5. Choisis **Mode production** (tout est fermé au départ, nos règles ouvriront le nécessaire).
6. **Créer**.

## 4. Récupérer la configuration web (publique)
1. En haut à gauche : **roue dentée** > **Paramètres du projet** > onglet **Général**.
2. Tout en bas, « Vos applications » : clique sur l'icône **`</>`** (Web).
3. Nom : `Prono Émeraude`. **Ne coche pas** Firebase Hosting. **Enregistrer l'application**.
4. Un bloc `const firebaseConfig = { … }` s'affiche. **Copie-le et colle-le dans la discussion avec Claude.**

Ce bloc n'est pas secret, il sera visible dans l'appli. La protection vient des règles de sécurité.

## 5. Mettre la clé secrète dans GitHub
**Attention : ce fichier donne tous les droits sur la base.** Ne l'envoie à personne, ne le colle pas dans la discussion avec Claude, ne le mets pas dans le dossier du projet.

1. **Paramètres du projet** > onglet **Comptes de service** > **Générer une nouvelle clé privée**. Un fichier `.json` arrive dans tes Téléchargements.
2. Ouvre-le avec le **Bloc-notes** : `Ctrl+A` (tout sélectionner) puis `Ctrl+C` (copier).
3. Va sur https://github.com/Lenurbinho/prono-hand/settings/secrets/actions
4. **New repository secret**.
   - Name : `FIREBASE_SERVICE_ACCOUNT`
   - Secret : `Ctrl+V` (coller)
5. **Add secret**.
6. Supprime le fichier `.json` de tes Téléchargements, puis vide la corbeille.

## 6. Vérifier
1. Va sur https://github.com/Lenurbinho/prono-hand/actions/workflows/firebase.yml
2. **Run workflow** > **Run workflow**, puis attends 2 à 3 minutes.
3. Une **coche verte** avec 5 lignes « OK » dans la partie « publier » : c'est gagné, les règles de sécurité sont en place.
4. Une **croix rouge** : dis-le à Claude, il lira le message d'erreur.

## Plus tard (étape 4)
Quand tu auras créé ton compte dans l'appli, on te donnera les droits d'admin dans la console Firebase. Rien à faire pour l'instant.
