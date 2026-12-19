// ============================================================
//  NOM DE CODE (4 à 16 joueurs, 2 équipes)
//  Règles suivies : https://codenames.one/rules/rules-fr.html
//  - 25 cartes : 9 pour l'équipe qui commence, 8 pour l'autre, 7 neutres, 1 noire.
//  - Le capitaine voit les couleurs et donne un mot + un nombre.
//  - Son équipe révèle au moins 1 carte, au plus ce nombre, et s'arrête quand elle veut.
//  - Carte supplémentaire : seulement si l'équipe a du retard, c'est-à-dire des
//    cartes annoncées lors de ses tours précédents et jamais trouvées.
//  - Carte neutre ou adverse : fin du tour. Carte noire : défaite immédiate.
// ============================================================

import { MOTS } from "../contenu/mots.js";
import { shuffle } from "../cards.js";
import { normaliser, piocher } from "../mots.js";
import { h, coup, blocRegles, piedFin } from "../rendu.js";

const EQUIPES = ["rouge", "bleu"];
const AUTRE = { rouge: "bleu", bleu: "rouge" };
const REGLES = [
  "Deux équipes, chacune avec un capitaine. Seuls les capitaines voient la couleur des 25 cartes.",
  "Le capitaine donne un seul mot et un nombre : combien de cartes de son équipe sont liées à cet indice. Ensuite, il ne dit et ne montre plus rien.",
  "Son équipe discute, puis révèle les cartes une par une : au moins une, au plus le nombre annoncé. Elle peut s'arrêter plus tôt.",
  "Carte supplémentaire : en fin de tour, l'équipe peut en révéler une de plus, mais seulement s'il lui reste des cartes non trouvées de ses indices précédents.",
  "Une carte neutre ou adverse termine le tour. La carte noire fait perdre tout de suite.",
  "La première équipe dont toutes les cartes sont révélées gagne.",
  "Indices interdits : abréviation, traduction, mot qui sonne pareil, mot de la table ou de la même famille, geste ou explication. L'appli bloque les cas évidents. Pour les autres, le capitaine adverse peut refuser l'indice avant la première carte."
];

// « glace » devient « glac », pour reconnaître « glacier ».
const racine = (mot) => (mot.length > 4 && mot.endsWith("e") ? mot.slice(0, -1) : mot);

// Vrai si l'indice reprend un mot de la table, une partie ou une forme de ce mot.
// Le sens, les traductions et les sonorités ne se vérifient pas ici : c'est le
// capitaine adverse qui peut refuser l'indice.
export function tropProche(indice, mot) {
  const a = normaliser(indice), b = normaliser(mot);
  const motsB = b.split(" ");
  if (a === b || a === b + "s" || b === a + "s" || a.split(" ").some((x) => motsB.includes(x))) return true;
  const ra = racine(a), rb = racine(b);
  return (ra.length > 3 && b.includes(ra)) || (rb.length > 3 && a.startsWith(rb)) || (b.length > 4 && a.endsWith(b));
}

const restants = (st, equipe) => st.cartes.filter((c) => c.role === equipe && !c.revele).length;
const membres = (st, equipe) => st.players.filter((p) => st.equipes[p.uid] === equipe);
const estCapitaine = (st, uid) => EQUIPES.some((e) => st.capitaines[e] === uid);

function creer(players, ancien = {}) {
  return {
    kind: "nomdecode", players, host: players[0].uid, phase: "equipes",
    equipes: ancien.equipes || {}, // uid -> "rouge" ou "bleu"
    capitaines: ancien.capitaines || { rouge: null, bleu: null },
    dejaVu: ancien.dejaVu || [],
    tour: (ancien.tour || 0) + 1, // change à chaque indice : périme les vieux appuis
    donne: (ancien.donne || 0) + 1,
    cartes: [], equipe: null, indice: null, trouves: 0,
    retard: { rouge: 0, bleu: 0 }, // cartes annoncées mais jamais trouvées
    historique: [], gagnant: null, raison: "", seq: 0, flash: null
  };
}

function liberer(st, uid) {
  delete st.equipes[uid];
  for (const e of EQUIPES) if (st.capitaines[e] === uid) st.capitaines[e] = null;
}

function terminer(st, gagnant, raison) {
  Object.assign(st, { phase: "over", gagnant, raison });
}

function changerTour(st) {
  if (st.indice) st.retard[st.equipe] += Math.max(0, st.indice.nombre - st.trouves);
  for (const e of EQUIPES) st.retard[e] = Math.min(st.retard[e], restants(st, e)); // l'adversaire a pu en révéler
  st.equipe = AUTRE[st.equipe];
  st.indice = null;
  st.trouves = 0;
  st.tour += 1;
}

// Chaque action renvoie un message d'erreur, ou rien si tout va bien.
const ACTIONS = {
  choisir(st, uid, m) {
    if (!AUTRE[m.equipe]) return "Équipe inconnue";
    if (st.phase === "over") return "La partie est finie";
    if (st.phase === "play") {
      // En cours de partie, on peut seulement remplacer un capitaine parti.
      if (st.equipes[uid] !== m.equipe) return "On ne change pas d'équipe en pleine partie";
      if (estCapitaine(st, uid)) return "Tu as déjà vu les couleurs : tu restes capitaine";
    }
    if (m.capitaine && st.capitaines[m.equipe] && st.capitaines[m.equipe] !== uid) return "Cette équipe a déjà un capitaine";
    liberer(st, uid);
    st.equipes[uid] = m.equipe;
    if (m.capitaine) st.capitaines[m.equipe] = uid;
  },

  repartir(st, uid) {
    if (uid !== st.host) return "C'est le maître du jeu qui s'en occupe";
    if (st.phase !== "equipes") return "La partie a déjà commencé";
    const ordre = shuffle(st.players.map((p) => p.uid));
    st.equipes = Object.fromEntries(ordre.map((u, i) => [u, EQUIPES[i % 2]]));
    st.capitaines = { rouge: ordre[0], bleu: ordre[1] || null };
  },

  commencer(st, uid) {
    if (uid !== st.host) return "C'est le maître du jeu qui s'en occupe";
    if (st.phase !== "equipes") return "La partie a déjà commencé";
    for (const e of EQUIPES) {
      if (!st.capitaines[e]) return `Il manque un capitaine chez les ${e}s`;
      if (membres(st, e).length < 2) return `Il faut au moins 2 joueurs chez les ${e}s`;
    }
    const sans = st.players.find((p) => !st.equipes[p.uid]);
    if (sans) return `${sans.pseudo} n'a pas encore d'équipe`;
    st.equipe = shuffle(EQUIPES)[0];
    const roles = shuffle([
      ...Array(9).fill(st.equipe), ...Array(8).fill(AUTRE[st.equipe]), ...Array(7).fill("neutre"), "noire"
    ]);
    const { tirage, dejaVu } = piocher(MOTS, 25, st.dejaVu);
    st.dejaVu = dejaVu;
    st.cartes = tirage.map((mot, i) => ({ mot, role: roles[i], revele: false }));
    st.phase = "play";
    st.tour += 1;
  },

  indice(st, uid, m) {
    if (st.phase !== "play" || st.indice || st.capitaines[st.equipe] !== uid) return "Ce n'est pas à toi de donner un indice";
    const mot = String(m.mot || "").trim().slice(0, 24);
    const nombre = Number(m.nombre);
    if (!mot || /\s/.test(mot)) return "L'indice doit être un seul mot";
    if (!/^\p{L}+(['’-]\p{L}+)*$/u.test(mot)) return "L'indice ne contient que des lettres, sans chiffre ni point";
    if ((mot.length > 1 && mot === mot.toUpperCase()) || !/[aeiouy]/.test(normaliser(mot)))
      return "Pas d'abréviation. Si c'est un vrai mot, écris-le en minuscules";
    const max = restants(st, st.equipe);
    if (!Number.isInteger(nombre) || nombre < 1 || nombre > max) return `Choisis un nombre entre 1 et ${max}`;
    const proche = st.cartes.find((c) => tropProche(mot, c.mot));
    if (proche) return `Trop proche de « ${proche.mot} », qui est sur la table`;
    st.indice = { mot, nombre, equipe: st.equipe };
    st.historique.push(st.indice);
    st.trouves = 0;
    st.tour += 1;
  },

  // Le capitaine adverse annule un indice interdit, avant la première carte.
  refuser(st, uid) {
    if (st.phase !== "play" || st.capitaines[AUTRE[st.equipe]] !== uid) return "Seul le capitaine adverse peut refuser un indice";
    if (!st.indice || st.trouves) return "Trop tard pour refuser cet indice";
    st.historique.pop();
    st.indice = null;
    st.tour += 1;
  },

  reveler(st, uid, m) {
    const refus = pasAgent(st, uid);
    if (refus) return refus;
    const carte = st.cartes[m.carte];
    if (!carte) return "Carte inconnue";
    if (carte.revele) return; // double appui
    if (m.tour !== st.tour) return "Trop tard, le tour a changé";
    carte.revele = true;
    if (carte.role === "noire") return terminer(st, AUTRE[st.equipe], `Les ${st.equipe}s ont révélé la carte noire.`);
    for (const e of EQUIPES) if (!restants(st, e)) return terminer(st, e, `Tous les mots ${e}s sont trouvés.`);
    if (carte.role !== st.equipe) return changerTour(st);
    st.trouves += 1;
    if (st.trouves > st.indice.nombre) {
      st.retard[st.equipe] -= 1; // la carte supplémentaire rattrape un retard
      changerTour(st);
    } else if (st.trouves === st.indice.nombre && !st.retard[st.equipe]) {
      changerTour(st);
    }
  },

  finir(st, uid, m) {
    if (m.tour !== st.tour) return;
    const refus = pasAgent(st, uid);
    if (refus) return refus;
    if (!st.trouves) return "Il faut révéler au moins une carte";
    changerTour(st);
  }
};

function pasAgent(st, uid) {
  if (st.phase !== "play" || !st.indice) return "Attends l'indice du capitaine";
  if (st.equipes[uid] !== st.equipe || estCapitaine(st, uid)) return "Ce n'est pas à toi de deviner";
  return null;
}

export default {
  id: "nomdecode",
  minPlayers: 4,
  maxPlayers: 16,

  create: (players) => creer(players),
  again: (st, players) => creer(players, st), // on garde les équipes

  move(st, uid, m) {
    if (!st.players.some((p) => p.uid === uid)) return { error: "Tu ne joues pas dans cette partie" };
    if (!Object.hasOwn(ACTIONS, m.type)) return { error: "Action inconnue" };
    const error = ACTIONS[m.type](st, uid, m);
    return error ? { error } : { ok: true };
  },

  advance() {},

  playerLeft(st, uid) {
    const pseudo = (st.players.find((p) => p.uid === uid) || {}).pseudo || "Un joueur";
    st.players = st.players.filter((p) => p.uid !== uid);
    liberer(st, uid);
    if (st.phase === "play" && EQUIPES.some((e) => membres(st, e).length < 2))
      terminer(st, null, `${pseudo} a quitté : il faut au moins 2 joueurs par équipe.`);
  },

  // Les couleurs cachées ne partent pas ici, mais dans la main des capitaines.
  view(st) {
    return {
      kind: "nomdecode", players: st.players, host: st.host, phase: st.phase, tour: st.tour, donne: st.donne,
      equipes: st.equipes, capitaines: st.capitaines, equipe: st.equipe, indice: st.indice, trouves: st.trouves,
      retard: st.retard, historique: st.historique, gagnant: st.gagnant, raison: st.raison, flash: st.flash,
      restants: { rouge: restants(st, "rouge"), bleu: restants(st, "bleu") },
      cartes: st.cartes.map((c) => ({ ...c, role: c.revele || st.phase === "over" ? c.role : null }))
    };
  },

  hands(st) {
    return Object.fromEntries(st.players.map(({ uid }) =>
      [uid, st.phase === "play" && estCapitaine(st, uid) ? { donne: st.donne, roles: st.cartes.map((c) => c.role) } : null]));
  },

  monTour: (view, me) => view.phase === "play" && view.equipes[me] === view.equipe
    && (view.capitaines[view.equipe] === me) === !view.indice,

  html: (view, me, hand, ui) => (view.phase === "equipes" ? equipes(view, me, ui) : plateau(view, me, hand, ui))
};

// ----- Écrans -----
// Un symbole en plus de la couleur, pour les daltoniens et les bars sombres.
const SYMBOLE = { rouge: "▲", bleu: "●", neutre: "–", noire: "✕" };
const NOM = { rouge: "carte rouge", bleu: "carte bleue", neutre: "carte neutre", noire: "carte noire" };
const nomDe = (view, uid) => (view.players.find((p) => p.uid === uid) || {}).pseudo || "Quelqu'un";
const bouton = (texte, move, genre = "btn-ghost btn-block") => h`<button class="btn ${genre}" ${coup(move)}>${texte}</button>`;

function equipes(view, me, ui) {
  const sans = view.players.filter((p) => !view.equipes[p.uid]);
  return h`
    <div class="jx-corps">
      <h2>Choisis ton camp</h2>
      <div class="jx-camps">${EQUIPES.map((e) => h`
        <section class="jx-camp ${e}">
          <h3>${SYMBOLE[e]} Les ${e}s</h3>
          <p>Capitaine</p>
          ${view.capitaines[e] ? h`<p><strong>${nomDe(view, view.capitaines[e])}</strong></p>` : bouton("Je prends", { type: "choisir", equipe: e, capitaine: true })}
          <p>Joueurs</p>
          ${view.players.filter((p) => view.equipes[p.uid] === e && view.capitaines[e] !== p.uid).map((p) => h`<p><strong>${p.pseudo}</strong></p>`)}
          ${view.equipes[me] === e && view.capitaines[e] !== me ? "" : bouton("J'en suis", { type: "choisir", equipe: e, capitaine: false })}
        </section>`)}
      </div>
      ${sans.length ? h`<p class="muted">Sans équipe : ${sans.map((p) => p.pseudo).join(", ")}</p>` : ""}
      ${blocRegles(REGLES)}
    </div>
    <div class="jx-pied">${ui.hote
      ? h`${bouton("Commencer", { type: "commencer" }, "btn-primary btn-block")}${bouton("Répartir au hasard", { type: "repartir" })}`
      : h`<p class="muted">${nomDe(view, view.host)} lance quand tout le monde est prêt.</p>`}</div>`;
}

function plateau(view, me, hand, ui) {
  const moi = view.equipes[me];
  const capitaine = EQUIPES.some((e) => view.capitaines[e] === me);
  const fini = view.phase === "over";
  const devine = !fini && !capitaine && moi === view.equipe && !!view.indice;
  const roles = hand && hand.donne === view.donne ? hand.roles : null;
  const choix = devine && ui.choix !== null ? view.cartes[ui.choix] : null;

  return h`
    <div class="jx-corps jx-code">
      <div class="jx-score">${EQUIPES.map((e) => h`
        <p class="${e} ${!fini && view.equipe === e ? "actif" : ""}"><span>${SYMBOLE[e]} ${e === "rouge" ? "Rouges" : "Bleus"}${moi === e ? " (toi)" : ""}</span><strong>${view.restants[e]}</strong></p>`)}
      </div>
      ${fini ? h`<section class="jx-indice ${view.gagnant || ""}"><p class="mot">${view.gagnant ? `Les ${view.gagnant}s gagnent ! 🏆` : "Partie arrêtée"}</p><p>${view.raison}</p></section>` : h`
        <section class="jx-indice ${view.equipe}" aria-live="polite">${view.indice
          ? h`<p>Indice des ${view.equipe}s</p><p class="mot">${view.indice.mot} ${view.indice.nombre}</p>`
          : h`<p class="attend">${view.capitaines[view.equipe] ? `${nomDe(view, view.capitaines[view.equipe])} cherche un indice…` : `Les ${view.equipe}s n'ont plus de capitaine.`}</p>`}
        </section>`}
      <div class="jx-plateau ${roles && !fini ? "secret" : ""}">${view.cartes.map((c, i) => {
        const role = c.role || (roles && roles[i]);
        const classes = `jx-mot ${role || ""} ${c.revele ? "revele" : ""} ${choix === c ? "choisi" : ""}`;
        const dedans = h`<span>${c.mot}</span>${role ? h`<i aria-label="${NOM[role]}">${SYMBOLE[role]}</i>` : ""}`;
        return devine && !c.revele
          ? h`<button class="${classes}" aria-pressed="${String(choix === c)}" data-choix="${i}">${dedans}</button>`
          : h`<div class="${classes}">${dedans}</div>`;
      })}</div>
      ${view.historique.length ? h`<details class="jx-regles"><summary>Indices donnés</summary><ul>${view.historique.map((i) => h`<li>${SYMBOLE[i.equipe]} ${i.mot}, ${i.nombre}</li>`)}</ul></details>` : ""}
    </div>
    <div class="jx-pied">${fini ? piedFin(ui.hote) : pied(view, me, { moi, capitaine, devine, choix, numero: Number(ui.choix) })}</div>`;
}

function consigne(view) {
  const reste = view.indice.nombre - view.trouves;
  if (!reste) return "Carte supplémentaire : tentez-la, ou finissez le tour.";
  return `Encore ${reste} carte${reste > 1 ? "s" : ""} au maximum${view.retard[view.equipe] ? ", puis 1 supplémentaire grâce à votre retard" : ""}.`;
}

function pied(view, me, { moi, capitaine, devine, choix, numero }) {
  const monTour = moi === view.equipe;
  if (!capitaine && !view.capitaines[moi]) return h`<p>Ton équipe n'a plus de capitaine.</p>
    ${bouton("Prendre sa place et voir les couleurs", { type: "choisir", equipe: moi, capitaine: true })}`;
  if (capitaine && monTour && !view.indice) return h`
    <form class="jx-donner" ${coup({ type: "indice" })} autocomplete="off">
      <label for="jx-mot-${view.tour}">Ton indice, un seul mot</label>
      <label for="jx-nombre">Combien</label>
      <input id="jx-mot-${view.tour}" type="text" name="mot" maxlength="24" required autocapitalize="off" />
      <select id="jx-nombre" name="nombre">${Array.from({ length: view.restants[moi] }, (_, i) => h`<option value="${i + 1}">${i + 1}</option>`)}</select>
      <button class="btn btn-primary">Donner l'indice</button>
    </form>`;
  if (capitaine && monTour) return h`<p class="muted">Ton équipe réfléchit. Plus un mot, plus un geste !</p>`;
  if (capitaine) return h`<p class="muted">Cache ton écran, les couleurs sont dessus.</p>
    ${view.indice && !view.trouves ? bouton("Refuser cet indice interdit", { type: "refuser" }) : ""}`;
  if (!devine) return h`<p class="muted">${monTour ? "Attends l'indice de ton capitaine." : `Au tour des ${view.equipe}s.`}</p>`;
  return h`
    <p>${consigne(view)}</p>
    ${choix && !choix.revele
      ? bouton(`Révéler « ${choix.mot} »`, { type: "reveler", carte: numero, tour: view.tour }, "btn-primary btn-block")
      : h`<button class="btn btn-primary btn-block" disabled>Touche un mot</button>`}
    ${view.trouves ? bouton("Finir le tour", { type: "finir", tour: view.tour }) : ""}`;
}
