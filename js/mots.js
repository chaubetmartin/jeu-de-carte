// Comparaison de mots et tirage au sort, pour Mouton Mouton et Nom de Code.
import { shuffle } from "./cards.js";

const ARTICLES = new Set(["le", "la", "les", "l", "un", "une", "des", "du", "de", "d"]);

// « Les Éléphants ! » et « elephant » deviennent identiques.
export function normaliser(texte) {
  const propre = String(texte).toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae")
    .normalize("NFD").replace(/\p{M}/gu, "");
  const mots = propre.match(/[a-z0-9]+/g) || [];
  const utiles = mots.filter((m) => !ARTICLES.has(m));
  return (utiles.length ? utiles : mots)
    .map((m) => (m.length > 3 && /[sx]$/.test(m) ? m.slice(0, -1) : m)).join(" ");
}

// Tire au sort en évitant ce qui est déjà sorti, tant que c'est possible.
// Renvoie le tirage et la nouvelle liste de ce qui est déjà sorti.
export function piocher(liste, nombre, dejaVu) {
  let neufs = liste.filter((x) => !dejaVu.includes(x));
  if (neufs.length < nombre) { neufs = liste; dejaVu = []; }
  const tirage = shuffle(neufs).slice(0, nombre);
  return { tirage, dejaVu: [...dejaVu, ...tirage] };
}
