// ============================================================
//  RENDU des jeux qui ont leur propre écran (Mouton Mouton, Codename,
//  Trace, Autoroute, Pyramide). La Bataille et la Belote utilisent la table de table.js.
// ============================================================

import { rankOf, suitOf, isRed, RANK_LABEL, SUIT_SYMBOL, SUIT_NAME } from "./cards.js";

// h`...` fabrique du HTML en neutralisant tout ce qu'on y insère : un pseudo
// qui contient du code reste du simple texte.
const ENTITES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
class Html { constructor(texte) { this.texte = texte; } }
const inserer = (v) =>
  v instanceof Html ? v.texte
    : Array.isArray(v) ? v.map(inserer).join("")
    : v === null || v === undefined || v === false ? ""
    : String(v).replace(/[&<>"']/g, (c) => ENTITES[c]);
export const h = (morceaux, ...valeurs) =>
  new Html(morceaux.reduce((t, m, i) => t + inserer(valeurs[i - 1]) + m));

// Attribut d'un bouton ou d'un formulaire qui envoie un coup au maître du jeu.
export const coup = (move) => h`data-coup="${JSON.stringify(move)}"`;

// Bloc repliable avec les règles du jeu.
export const blocRegles = (regles) => h`
  <details class="jx-regles"><summary>Les règles</summary><ol>${regles.map((r) => h`<li>${r}</li>`)}</ol></details>`;

// Fin de partie : seul le maître du jeu peut relancer.
export const piedFin = (hote) => hote
  ? h`<button class="btn btn-primary btn-block" data-rejouer>Rejouer</button>`
  : h`<p class="muted">Le maître du jeu peut relancer une partie.</p>`;

// Valeur et dessin d'une carte (l'as est la plus forte).
export const ORDRE = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
export const valeur = (carte) => ORDRE.indexOf(rankOf(carte));
const NOMS = { J: "valet", Q: "dame", K: "roi", A: "as" };
export const nomCarte = (c) => `${NOMS[rankOf(c)] || rankOf(c)} de ${SUIT_NAME[suitOf(c)].toLowerCase()}`;
// \uFE0E demande le symbole simple : sans lui, les téléphones affichent un emoji.
export const carteHtml = (c, cle = "") => h`
  <span class="jx-carte ${isRed(c) ? "rouge" : ""}" data-cle="${cle}" role="img" aria-label="${nomCarte(c)}"><b>${RANK_LABEL[rankOf(c)] || rankOf(c)}</b><i>${SUIT_SYMBOL[suitOf(c)]}\uFE0E</i></span>`;

// afficher() ne modifie que ce qui a changé. Sans ça, le clavier du téléphone
// se fermerait dès qu'un autre joueur fait quelque chose.
export function afficher(racine, html) {
  const modele = document.createElement("template");
  modele.innerHTML = html.texte;
  enfants(racine, modele.content);
}

function enfants(vieux, neuf) {
  const a = [...vieux.childNodes], b = [...neuf.childNodes];
  b.forEach((n, i) => (a[i] ? accorder(a[i], n) : vieux.append(n)));
  a.slice(b.length).forEach((n) => n.remove());
}

function accorder(a, b) {
  if (a.nodeName !== b.nodeName || a.id !== b.id || a.dataset?.cle !== b.dataset?.cle) return a.replaceWith(b);
  if (a.nodeType !== Node.ELEMENT_NODE) {
    if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
    return;
  }
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && name !== "open") a.removeAttribute(name);
  if (a.hasAttribute("data-garde")) return; // contenu géré par le jeu lui-même (ex. la carte du cache-cache)
  enfants(a, b);
}
