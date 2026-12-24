# 🃏 Jeux de bar

Appli web (PWA) pour jouer entre amis, chacun sur son téléphone.
Hébergement gratuit sur **GitHub Pages**, temps réel avec **Firebase** (offre gratuite Spark).

## Ce qui marche déjà

- **Connexion par pseudo** : on tape son pseudo, c'est tout. On reste connecté quand on rouvre l'appli.
- **Joueurs en ligne** : la liste se met à jour toute seule (un joueur qui ferme l'appli disparaît).
- **Accueil** avec 12 jeux.
- **Invitations** : on clique sur un jeu → on coche les joueurs en ligne → chacun reçoit l'invitation
  sur son écran et peut **Rejoindre** ou **Refuser**.
- **Salon d'attente** : l'hôte voit qui a rejoint, peut inviter d'autres joueurs, puis **lance la partie**.
- **Jeux de cartes : Bataille, Belote et Poker** (écran noir, glisser une carte vers l'avant pour la jouer).
- **Jeux d'ambiance et de la bande : Mouton Mouton, Codename, Trace, Autoroute, Pyramide, Blind test, Roulette russe et La Bombe** (boutons à toucher).
- **Reprise** : si un téléphone se met en veille ou recharge la page, il revient dans la partie.

## Les jeux

Celui qui invite est le **maître du jeu** : son téléphone distribue, vérifie les coups et compte les points.
Tout le monde voit le même résultat après chaque coup. Personne ne voit la pioche ni la main des autres.

- **Bataille** (2 à 6 joueurs) : chacun glisse la carte du dessus de son tas. La plus forte remporte le tour
  (As > Roi > … > 2). Égalité → « Bataille ! » : les joueurs à égalité rejouent une carte cachée + une visible.
  Le dernier joueur avec des cartes gagne (au bout de 300 tours, celui qui a le plus de cartes gagne).
- **Belote** (4 joueurs, partenaires en face) : enchères en deux tours (« Prendre » / « Passer », puis choix
  d'une autre couleur), distribution automatique du reste, obligation de fournir / couper / monter
  (l'appli refuse une carte interdite et explique pourquoi), Belote-Rebelote, dix de der, capot,
  « dedans ». Partie en 501 points.
- **Poker** (2 à 8 joueurs) : Texas Hold'em No Limit, règles de
  <https://www.ruedesjoueurs.com/poker/apprendre/regle/texas-holdem.html>. 1 000 jetons fictifs chacun
  (500, 100, 25, 5 et 1), blindes 5/10 qui montent toutes les 6 mains, relance minimum, tapis, pots
  secondaires, partage en cas d'égalité. Chacun ne voit que ses 2 cartes, le milieu et l'argent en jeu.
  Le bouton « Échanger des jetons » fait la monnaie à valeur égale : la banque n'en donne jamais plus.
- **Mouton Mouton** (3 à 16 joueurs) : répondre comme la majorité. Le maître du jeu regroupe les réponses
  qui veulent dire la même chose. Premier à 8 points, sans le mouton noir.
- **Codename** (4 à 16 joueurs, 2 équipes) : un capitaine fait deviner ses cartes avec un mot et un nombre.
  Règles de <https://codenames.one/rules/rules-fr.html>.
- **Trace** (5 cases) et **Autoroute** (10 cases), 1 à 16 joueurs : rouge ou noir, puis plus ou moins.
  À chaque erreur, on repart de la case 1.
- **La Pyramide** (3 à 12 joueurs) : deviner ses cartes, les retenir, puis bluffer. Règles de
  <https://playsobr.com/guide/regles-de-la-pyramide>, en gorgées ou en points.
- **Blind test** (3 à 16 joueurs) : chacun est DJ à son tour et lance un de ses titres likés depuis sa propre
  appli de musique. Les autres buzzent, le DJ juge. L'appli ne se connecte ni à Spotify ni à Deezer : leurs
  conditions d'utilisation ne le permettent pas pour un jeu sans leur accord.
- **Roulette russe** (2 à 16 joueurs) : chacun son tour fait tourner le barillet, 1 risque sur 6. L'écran du
  perdant explose et le nombre de tirs s'affiche en grand.
- **La Bombe** (3 à 16 joueurs) : répondre au thème, puis toucher la bombe pour l'envoyer à quelqu'un au hasard.
  Elle explose à un moment secret. La table vote si une réponse est contestée.

- **Chats et loups** (3 à 16 joueurs, dehors) : cache-cache GPS. Le maître du jeu choisit la taille de la zone,
  la durée, l'avance des chats, le nombre de loups et l'anonymat. Chaque équipe voit les siens en direct ; les
  loups reçoivent la position des chats toutes les minutes. Les règles Firebase empêchent un loup de lire le
  direct, et les positions sont effacées en fin de partie. Le téléphone doit rester allumé sur le jeu : écran
  éteint ou appli en arrière-plan, il n'envoie plus sa position. Carte : Leaflet et OpenStreetMap.

## Points, médailles, paliers et styles

- Chaque jeu rapporte des points (`js/progression.js`) : Bataille 30 au vainqueur / 5 aux autres ;
  Belote +5 par contrat réussi, +15 par capot, 40 / 10 en fin de partie ; Poker +2 par main gagnée,
  puis 50 / 25 / 15 / 5 selon la place ; Mouton Mouton, Pyramide et Blind test selon le classement ;
  Codename 30 / 8 ; Trace 10 et Autoroute 20 (moins 2 par erreur) ; Roulette russe et La Bombe +3 aux
  survivants à chaque explosion ; Chats et loups 30 au chat resté libre, 5 aux autres chats, 3 par chat
  attrapé pour un loup et +15 si les loups gagnent.
- Tous les points font le **score final**, affiché au-dessus du pseudo à l'accueil.
- **Paliers** : Bois, Bronze (100), Argent (300), Or (600), Platine (1 000), Diamant (1 600), Légende (2 500).
  Chaque palier débloque un dos de cartes et un fond de table.
- **Médailles** : bronze, argent et or pour 1, 5 et 15 victoires dans chaque jeu, plus « Habitué du bar »
  et « Touche-à-tout ».
- **Styles d'écran** au choix (bouton 🎨 Personnaliser) : Classique, Casino, Guerre, Chevalier.

Pour ajouter un jeu : créer un fichier dans `js/games/` sur le modèle de `bataille.js`,
l'ajouter dans `ENGINES` (`js/table.js`), dans `js/games.js` et dans la liste de `sw.js`.
Pour un jeu sans cartes à glisser, prendre plutôt modèle sur `mouton.js`.

Les questions et les mots se modifient dans `js/contenu/`.
Les règles se vérifient en ouvrant `tests/index.html` depuis un serveur local.

## Les fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Tous les écrans de l'appli |
| `css/style.css` | L'apparence |
| `js/firebase-config.js` | **La seule chose à modifier** : la config de ton projet Firebase |
| `js/games.js` | La liste des jeux (noms, émojis) |
| `js/app.js` | Connexion, présence, invitations, salon |
| `js/table.js` | Table de jeu commune : affichage, glisser pour jouer, moteur du maître du jeu |
| `js/cards.js` | Paquets de cartes, mélange, dessin des cartes |
| `js/games/` | Les règles de chaque jeu (la Trace et l'Autoroute partagent `trace.js`) |
| `js/contenu/` | Questions de Mouton Mouton, mots de Codename et thèmes de La Bombe |
| `js/sons.js` | Bruits d'explosion, tic-tac et vibrations |
| `js/rendu.js`, `js/mots.js`, `css/jeux.css` | Affichage et outils de Mouton Mouton, Codename, Trace et Autoroute |
| `tests/` | Vérification automatique des règles |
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
                                 players: { uid: { pseudo, state, online } },
                                 game  ← ce que tout le monde voit (texte JSON)
                                 moves/{uid} ← coup envoyé par un joueur }
hands/{partieId}/{uid}         ← la main d'un joueur (lisible par lui seul)
engine/{partieId}              ← état complet, lisible par le maître du jeu seul
chase/{partieId}               ← Chats et loups : rôles, positions en direct (par équipe) et signaux (loups)
```

⚠️ Après cette mise à jour, **republie les règles** (`database.rules.json`) dans Firebase.

## Après une modification
Change le numéro dans `sw.js` (`jeux-bar-v3` → `jeux-bar-v4`, etc.) pour que les téléphones récupèrent la nouvelle version.
