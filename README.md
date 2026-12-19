# 🃏 Jeux de bar

Appli web (PWA) pour jouer entre amis, chacun sur son téléphone.
Hébergement gratuit sur **GitHub Pages**, temps réel avec **Firebase** (offre gratuite Spark).

## Ce qui marche déjà

- **Connexion par pseudo** : on tape son pseudo, c'est tout. On reste connecté quand on rouvre l'appli.
- **Joueurs en ligne** : la liste se met à jour toute seule (un joueur qui ferme l'appli disparaît).
- **Accueil** avec 5 jeux (Jeu 1 à Jeu 5).
- **Invitations** : on clique sur un jeu → on coche les joueurs en ligne → chacun reçoit l'invitation
  sur son écran et peut **Rejoindre** ou **Refuser**.
- **Salon d'attente** : l'hôte voit qui a rejoint, peut inviter d'autres joueurs, puis **lance la partie**.
- **Écran de partie** : vide pour l'instant, c'est là que chaque jeu viendra s'afficher.

## Les fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Tous les écrans de l'appli |
| `css/style.css` | L'apparence |
| `js/firebase-config.js` | **La seule chose à modifier** : la config de ton projet Firebase |
| `js/games.js` | La liste des jeux (noms, émojis) |
| `js/app.js` | Connexion, présence, invitations, salon |
| `database.rules.json` | Règles de sécurité à coller dans Firebase |
| `manifest.webmanifest`, `sw.js`, `icons/` | Pour installer l'appli sur l'écran d'accueil du téléphone |

## Mise en route (≈ 10 minutes)

### 1. Créer le projet Firebase
1. Va sur <https://console.firebase.google.com> → **Ajouter un projet** (Google Analytics : pas nécessaire).
2. **Build → Authentication → Commencer → Méthode de connexion → Anonyme → Activer** → Enregistrer.
3. **Build → Realtime Database → Créer une base de données** → emplacement **Europe (europe-west1)** →
   « Démarrer en mode verrouillé ».
4. Dans la Realtime Database, onglet **Règles** : remplace tout par le contenu de `database.rules.json` → **Publier**.

### 2. Brancher le site sur Firebase
1. **⚙️ Paramètres du projet → Général → Vos applications → icône `</>` (Web)** → donne un nom → Enregistrer
   (pas besoin de Firebase Hosting).
2. Firebase affiche un bloc `const firebaseConfig = { ... }`. Copie les valeurs dans `js/firebase-config.js`.
   Vérifie que la ligne `databaseURL` est bien là (sinon copie l'URL affichée en haut de la Realtime Database).

### 3. Mettre le site en ligne avec GitHub Pages
1. GitHub Pages gratuit demande un dépôt **public** : *Settings → General → Danger Zone → Change visibility → Public*.
   (La config Firebase n'est pas un secret ; ce sont les règles de la base qui protègent les données.)
2. *Settings → Pages → Source : Deploy from a branch → Branch : `main` / `/ (root)`* → Save.
3. Après 1 à 2 minutes, l'appli est sur `https://chaubetmartin.github.io/jeu-de-carte/`.

### 4. Tester
Ouvre le lien sur deux appareils (ou une fenêtre normale + une fenêtre de navigation privée).
⚠️ Deux onglets du **même** navigateur = le **même** joueur.

Sur téléphone : menu du navigateur → **Ajouter à l'écran d'accueil** pour l'avoir comme une appli.

## Structure de la base (pour les prochains jeux)

```
users/{uid}                    { pseudo }
status/{uid}                   { pseudo, conns }        ← présence en ligne
invitations/{uid}/{partieId}   { fromPseudo, gameId }   ← invitations reçues
sessions/{partieId}            { gameId, hostUid, status: lobby|playing|closed,
                                 players: { uid: { pseudo, state } } }
```

Chaque jeu pourra stocker son état dans `sessions/{partieId}/...` et s'afficher dans `#game-board`.

## Après une modification
Change le numéro dans `sw.js` (`jeux-bar-v1` → `jeux-bar-v2`) pour que les téléphones récupèrent la nouvelle version.
