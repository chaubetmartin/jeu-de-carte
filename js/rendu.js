// ============================================================
//  RENDU des jeux qui ont leur propre écran (Mouton Mouton, Nom de Code,
//  Trace, Autoroute). La Bataille et la Belote utilisent la table de table.js.
// ============================================================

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
  enfants(a, b);
}
