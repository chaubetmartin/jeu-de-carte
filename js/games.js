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
  { id: "poker", name: "Poker", emoji: "💰", desc: "2 à 8 joueurs · Texas Hold'em, jetons", minPlayers: 2, maxPlayers: 8 },
  { id: "mouton", name: "Mouton Mouton", emoji: "🐑", desc: "3 à 16 joueurs · réponds comme le troupeau", minPlayers: 3, maxPlayers: 16 },
  { id: "nomdecode", name: "Codename", emoji: "🕵️", desc: "4 à 16 joueurs · un mot, un nombre, 2 équipes", minPlayers: 4, maxPlayers: 16 },
  { id: "trace", name: "Trace", emoji: "👣", desc: "1 à 16 joueurs · 5 cartes sans se tromper", minPlayers: 1, maxPlayers: 16 },
  { id: "autoroute", name: "Autoroute", emoji: "🛣️", desc: "1 à 16 joueurs · la Trace en 10 cartes", minPlayers: 1, maxPlayers: 16 },
  { id: "pyramide", name: "La Pyramide", emoji: "🔺", desc: "3 à 12 joueurs · retiens tes cartes et bluffe", minPlayers: 3, maxPlayers: 12 },
  { id: "blindtest", name: "Blind test", emoji: "🎧", desc: "3 à 16 joueurs · vos titres likés, des buzzers", minPlayers: 3, maxPlayers: 16 },
  { id: "roulette", name: "Roulette russe", emoji: "💥", desc: "2 à 16 joueurs · 6 chambres, 1 balle", minPlayers: 2, maxPlayers: 16 },
  { id: "bombe", name: "La Bombe", emoji: "💣", desc: "3 à 16 joueurs · réponds et refile-la", minPlayers: 3, maxPlayers: 16 },
  { id: "cachecache", name: "Chats et loups", emoji: "🐺", desc: "3 à 16 joueurs · cache-cache GPS, dehors", minPlayers: 3, maxPlayers: 16 }
];

export function getGame(id) {
  return GAMES.find((g) => g.id === id) || { id, name: id, emoji: "🎮", desc: "", minPlayers: 2, maxPlayers: 8 };
}

export function playersHint(game) {
  return game.minPlayers === game.maxPlayers
    ? `Se joue à ${game.minPlayers} joueurs`
    : `De ${game.minPlayers} à ${game.maxPlayers} joueurs`;
}
