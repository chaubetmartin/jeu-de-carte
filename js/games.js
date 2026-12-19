// ============================================================
//  LISTE DES JEUX
//  Pour ajouter ou renommer un jeu, modifie simplement ce tableau.
//  L'« id » ne doit plus changer une fois que des parties existent.
// ============================================================

export const GAMES = [
  { id: "jeu1", name: "Jeu 1", emoji: "🃏", desc: "Bientôt disponible" },
  { id: "jeu2", name: "Jeu 2", emoji: "🎲", desc: "Bientôt disponible" },
  { id: "jeu3", name: "Jeu 3", emoji: "🍺", desc: "Bientôt disponible" },
  { id: "jeu4", name: "Jeu 4", emoji: "🎯", desc: "Bientôt disponible" },
  { id: "jeu5", name: "Jeu 5", emoji: "🔥", desc: "Bientôt disponible" }
];

export function getGame(id) {
  return GAMES.find((g) => g.id === id) || { id, name: id, emoji: "🎮", desc: "" };
}
