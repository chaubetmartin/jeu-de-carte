// ============================================================
//  LISTE DES JEUX
//  - id        : identifiant technique (ne plus le changer ensuite)
//  - minPlayers / maxPlayers : nombre de joueurs, maître du jeu compris
//  Un jeu qui a un fichier dans js/games/ (même id) est jouable,
//  les autres affichent un écran « bientôt disponible ».
// ============================================================

export const GAMES = [
  { id: "bataille", name: "Bataille", emoji: "⚔️", desc: "2 à 6 joueurs · la plus forte carte gagne", minPlayers: 2, maxPlayers: 6 },
  { id: "belote", name: "Belote", emoji: "🃏", desc: "4 joueurs · 2 équipes", minPlayers: 4, maxPlayers: 4 },
  { id: "jeu3", name: "Jeu 3", emoji: "🍺", desc: "Bientôt disponible", minPlayers: 2, maxPlayers: 8 },
  { id: "jeu4", name: "Jeu 4", emoji: "🎯", desc: "Bientôt disponible", minPlayers: 2, maxPlayers: 8 },
  { id: "jeu5", name: "Jeu 5", emoji: "🔥", desc: "Bientôt disponible", minPlayers: 2, maxPlayers: 8 }
];

export function getGame(id) {
  return GAMES.find((g) => g.id === id) || { id, name: id, emoji: "🎮", desc: "", minPlayers: 2, maxPlayers: 8 };
}

export function playersHint(game) {
  return game.minPlayers === game.maxPlayers
    ? `Se joue à ${game.minPlayers} joueurs`
    : `De ${game.minPlayers} à ${game.maxPlayers} joueurs`;
}
