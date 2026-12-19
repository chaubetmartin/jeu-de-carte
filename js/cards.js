// ============================================================
//  CARTES : paquets, mélange, affichage
//  Une carte = un texte court : rang + couleur.
//    rangs   : 2 3 4 5 6 7 8 9 10 J Q K A   (J = Valet, Q = Dame, K = Roi)
//    couleurs: S = Pique ♠, H = Cœur ♥, D = Carreau ♦, C = Trèfle ♣
//  Exemples : "AS" = As de pique, "10H" = 10 de cœur, "JC" = Valet de trèfle
// ============================================================

export const SUITS = ["S", "H", "D", "C"];
export const SUIT_SYMBOL = { S: "♠", H: "♥", D: "♦", C: "♣" };
export const SUIT_NAME = { S: "Pique", H: "Cœur", D: "Carreau", C: "Trèfle" };
export const RANK_LABEL = { J: "V", Q: "D", K: "R" }; // affichage à la française

export const rankOf = (card) => card.slice(0, -1);
export const suitOf = (card) => card.slice(-1);
export const isRed = (card) => suitOf(card) === "H" || suitOf(card) === "D";

export function makeDeck(ranks) {
  const deck = [];
  for (const s of SUITS) for (const r of ranks) deck.push(r + s);
  return deck;
}
export const DECK_52 = () => makeDeck(["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"]);
export const DECK_32 = () => makeDeck(["7", "8", "9", "10", "J", "Q", "K", "A"]);

// Mélange équitable (Fisher-Yates) avec l'aléatoire sécurisé du navigateur.
export function shuffle(cards) {
  const a = cards.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function cardLabel(card) {
  const r = rankOf(card);
  return (RANK_LABEL[r] || r) + SUIT_SYMBOL[suitOf(card)];
}

// Firebase ne garde pas les tableaux vides et peut renvoyer un tableau
// sous forme d'objet : on remet toujours un vrai tableau.
export const arr = (x) => (Array.isArray(x) ? x.filter((v) => v != null) : x ? Object.values(x) : []);

// Élément HTML d'une carte (face visible ou cachée).
export function cardElement(card, { faceDown = false, small = false } = {}) {
  const node = document.createElement("div");
  node.className = "pcard" + (small ? " small" : "");
  if (faceDown || !card) {
    node.classList.add("back");
    return node;
  }
  if (isRed(card)) node.classList.add("red");
  const r = rankOf(card);
  const label = RANK_LABEL[r] || r;
  const sym = SUIT_SYMBOL[suitOf(card)];
  const corner = document.createElement("span");
  corner.className = "corner";
  corner.textContent = label + "\n" + sym;
  const center = document.createElement("span");
  center.className = "pip";
  center.textContent = sym;
  const corner2 = corner.cloneNode(true);
  corner2.classList.add("bottom");
  node.append(corner, center, corner2);
  node.dataset.card = card;
  return node;
}
