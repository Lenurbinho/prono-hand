# Guide : le déclencheur Google (environ 10 minutes)

GitHub lance les mises à jour avec des heures de retard. Ici, c'est ton compte Google
qui les lance, à peu près à l'heure. Gratuit, sans carte. À faire **sur ordinateur**, une seule fois.

Les noms des boutons peuvent changer un peu.

## 1. Créer un jeton GitHub limité
Un jeton est un mot de passe spécial. Celui-ci ne pourra agir que sur `prono-hand`, et seulement
sur les tâches automatiques : il ne pourra pas modifier le code.

1. Va sur https://github.com/settings/personal-access-tokens/new
2. **Token name** : `prono-emeraude-declencheur`
3. **Expiration** : choisis une date personnalisée, le **30 juin 2027** (fin de saison). Si elle est refusée, prends la plus lointaine proposée et note-la dans ton agenda.
4. **Repository access** : **Only select repositories**, puis choisis **prono-hand** seulement.
5. **Permissions** > **Repository permissions** : mets **Actions** sur **Read and write**. Ne touche à rien d'autre (« Metadata » s'ajoute tout seul, c'est normal).
6. **Generate token**, puis **copie** le jeton (il commence par `github_pat_`). Il ne s'affiche qu'une fois : garde la page ouverte jusqu'à la partie 3.

**Ne le colle jamais dans la discussion avec Claude, ni dans le code du script.**

## 2. Créer le script Google
1. Va sur https://script.google.com avec ton compte Google, puis **Nouveau projet**.
2. En haut à gauche, remplace « Projet sans titre » par `Prono Émeraude`.
3. Efface tout ce qu'il y a dans la zone de code.
4. Ouvre https://raw.githubusercontent.com/Lenurbinho/prono-hand/main/google/declencheur.gs , puis `Ctrl+A`, `Ctrl+C`.
5. Reviens sur le script, `Ctrl+V`, puis enregistre avec `Ctrl+S`.

## 3. Ranger le jeton
1. Menu de gauche : **roue dentée** (Paramètres du projet).
2. Tout en bas, **Propriétés du script** > **Ajouter une propriété de script**.
3. Propriété : `GITHUB_TOKEN`. Valeur : colle le jeton.
4. **Enregistrer les propriétés du script**. Tu peux fermer la page GitHub.

Ne partage ce projet Google avec personne : le jeton y est lisible.

## 4. Démarrer
1. Menu de gauche : **`< >`** (Éditeur).
2. En haut, dans la liste des fonctions, choisis **installer**, puis **Exécuter**.
3. Google demande une autorisation : **Examiner les autorisations**, choisis ton compte.
4. Comme c'est ton propre script, Google affiche « Google n'a pas validé cette application ». Vérifie que le nom est bien `Prono Émeraude`, puis **Paramètres avancés** > **Accéder à Prono Émeraude**.
5. Il demande deux droits : se connecter à un service externe (GitHub) et s'exécuter quand tu n'es pas là. **Autoriser**.
6. Le journal doit afficher « **Installé. La synchro vient d'être lancée sur GitHub.** »

## 5. Vérifier
- Sur https://github.com/Lenurbinho/prono-hand/actions , une ligne **Synchro** vient d'apparaître.
- Dans les 10 à 20 minutes, une ligne **Admin** apparaît toute seule : c'est gagné.

## Si ça ne marche pas
- **« Jeton refusé »** : il est mal copié ou expiré. Refais les parties 1 et 3.
- **« Jeton sans le droit… »** : la permission **Actions** n'est pas sur **Read and write**, ou le dépôt n'est pas choisi.
- Google t'envoie un email en cas d'échecs répétés. Un échec isolé n'est pas grave.

## Pour tout arrêter
Dans l'éditeur, choisis **desinstaller** puis **Exécuter**. Supprime aussi le jeton sur https://github.com/settings/personal-access-tokens
