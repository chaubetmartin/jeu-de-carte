// ============================================================
//  POINTS, MÉDAILLES, PALIERS ET PERSONNALISATION
//
//  - Chaque jeu rapporte des points à la fin d'une partie (et parfois en cours
//    de route : une donne gagnée à la belote, une main gagnée au poker…).
//  - Tous les points s'additionnent en un score final, affiché à l'accueil.
//  - Le score fait monter de palier (Bois → Légende). Chaque palier débloque
//    un dos de cartes et un fond de table.
//  - Les médailles récompensent les victoires dans chaque jeu.
//
//  Stockage : users/{uid}/stats = { total, jeux: { id: { points, parties, victoires } }, cles }
//  « cles » retient ce qui a déjà été compté, pour ne jamais compter deux fois.
// ============================================================

import { ref, runTransaction } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";

// ----------------------------------------------------------------
//  Paliers et objets débloqués
// ----------------------------------------------------------------
export const PALIERS = [
  { id: "bois", nom: "Bois", icone: "🪵", min: 0 },
  { id: "bronze", nom: "Bronze", icone: "🥉", min: 100 },
  { id: "argent", nom: "Argent", icone: "🥈", min: 300 },
  { id: "or", nom: "Or", icone: "🥇", min: 600 },
  { id: "platine", nom: "Platine", icone: "💠", min: 1000 },
  { id: "diamant", nom: "Diamant", icone: "💎", min: 1600 },
  { id: "legende", nom: "Légende", icone: "👑", min: 2500 }
];

// Un dos de cartes et un fond de table par palier (même ordre que PALIERS).
export const DOS = [
  { id: "classique", nom: "Rouge classique" },
  { id: "bleu", nom: "Bleu nuit" },
  { id: "emeraude", nom: "Émeraude" },
  { id: "or", nom: "Or fin" },
  { id: "casino", nom: "Damier casino" },
  { id: "royal", nom: "Royal violet" },
  { id: "arcenciel", nom: "Arc-en-ciel" }
];
export const FONDS = [
  { id: "noir", nom: "Noir" },
  { id: "feutre", nom: "Feutre vert" },
  { id: "velours", nom: "Velours bleu" },
  { id: "rubis", nom: "Velours rouge" },
  { id: "bois", nom: "Table en bois" },
  { id: "etoiles", nom: "Nuit étoilée" },
  { id: "dore", nom: "Salle dorée" }
];

// Les styles d'écran sont libres (pas besoin de palier).
export const STYLES = [
  { id: "classique", nom: "Classique", icone: "🃏", desc: "Sobre et sombre" },
  { id: "casino", nom: "Casino", icone: "🎰", desc: "Jetons, verres et fumée de cigare" },
  { id: "guerre", nom: "Guerre", icone: "🪖", desc: "Camouflage, armes et fumée" },
  { id: "chevalier", nom: "Chevalier", icone: "🏰", desc: "Tours, couronnes, or et pierres précieuses" }
];

export function palierDe(total = 0) {
  let i = 0;
  while (i + 1 < PALIERS.length && total >= PALIERS[i + 1].min) i++;
  const suivant = PALIERS[i + 1] || null;
  const debut = PALIERS[i].min;
  return {
    index: i, ...PALIERS[i], suivant,
    progression: suivant ? (total - debut) / (suivant.min - debut) : 1,
    manque: suivant ? suivant.min - total : 0
  };
}

// L'objet n°i est débloqué au palier n°i.
export const debloque = (total, i) => palierDe(total).index >= i;

// ----------------------------------------------------------------
//  Médailles
// ----------------------------------------------------------------
const NOMS_JEUX = {
  bataille: "Bataille", belote: "Belote", poker: "Poker", mouton: "Mouton Mouton", nomdecode: "Codename",
  trace: "Trace", autoroute: "Autoroute", pyramide: "La Pyramide", blindtest: "Blind test",
  roulette: "Roulette russe", bombe: "La Bombe", cachecache: "Chats et loups"
};
const NIVEAUX_MEDAILLE = [
  { victoires: 1, metal: "bronze", icone: "🥉" },
  { victoires: 5, metal: "argent", icone: "🥈" },
  { victoires: 15, metal: "or", icone: "🥇" }
];

// Liste de toutes les médailles, obtenues ou non.
export function medaillesDe(stats) {
  const jeux = (stats && stats.jeux) || {};
  const liste = [];
  for (const [id, nom] of Object.entries(NOMS_JEUX)) {
    const v = (jeux[id] && jeux[id].victoires) || 0;
    for (const n of NIVEAUX_MEDAILLE) {
      liste.push({
        id: `${id}-${n.metal}`, icone: n.icone, nom: `${nom} ${n.metal}`,
        desc: n.victoires === 1 ? `Gagner 1 fois à ${nom}` : `Gagner ${n.victoires} fois à ${nom}`,
        obtenue: v >= n.victoires
      });
    }
  }
  const parties = Object.values(jeux).reduce((s, j) => s + (j.parties || 0), 0);
  const varies = Object.values(jeux).filter((j) => (j.parties || 0) > 0).length;
  liste.push(
    { id: "habitue", icone: "🍻", nom: "Habitué du bar", desc: "Finir 25 parties", obtenue: parties >= 25 },
    { id: "touche-a-tout", icone: "🎲", nom: "Touche-à-tout", desc: "Jouer à 6 jeux différents", obtenue: varies >= 6 }
  );
  return liste;
}

// ----------------------------------------------------------------
//  Points de chaque jeu
//  gains(view) renvoie { cle, points: { uid: n }, gagnants: [uid], fin } ou null.
//  « cle » distingue chaque moment qui rapporte (fin de partie, donne, main…).
// ----------------------------------------------------------------
const tous = (view) => view.players.map((p) => p.uid);
const pourTous = (view, f) => Object.fromEntries(tous(view).map((u) => [u, f(u)]));
const fini = (view) => view.phase === "over" && !view.aborted;

// Classement selon un score (plus grand = mieux) : 1er 30, 2e 15, 3e 10, les autres 5.
function selonScore(view, score, gagnants) {
  const tri = tous(view).sort((a, b) => score(b) - score(a));
  if (!tri.length || !score(tri[0])) gagnants = []; // personne n'a marqué : pas de vainqueur
  const bareme = [30, 15, 10];
  const points = {};
  tri.forEach((u, i) => {
    const rang = tri.findIndex((x) => score(x) === score(u)); // ex aequo = même rang
    points[u] = bareme[rang] ?? 5;
    if (i === 0 && !gagnants) gagnants = tri.filter((x) => score(x) === score(u));
  });
  return { points, gagnants };
}

const GAINS = {
  // Bataille : le vainqueur 30, les autres 5.
  bataille(view) {
    if (!fini(view)) return null;
    return { cle: "fin", fin: true, gagnants: view.winner ? [view.winner] : [], points: pourTous(view, (u) => (u === view.winner ? 30 : 5)) };
  },
  // Belote : contrat réussi +5 pour l'équipe qui a pris, capot +15. Fin : 40 / 10.
  belote(view) {
    const equipe = (u) => view.players.findIndex((p) => p.uid === u) % 2;
    if (fini(view)) {
      const g = tous(view).filter((u) => equipe(u) === view.winnerTeam);
      return { cle: "fin", fin: true, gagnants: g, points: pourTous(view, (u) => (g.includes(u) ? 40 : 10)) };
    }
    if (view.phase === "pause" && view.after === "donne" && view.summary) {
      const s = view.summary;
      const capot = s.capot ? (s.pts[0] === 252 ? 0 : 1) : null;
      return {
        cle: `donne-${view.donne}`,
        points: pourTous(view, (u) => (s.made && equipe(u) === s.takerTeam ? 5 : 0) + (equipe(u) === capot ? 15 : 0))
      };
    }
    return null;
  },
  // Poker : chaque main gagnée +2. Fin : 1er 50, 2e 25, 3e 15, les autres 5.
  poker(view) {
    if (fini(view) && view.classement) {
      const bareme = [50, 25, 15];
      return {
        cle: "fin", fin: true, gagnants: [view.classement[0]],
        points: Object.fromEntries(view.classement.map((u, i) => [u, bareme[i] ?? 5]))
      };
    }
    if (view.phase === "pause" && view.resultat && view.resultat.gagnants) {
      return { cle: `main-${view.main}`, points: Object.fromEntries(view.resultat.gagnants.map((u) => [u, 2])) };
    }
    return null;
  },
  // Mouton Mouton : gagnants 30, les autres 1 point par point marqué (+5).
  mouton(view) {
    if (!fini(view)) return null;
    const g = view.gagnants || [];
    return { cle: "fin", fin: true, gagnants: g, points: pourTous(view, (u) => (g.includes(u) ? 30 : 5 + (view.scores[u] || 0))) };
  },
  // Codename : l'équipe gagnante 30, l'autre 8.
  nomdecode(view) {
    if (!fini(view) || !view.gagnant) return null;
    const g = tous(view).filter((u) => view.equipes[u] === view.gagnant);
    return { cle: "fin", fin: true, gagnants: g, points: pourTous(view, (u) => (g.includes(u) ? 30 : 8)) };
  },
  // Trace (5 cases) : 10 points, moins 2 par erreur (minimum 3). Autoroute : 20, moins 2 (minimum 5).
  trace: (view) => traceGains(view, 10, 3),
  autoroute: (view) => traceGains(view, 20, 5),
  // Pyramide : classement selon ce qu'on a donné.
  pyramide(view) {
    if (!fini(view)) return null;
    return { cle: "fin", fin: true, ...selonScore(view, (u) => view.donnes[u] || 0) };
  },
  // Blind test : classement selon les titres trouvés, +2 par titre.
  blindtest(view) {
    if (!fini(view)) return null;
    const r = selonScore(view, (u) => view.scores[u] || 0);
    for (const u in r.points) r.points[u] += 2 * (view.scores[u] || 0);
    if (!Math.max(0, ...Object.values(view.scores))) r.gagnants = [];
    return { cle: "fin", fin: true, ...r };
  },
  // Chats et loups : chat encore libre 30, chat attrapé 5. Loup : 3 par chat attrapé, +15 si les loups gagnent.
  cachecache(view) {
    if (!fini(view) || !view.bilan) return null;
    const { roles, captures, vivants } = view.bilan;
    const loups = view.gagnant === "loups";
    return {
      cle: "fin", fin: true,
      gagnants: tous(view).filter((u) => (roles[u] === "loup" ? loups : vivants.includes(u))),
      points: pourTous(view, (u) => (roles[u] === "loup" ? 3 * (captures[u] || 0) + (loups ? 15 : 0) : vivants.includes(u) ? 30 : 5))
    };
  },
  // Roulette russe et La Bombe : à chaque explosion, les survivants gagnent 3 points.
  roulette: (view) => survie(view),
  bombe: (view) => survie(view)
};

function traceGains(view, base, plancher) {
  if (view.phase !== "reussi" || !view.actif) return null;
  const erreurs = (view.rates && view.rates[view.actif]) || 0;
  return { cle: `reussi-${view.actif}-${view.tour}`, fin: true, gagnants: [view.actif], points: { [view.actif]: Math.max(plancher, base - 2 * erreurs) } };
}

function survie(view) {
  if (view.phase !== "boum" || !view.perdant) return null;
  return { cle: `boum-${view.tour}`, points: pourTous(view, (u) => (u === view.perdant ? 0 : 3)) };
}

export function gainsPour(view) {
  const f = GAINS[view.kind];
  return f ? f(view) : null;
}

// Ajoute mes points (une seule fois par moment) dans users/{uid}/stats.
// Retourne les points gagnés, ou 0 si déjà comptés.
const dejaVus = new Set(); // évite de redemander à Firebase à chaque mise à jour

export async function attribuer(db, uid, sessionId, view) {
  const g = gainsPour(view);
  if (!g || !(uid in g.points)) return 0;
  const cle = `${sessionId}_${view.partie || 1}_${g.cle}`.replace(/[.#$/[\]]/g, "_");
  if (dejaVus.has(cle)) return 0;
  dejaVus.add(cle);
  const pts = g.points[uid] || 0;
  let ajoute = 0;
  await runTransaction(ref(db, `users/${uid}/stats`), (stats) => {
    stats = stats || {};
    stats.cles = stats.cles || {};
    if (stats.cles[cle]) { ajoute = 0; return; } // déjà compté : on ne change rien
    stats.cles[cle] = true;
    stats.total = (stats.total || 0) + pts;
    stats.jeux = stats.jeux || {};
    const j = stats.jeux[view.kind] || { points: 0, parties: 0, victoires: 0 };
    j.points += pts;
    if (g.fin) j.parties += 1;
    if (g.fin && (g.gagnants || []).includes(uid)) j.victoires += 1;
    stats.jeux[view.kind] = j;
    ajoute = pts;
    return stats;
  });
  return ajoute;
}

// ----------------------------------------------------------------
//  Apparence (style, dos de cartes, fond) appliquée à toute l'appli
// ----------------------------------------------------------------
const DECORS = {
  casino: ["🎰", "🍸", "🚬", "🥃", "🎲", "💰", "♠️", "🍾", "♦️", "💵"],
  guerre: ["🪖", "💣", "⚔️", "🎖️", "💥", "🛡️", "🗡️", "🚁", "🏹", "🧨"],
  chevalier: ["🏰", "👑", "💎", "🗡️", "🛡️", "🐉", "🪙", "🏹", "🦄", "📜"]
};

export function appliquerApparence({ style = "classique", dos = "classique", fond = "noir" } = {}) {
  const b = document.body;
  b.dataset.theme = style;
  b.dataset.dos = dos;
  b.dataset.fond = fond;
  let decor = document.getElementById("decor");
  if (!decor) {
    decor = document.createElement("div");
    decor.id = "decor";
    decor.setAttribute("aria-hidden", "true");
    b.prepend(decor);
  }
  const emojis = DECORS[style] || [];
  // Positions fixes (pas de hasard) : le décor ne bouge pas d'un écran à l'autre.
  decor.replaceChildren(...Array.from({ length: emojis.length ? 18 : 0 }, (_, i) => {
    const s = document.createElement("span");
    s.textContent = emojis[i % emojis.length];
    s.style.left = `${(i * 37 + 7) % 96}%`;
    s.style.top = `${(i * 53 + 11) % 94}%`;
    s.style.rotate = `${((i * 47) % 50) - 25}deg`;
    s.style.fontSize = `${2 + ((i * 13) % 10) / 4}rem`;
    return s;
  }));
  if (style === "guerre") for (let i = 0; i < 3; i++) {
    const f = document.createElement("i");
    f.className = "fumee f" + i;
    decor.append(f);
  }
  try { localStorage.setItem("apparence", JSON.stringify({ style, dos, fond })); } catch (_) { /* navigation privée */ }
}

export function apparenceEnregistree() {
  try { return JSON.parse(localStorage.getItem("apparence")) || {}; } catch (_) { return {}; }
}
