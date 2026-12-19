// ============================================================
//  LA PYRAMIDE (3 à 12 joueurs, 52 cartes)
//  Règles suivies : https://playsobr.com/guide/regles-de-la-pyramide
//  1. Quatre manches de prédiction, chacun son tour. Raté : on prend la mise
//     (le numéro de la manche). Juste : on la donne au joueur de son choix.
//  2. Les cartes se cachent : même leur propriétaire ne les voit plus.
//  3. La pyramide : le maître du jeu retourne les cartes depuis la base. On annonce
//     (vrai ou bluff) avoir la même valeur et on désigne quelqu'un, qui accepte la
//     mise de la rangée, ou conteste : le perdant prend alors le double.
//  4. Chacun devine ses 4 cartes cachées, dans l'ordre (mise de 1 à 4).
//  Gagne celui qui a le plus donné.
//
//  Précisions que la page ne donne pas :
//  - l'as est la carte la plus forte ;
//  - manche 3 : une carte égale à une des deux bornes est « en dehors » ;
//  - une carte déjà retournée ne peut pas servir de preuve une deuxième fois
//    avant la prochaine carte de la pyramide ;
//  - un bluff démasqué compte comme donné par celui qui a contesté ;
//  - s'il n'y a pas assez de cartes (10 joueurs et plus), on ajoute un paquet.
// ============================================================

import { DECK_52, SUITS, SUIT_SYMBOL, SUIT_NAME, RANK_LABEL, shuffle, rankOf, suitOf, isRed } from "../cards.js";
import { h, coup, blocRegles, piedFin, carteHtml, nomCarte, valeur, ORDRE } from "../rendu.js";

const RANGEES = { classique: [5, 4, 3, 2, 1], express: [3, 2, 1] };
const MANCHES = [
  { question: "Rouge ou noir ?", choix: { rouge: "♥\uFE0E Rouge", noir: "♠\uFE0E Noir" } },
  { question: "Plus haut, plus bas ou égal à ta 1re carte ?", choix: { moins: "▼ Plus bas", egal: "= Égal", plus: "▲ Plus haut" } },
  { question: "Entre tes deux premières cartes, ou en dehors ?", choix: { entre: "Entre", dehors: "En dehors" } },
  { question: "Quelle couleur exacte ?", choix: Object.fromEntries(SUITS.map((s) => [s, `${SUIT_SYMBOL[s]}\uFE0E ${SUIT_NAME[s]}`])) }
];
const REGLES = [
  "Quatre manches pour recevoir tes 4 cartes : rouge ou noir, puis plus haut, plus bas ou égal à la 1re, puis entre les deux premières ou en dehors, puis la couleur exacte.",
  "La mise est le numéro de la manche. Raté, tu la prends. Juste, tu la donnes à qui tu veux.",
  "Retiens tes cartes : elles se cachent ensuite, et plus personne ne peut les regarder.",
  "Le maître du jeu retourne la pyramide depuis la base. La 1re rangée vaut 1, la suivante 2, jusqu'au sommet.",
  "À chaque carte, tu peux annoncer que tu as la même valeur, même si c'est faux, et désigner quelqu'un. Une annonce à la fois.",
  "Le joueur désigné accepte et prend la mise, ou conteste. Si tu montres la bonne carte, il prend le double. Sinon, c'est toi.",
  "Une carte montrée reste visible jusqu'à la prochaine carte de la pyramide. Elle ne peut pas servir de preuve deux fois d'ici là.",
  "À la fin, devine tes 4 cartes dans l'ordre, pour 1, 2, 3 puis 4. Valeur et couleur exactes : tu donnes la mise. Valeur seule : rien. Raté : tu la prends.",
  "Le gagnant est celui qui a le plus donné, pas celui qui a le moins pris."
];

const pseudoDe = (st, uid) => (st.players.find((p) => p.uid === uid) || {}).pseudo || "Quelqu'un";
const unite = (st, n) => `${n} ${st.sansAlcool ? "point" : "gorgée"}${n > 1 ? "s" : ""}`;
const hasard = (liste) => shuffle(liste)[0];

// Rangée de la n-ième carte retournée (0 = base). Sa mise est rangée + 1.
function rangeeDe(format, n) {
  let r = 0;
  for (const taille of RANGEES[format]) {
    if (n < taille) return r;
    n -= taille;
    r += 1;
  }
  return r;
}
const miseEnCours = (st) => rangeeDe(st.format, st.retournees - 1) + 1;
const carteEnCours = (st) => st.pyramide[st.retournees - 1];

const prendre = (st, uid, n) => { st.pris[uid] = (st.pris[uid] || 0) + n; };
function donner(st, de, a, n) {
  st.donnes[de] = (st.donnes[de] || 0) + n;
  prendre(st, a, n);
}
const noter = (st, texte) => { st.journal = [texte, ...st.journal].slice(0, 4); };
const montrerTout = (st, oui) => {
  for (const uid of Object.keys(st.cartes)) st.visibles[uid] = st.cartes[uid].map(() => oui);
};

// Nouvelle file de passage (prédictions ou devinettes).
function nouvelleFile(st) {
  st.file = st.players.map((p) => p.uid);
  st.numero = 0; // carte à deviner
  st.mise = 0; // mise à donner, quand le joueur a réussi
}

function finManche(st) {
  if (st.phase === "devinettes") return finir(st);
  st.manche += 1;
  if (st.manche > 4) st.phase = "memo";
  else nouvelleFile(st);
}

function joueurSuivant(st) {
  st.mise = 0;
  st.tour += 1;
  if (st.phase === "devinettes" && st.numero < 3) {
    st.numero += 1;
    return;
  }
  st.numero = 0;
  st.file.shift();
  if (!st.file.length) finManche(st);
}

function finir(st) {
  st.phase = "over";
  st.tour += 1;
  montrerTout(st, true);
}

function predictionJuste(annonce, carte, cartes) {
  const v = valeur(carte), [a, b] = cartes.map(valeur);
  if (cartes.length === 0) return isRed(carte) === (annonce === "rouge");
  if (cartes.length === 1) return annonce === (v > a ? "plus" : v < a ? "moins" : "egal");
  if (cartes.length === 2) return annonce === (v > Math.min(a, b) && v < Math.max(a, b) ? "entre" : "dehors");
  return annonce === suitOf(carte);
}

const enJeu = (st, uid, phase) => {
  if (st.phase !== phase) return "Trop tard, la partie a avancé";
  return st.file[0] === uid ? null : "Ce n'est pas ton tour";
};
const annonceDe = (st, id, etat) => st.annonces.find((a) => a.id === id && a.etat === etat);
const retirer = (st, annonce) => { st.annonces = st.annonces.filter((a) => a !== annonce); };

// Chaque action renvoie un message d'erreur, ou rien si tout va bien.
const ACTIONS = {
  regler(st, uid, m) {
    if (uid !== st.host) return "C'est le maître du jeu qui choisit";
    if (st.phase !== "reglage") return;
    if (!Object.hasOwn(RANGEES, m.format)) return "Choisis une pyramide";
    st.format = m.format;
    st.sansAlcool = m.unite === "points";
    const taille = RANGEES[st.format].reduce((a, b) => a + b);
    const paquets = Math.ceil((taille + 4 * st.players.length) / 52);
    st.paquet = shuffle(Array.from({ length: paquets }, DECK_52).flat());
    st.pyramide = st.paquet.splice(0, taille);
    for (const p of st.players) { st.cartes[p.uid] = []; st.visibles[p.uid] = []; }
    st.phase = "prediction";
    st.manche = 1;
    nouvelleFile(st);
    st.tour += 1;
  },

  predire(st, uid, m) {
    if (m.tour !== st.tour) return; // double appui
    const refus = enJeu(st, uid, "prediction");
    if (refus) return refus;
    const { choix } = MANCHES[st.manche - 1];
    if (st.mise || !Object.hasOwn(choix, m.annonce)) return "Annonce impossible";
    const carte = st.paquet.pop();
    const juste = predictionJuste(m.annonce, carte, st.cartes[uid]);
    st.cartes[uid].push(carte);
    st.visibles[uid].push(true);
    const dit = choix[m.annonce].replace(/^\S+ (?=\S)/, "").toLowerCase();
    st.dernier = { carte, juste, texte: `${pseudoDe(st, uid)} : « ${m.annonce === "dehors" ? "en dehors" : dit} », ${juste ? "juste !" : "raté !"}` };
    resultat(st, uid, juste ? "juste" : "rate", st.manche);
  },

  deviner(st, uid, m) {
    if (m.tour !== st.tour) return;
    const refus = enJeu(st, uid, "devinettes");
    if (refus) return refus;
    if (st.mise || !ORDRE.includes(m.valeur) || !SUITS.includes(m.couleur)) return "Choisis une valeur et une couleur";
    const carte = st.cartes[uid][st.numero];
    st.visibles[uid][st.numero] = true;
    const issue = carte === m.valeur + m.couleur ? "juste" : rankOf(carte) === m.valeur ? "moitie" : "rate";
    st.dernier = {
      carte, juste: issue === "juste",
      texte: `${pseudoDe(st, uid)} : « ${nomCarte(m.valeur + m.couleur)} », ${{ juste: "exact !", moitie: "bonne valeur seulement, rien ne se passe.", rate: "raté !" }[issue]}`
    };
    resultat(st, uid, issue, st.numero + 1);
  },

  // Donner sa mise après une prédiction ou une devinette juste.
  donner(st, uid, m) {
    if (m.tour !== st.tour) return;
    if (st.file[0] !== uid || !st.mise) return "Tu n'as rien à donner";
    if (m.cible === uid || !st.players.some((p) => p.uid === m.cible)) return "Choisis un autre joueur";
    donner(st, uid, m.cible, st.mise);
    st.dernier.texte += ` ${pseudoDe(st, m.cible)} prend ${unite(st, st.mise)}.`;
    joueurSuivant(st);
  },

  // Le maître du jeu retourne la carte suivante (la première cache toutes les mains).
  retourner(st, uid, m) {
    if (uid !== st.host) return "C'est le maître du jeu qui retourne les cartes";
    if (m.tour !== st.tour) return;
    if (st.phase !== "memo" && st.phase !== "pyramide") return "Trop tard, la partie a avancé";
    if (st.annonces.length) return "Il reste une annonce à régler";
    montrerTout(st, false);
    st.journal = [];
    st.tour += 1;
    if (st.retournees < st.pyramide.length) {
      st.phase = "pyramide";
      st.retournees += 1;
    } else {
      st.phase = "devinettes";
      st.dernier = null;
      nouvelleFile(st);
    }
  },

  annoncer(st, uid, m) {
    if (st.phase !== "pyramide" || m.tour !== st.tour) return "Trop tard, la carte a changé";
    if (st.annonces.some((a) => a.de === uid)) return "Une annonce à la fois";
    if (m.cible === uid || !st.players.some((p) => p.uid === m.cible)) return "Choisis un autre joueur";
    st.annonceId += 1;
    st.annonces.push({ id: st.annonceId, de: uid, contre: m.cible, etat: "attente" });
  },

  accepter(st, uid, m) {
    const a = annonceDe(st, m.id, "attente");
    if (!a) return;
    if (a.contre !== uid) return "Cette annonce ne te vise pas";
    const mise = miseEnCours(st), valeurDemandee = rankOf(carteEnCours(st));
    donner(st, a.de, uid, mise);
    if (!st.cartes[a.de].some((c) => rankOf(c) === valeurDemandee)) st.bluffs[a.de] = (st.bluffs[a.de] || 0) + 1;
    noter(st, `${pseudoDe(st, uid)} accepte l'annonce de ${pseudoDe(st, a.de)} et prend ${unite(st, mise)}.`);
    retirer(st, a);
  },

  contester(st, uid, m) {
    const a = annonceDe(st, m.id, "attente");
    if (!a) return;
    if (a.contre !== uid) return "Cette annonce ne te vise pas";
    a.etat = "conteste";
  },

  montrer(st, uid, m) {
    const a = annonceDe(st, m.id, "conteste");
    if (!a) return;
    if (a.de !== uid) return "Ce n'est pas ton annonce";
    if (st.visibles[uid][m.carte] !== false) return "Choisis une carte encore cachée";
    st.visibles[uid][m.carte] = true;
    const carte = st.cartes[uid][m.carte];
    const vrai = rankOf(carte) === rankOf(carteEnCours(st));
    reglerContestation(st, a, vrai, `${pseudoDe(st, uid)} montre ${nomCarte(carte)} : ${vrai ? "c'était vrai !" : "perdu !"}`);
  },

  renoncer(st, uid, m) {
    const a = annonceDe(st, m.id, "conteste");
    if (!a) return;
    if (a.de !== uid) return "Ce n'est pas ton annonce";
    reglerContestation(st, a, false, `${pseudoDe(st, uid)} ne montre rien.`);
  },

  // Un joueur ne répond plus (téléphone éteint, parti au comptoir) : on joue pour lui.
  remplacer(st, uid, m) {
    if (uid !== st.host) return "Seul le maître du jeu peut faire ça";
    if (m.tour !== st.tour) return;
    if (st.phase === "pyramide") {
      const a = st.annonces.find((x) => x.id === m.id);
      if (!a || a.etat !== m.etat) return;
      return a.etat === "attente" ? ACTIONS.accepter(st, a.contre, m) : ACTIONS.renoncer(st, a.de, m);
    }
    const absent = st.file[0];
    if (st.mise) return ACTIONS.donner(st, absent, { tour: st.tour, cible: hasard(st.players.filter((p) => p.uid !== absent)).uid });
    if (st.phase === "prediction") return ACTIONS.predire(st, absent, { tour: st.tour, annonce: hasard(Object.keys(MANCHES[st.manche - 1].choix)) });
    if (st.phase === "devinettes") return ACTIONS.deviner(st, absent, { tour: st.tour, valeur: hasard(ORDRE), couleur: hasard(SUITS) });
  }
};

// Suite d'une prédiction ou d'une devinette : donner, rien, ou prendre la mise.
function resultat(st, uid, issue, mise) {
  if (issue === "juste") {
    st.mise = mise;
    st.tour += 1;
    return;
  }
  if (issue === "rate") {
    prendre(st, uid, mise);
    st.dernier.texte += ` ${pseudoDe(st, uid)} prend ${unite(st, mise)}.`;
  }
  joueurSuivant(st);
}

function reglerContestation(st, a, vrai, texte) {
  const mise = 2 * miseEnCours(st);
  const [gagnant, perdant] = vrai ? [a.de, a.contre] : [a.contre, a.de];
  donner(st, gagnant, perdant, mise);
  noter(st, `${texte} ${pseudoDe(st, perdant)} prend ${unite(st, mise)}.`);
  retirer(st, a);
}

export default {
  id: "pyramide",
  minPlayers: 3,
  maxPlayers: 12,

  create: (players) => creer(players),
  again: (st, players) => creer(players, st.tour + 1),

  move(st, uid, m) {
    if (!st.players.some((p) => p.uid === uid)) return { error: "Tu ne joues pas dans cette partie" };
    if (!Object.hasOwn(ACTIONS, m.type)) return { error: "Action inconnue" };
    const error = ACTIONS[m.type](st, uid, m);
    return error ? { error } : { ok: true };
  },

  advance() {},

  playerLeft(st, uid) {
    const etaitActif = st.file[0] === uid;
    st.players = st.players.filter((p) => p.uid !== uid);
    delete st.cartes[uid];
    delete st.visibles[uid];
    st.annonces = st.annonces.filter((a) => a.de !== uid && a.contre !== uid);
    st.file = st.file.filter((u) => u !== uid);
    if (st.phase === "over") return;
    if (st.players.length < 2) {
      st.aborted = true;
      finir(st);
    } else if (etaitActif && (st.phase === "prediction" || st.phase === "devinettes")) {
      st.mise = 0;
      st.numero = 0;
      st.tour += 1;
      if (!st.file.length) finManche(st);
    }
  },

  // Une carte cachée ne part jamais d'ici, même vers son propriétaire.
  view(st) {
    return {
      kind: "pyramide", players: st.players, host: st.host, phase: st.phase, tour: st.tour,
      format: st.format, sansAlcool: st.sansAlcool, manche: st.manche, actif: st.file[0] || null,
      suivant: st.file[1] || null, numero: st.numero, mise: st.mise, dernier: st.dernier, journal: st.journal,
      cartes: Object.fromEntries(st.players.map(({ uid }) =>
        [uid, (st.cartes[uid] || []).map((c, i) => (st.visibles[uid][i] ? c : null))])),
      taille: st.pyramide.length, retournees: st.retournees, pyramide: st.pyramide.slice(0, st.retournees),
      annonces: st.annonces, pris: st.pris, donnes: st.donnes,
      bluffs: st.phase === "over" ? st.bluffs : null, aborted: st.aborted, flash: st.flash
    };
  },

  hands: () => null,

  monTour: (view, me) => view.actif === me && (view.phase === "prediction" || view.phase === "devinettes")
    || view.annonces.some((a) => (a.etat === "attente" ? a.contre : a.de) === me),

  html(view, me, hand, ui) {
    return { reglage, prediction: passage, devinettes: passage, memo, pyramide, over: fin }[view.phase](view, me, ui);
  }
};

function creer(players, tour = 0) {
  return {
    kind: "pyramide", players, host: players[0].uid, phase: "reglage", tour,
    format: "classique", sansAlcool: false, paquet: [], pyramide: [], retournees: 0,
    cartes: {}, visibles: {}, // par joueur : ses cartes, et lesquelles sont face visible
    manche: 0, file: [], numero: 0, mise: 0, dernier: null,
    annonces: [], annonceId: 0, journal: [],
    pris: {}, donnes: {}, bluffs: {}, seq: 0, flash: null, aborted: false
  };
}

// ----- Écrans -----
const nomDe = pseudoDe;
// Espaces insécables : « ! », « : » et les guillemets ne passent plus seuls à la ligne.
const insecable = (texte) => texte.replace(/ (?=[!?:;»])|(?<=«) /g, "\u00A0");
const ARTICLES = { J: "un valet", Q: "une dame", K: "un roi", A: "un as" };
const uneCarte = (c) => ARTICLES[rankOf(c)] || `un ${rankOf(c)}`;
const boutonCoup = (texte, move, genre = "btn-ghost btn-block") => h`<button class="btn ${genre}" ${coup(move)}>${texte}</button>`;
const boutonsJoueurs = (view, me, type) => h`
  <div class="jx-choix">${view.players.filter((p) => p.uid !== me).map((p) => boutonCoup(p.pseudo, { type, cible: p.uid, tour: view.tour }, "btn-primary"))}</div>`;
const dos = (texte = "") => h`<span class="jx-carte dos">${texte}</span>`;

// Les 4 cartes de chaque joueur, moi d'abord.
function mains(view, me) {
  const ordre = [...view.players].sort((a, b) => (b.uid === me) - (a.uid === me));
  return h`
    <ul class="jx-mains">${ordre.map((p) => h`
      <li class="${view.actif === p.uid ? "actif" : ""}">
        <span class="nom">${p.uid === me ? "Toi" : p.pseudo}<small>donné ${view.donnes[p.uid] || 0}, pris ${view.pris[p.uid] || 0}</small></span>
        ${[0, 1, 2, 3].map((i) => {
          const c = view.cartes[p.uid][i];
          return c ? carteHtml(c) : c === null ? dos() : h`<span class="jx-vide"></span>`;
        })}
      </li>`)}
    </ul>`;
}

function reglage(view, me, ui) {
  const radio = (nom, val, texte, coche) => h`
    <label class="jx-option"><input type="radio" name="${nom}" value="${val}" ${coche ? h`checked` : ""} /> ${texte}</label>`;
  return h`
    <div class="jx-corps">
      <h2>La Pyramide</h2>
      <p class="muted">Devine tes cartes, retiens-les, puis bluffe.</p>
      ${ui.hote ? h`
        <form id="jx-reglage" ${coup({ type: "regler" })}>
          <h3>Quelle pyramide ?</h3>
          ${radio("format", "classique", "Classique : 15 cartes, 5 rangées", true)}
          ${radio("format", "express", "Express : 6 cartes, 3 rangées", false)}
          <h3>On joue avec quoi ?</h3>
          ${radio("unite", "gorgees", "Des gorgées", true)}
          ${radio("unite", "points", "Des points, sans alcool", false)}
        </form>` : ""}
      ${blocRegles(REGLES)}
    </div>
    <div class="jx-pied">${ui.hote
      ? h`<button class="btn btn-primary btn-block" form="jx-reglage">Distribuer</button>`
      : h`<p class="muted">${nomDe(view, view.host)} choisit la pyramide.</p>`}</div>`;
}

const dernierCoup = (view) => (view.dernier ? h`
  <section class="jx-dernier ${view.dernier.juste ? "juste" : ""}" aria-live="polite">${carteHtml(view.dernier.carte, view.tour)}<p>${insecable(view.dernier.texte)}</p></section>` : "");

// Prédictions et devinettes : un joueur à la fois.
function passage(view, me, ui) {
  const moi = view.actif === me;
  const devine = view.phase === "devinettes";
  const mise = devine ? view.numero + 1 : view.manche;
  return h`
    <div class="jx-corps">
      <div><h2>${moi ? "À toi de jouer" : `${nomDe(view, view.actif)} joue`}</h2>
        <p class="muted">${devine ? `Devinettes, carte ${mise} sur 4` : `Manche ${view.manche} sur 4`}, mise : ${unite(view, mise)}${view.suivant ? `. Ensuite : ${view.suivant === me ? "toi" : nomDe(view, view.suivant)}` : ""}</p></div>
      ${dernierCoup(view)}
      ${mains(view, me)}
    </div>
    <div class="jx-pied">${moi ? (view.mise ? h`
        <p><strong>À qui donnes-tu ${unite(view, view.mise)} ?</strong></p>${boutonsJoueurs(view, me, "donner")}`
      : devine ? formulaireDevinette(view) : h`
        <p><strong>${MANCHES[view.manche - 1].question}</strong></p>
        <div class="jx-annonces jx-n${Object.keys(MANCHES[view.manche - 1].choix).length}">${Object.entries(MANCHES[view.manche - 1].choix).map(([a, texte]) => h`
          <button class="jx-annonce ${a === "H" || a === "D" ? "rouge" : a === "S" || a === "C" ? "noir" : a}" ${coup({ type: "predire", annonce: a, tour: view.tour })}>${texte}</button>`)}</div>`)
      : h`<p class="muted">${view.mise ? `${nomDe(view, view.actif)} choisit à qui donner ${unite(view, view.mise)}.` : devine ? `${nomDe(view, view.actif)} fouille dans ses souvenirs…` : `${nomDe(view, view.actif)} réfléchit…`}</p>
        ${ui.hote ? boutonCoup(`${nomDe(view, view.actif)} ne répond pas ? Jouer au hasard`, { type: "remplacer", tour: view.tour }, "btn-ghost btn-small") : ""}`}</div>`;
}

const formulaireDevinette = (view) => h`
  <form class="jx-devinette" data-cle="${view.tour}" ${coup({ type: "deviner", tour: view.tour })}>
    <p><strong>Quelle est ta carte n° ${view.numero + 1} ?</strong></p>
    <div class="valeurs">${ORDRE.map((r) => h`<label><input type="radio" name="valeur" value="${r}" required /><span>${RANK_LABEL[r] || r}</span></label>`)}</div>
    <div class="couleurs">${SUITS.map((s) => h`<label class="${s === "H" || s === "D" ? "rouge" : ""}"><input type="radio" name="couleur" value="${s}" required aria-label="${SUIT_NAME[s]}" /><span>${SUIT_SYMBOL[s]}\uFE0E</span></label>`)}</div>
    <button class="btn btn-primary btn-block">Valider</button>
  </form>`;

function memo(view, me, ui) {
  return h`
    <div class="jx-corps">
      <div><h2>Retiens tes cartes !</h2><p class="muted">Et celles des autres, si tu peux. Elles vont se cacher, et l'ordre compte pour la fin.</p></div>
      ${mains(view, me)}
      ${dernierCoup(view)}
    </div>
    <div class="jx-pied">${ui.hote
      ? boutonCoup("Tout cacher et lancer la pyramide", { type: "retourner", tour: view.tour }, "btn-primary btn-block")
      : h`<p class="muted">${nomDe(view, view.host)} lance la pyramide quand tout le monde est prêt.</p>`}</div>`;
}

function dessinPyramide(view) {
  let n = 0;
  const rangees = RANGEES[view.format].map((taille, r) => h`
    <div class="rangee"><span class="mise">${r + 1}</span>${Array.from({ length: taille }, () => {
      const i = n++;
      return h`<span class="place ${i === view.retournees - 1 ? "repere" : ""}">${view.pyramide[i] ? carteHtml(view.pyramide[i]) : dos()}</span>`;
    })}</div>`);
  return h`<div class="jx-pyramide" role="img" aria-label="Pyramide : ${view.retournees} cartes retournées sur ${view.taille}">${rangees.reverse()}</div>`;
}

function pyramide(view, me, ui) {
  const carte = view.pyramide[view.retournees - 1];
  const mise = rangeeDe(view.format, view.retournees - 1) + 1;
  return h`
    <div class="jx-corps">
      ${dessinPyramide(view)}
      <h2 class="center">${nomCarte(carte)} : ${unite(view, mise)}</h2>
      ${view.journal.length ? h`<ul class="jx-journal" aria-live="polite">${view.journal.map((t) => h`<li>${insecable(t)}</li>`)}</ul>` : ""}
      ${mains(view, me)}
    </div>
    <div class="jx-pied">${piedPyramide(view, me, ui, carte, mise)}</div>`;
}

function piedPyramide(view, me, ui, carte, mise) {
  const contesteeAMoi = view.annonces.find((a) => a.de === me && a.etat === "conteste");
  if (contesteeAMoi) return h`
    <p><strong>${nomDe(view, contesteeAMoi.contre)} conteste ! Montre ${uneCarte(carte)}.</strong></p>
    <div class="jx-preuves">${view.cartes[me].map((c, i) => (c ? carteHtml(c) : h`
      <button ${coup({ type: "montrer", id: contesteeAMoi.id, carte: i })} aria-label="Montrer ma carte ${i + 1}">${dos(i + 1)}</button>`))}</div>
    ${boutonCoup(`Ne rien montrer et prendre ${unite(view, 2 * mise)}`, { type: "renoncer", id: contesteeAMoi.id })}`;

  const contreMoi = view.annonces.find((a) => a.contre === me && a.etat === "attente");
  if (contreMoi) return h`
    <p><strong>${nomDe(view, contreMoi.de)} annonce ${uneCarte(carte)} et te désigne.</strong></p>
    <div class="jx-annonces">
      ${boutonCoup(`Accepter : ${unite(view, mise)}`, { type: "accepter", id: contreMoi.id }, "btn-ghost")}
      ${boutonCoup(`Contester : ${unite(view, 2 * mise)} en jeu`, { type: "contester", id: contreMoi.id }, "btn-primary")}
    </div>`;

  const mienne = view.annonces.some((a) => a.de === me);
  const derniere = view.retournees === view.taille;
  return h`
    ${view.annonces.length ? h`<ul class="jx-attentes">${view.annonces.map((a) => {
      const [attendu, texte] = a.etat === "attente"
        ? [a.contre, `${nomDe(view, a.de)} désigne ${nomDe(view, a.contre)}, qui hésite…`]
        : [a.de, `${nomDe(view, a.contre)} conteste ! ${nomDe(view, a.de)} doit montrer sa carte…`];
      return h`<li>${texte}${ui.hote && attendu !== me ? boutonCoup("Pas de réponse ?", { type: "remplacer", id: a.id, etat: a.etat, tour: view.tour }, "btn-ghost btn-small") : ""}</li>`;
    })}</ul>` : ""}
    ${mienne ? "" : h`<p>Annoncer ${uneCarte(carte)}, vrai ou bluff, contre :</p>${boutonsJoueurs(view, me, "annoncer")}`}
    ${ui.hote ? h`<button class="btn btn-ghost btn-block" ${coup({ type: "retourner", tour: view.tour })} ${view.annonces.length ? h`disabled` : ""}>${derniere ? "Passer aux devinettes" : "Retourner la carte suivante"}</button>` : ""}`;
}

function fin(view, me, ui) {
  const donne = (p) => view.donnes[p.uid] || 0;
  const rang = [...view.players].sort((a, b) => donne(b) - donne(a));
  const max = rang.length ? donne(rang[0]) : 0;
  const gagnants = rang.filter((p) => max && donne(p) === max).map((p) => p.pseudo);
  return h`
    <div class="jx-corps">
      <section class="jx-question"><h2>${view.aborted ? "Partie arrêtée"
        : gagnants.length ? `${gagnants.join(" et ")} ${gagnants.length > 1 ? "gagnent" : "gagne"} ! 🏆` : "Partie terminée"}</h2>
        ${view.aborted || !max ? "" : h`<p>${unite(view, max)} au total pour les autres. Personne n'a fait mieux.</p>`}</section>
      <table class="jx-bilan"><thead><tr><th>Joueur</th><th>Donné</th><th>Pris</th><th>Bluffs réussis</th></tr></thead>
        <tbody>${rang.map((p) => h`<tr><td>${p.pseudo}</td><td>${donne(p)}</td><td>${view.pris[p.uid] || 0}</td><td>${view.bluffs[p.uid] || 0}</td></tr>`)}</tbody></table>
      ${dernierCoup(view)}
      ${mains(view, me)}
    </div>
    <div class="jx-pied">${piedFin(ui.hote)}</div>`;
}
