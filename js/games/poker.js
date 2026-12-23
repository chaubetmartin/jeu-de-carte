// ============================================================
//  POKER : TEXAS HOLD'EM NO LIMIT (2 à 8 joueurs, 52 cartes)
//  Règles suivies : https://www.ruedesjoueurs.com/poker/apprendre/regle/texas-holdem.html
//  - Chacun commence avec 1 000 jetons (fictifs). La banque n'est pas visible :
//    on peut échanger ses jetons contre d'autres de même valeur, jamais en recevoir plus.
//  - Le bouton (donneur) tourne. Petite blinde à sa gauche, grosse blinde ensuite.
//    À deux joueurs, le donneur paie la petite blinde et parle en premier avant le flop.
//  - 2 cartes cachées par joueur, puis 4 tours d'enchères : avant le flop, flop (3 cartes),
//    turn (1 carte), river (1 carte). Actions : se coucher, parler, suivre, relancer, tapis.
//  - Une relance doit être au moins égale à la relance précédente (au minimum la grosse blinde).
//  - Abattage : la meilleure combinaison de 5 cartes parmi 7 gagne. Pots secondaires si
//    un joueur est à tapis. En cas d'égalité, le pot est partagé.
//  - Les blindes montent toutes les 6 mains. Un joueur sans jeton est éliminé.
//    Le dernier joueur avec des jetons gagne.
//  Précisions de l'appli :
//  - un tapis plus petit qu'une relance complète oblige quand même les autres à reparler ;
//  - le jeton impair d'un pot partagé va au premier gagnant à gauche du donneur.
// ============================================================

import { DECK_52, shuffle, rankOf, suitOf } from "../cards.js";
import { h, coup, blocRegles, piedFin, carteHtml } from "../rendu.js";

export const DEPART = 1000;
export const VALEURS = [500, 100, 25, 5, 1];
const NIVEAUX = [[5, 10], [10, 20], [15, 30], [25, 50], [50, 100], [100, 200], [200, 400], [300, 600], [500, 1000], [1000, 2000]];
const MAINS_PAR_NIVEAU = 6;
const PAUSE_RUE = 1600; // tout le monde à tapis : on retourne les cartes une à une
const PAUSE_FIN = 5000; // résultat de la main, avant la suivante
const RUES = ["Avant le flop", "Flop", "Turn", "River"];
const REGLES = [
  "Chacun reçoit 2 cartes cachées. 5 cartes communes arrivent au milieu : 3 au flop, 1 au turn, 1 à la river.",
  "Avant chaque nouvelle carte, on mise. Se coucher, parler (si personne n'a misé), suivre, relancer ou faire tapis.",
  "Une relance doit être au moins égale à la précédente (au minimum la grosse blinde).",
  "À la fin, la meilleure combinaison de 5 cartes parmi tes 2 cartes et les 5 du milieu gagne le pot.",
  "Du plus fort au plus faible : quinte flush, carré, full, couleur, quinte, brelan, double paire, paire, carte haute.",
  "Les blindes montent toutes les 6 mains. Sans jeton, tu es éliminé. Le dernier avec des jetons gagne.",
  "Tu peux échanger tes jetons contre d'autres de même valeur, mais personne ne peut en racheter."
];

// ----------------------------------------------------------------
//  Jetons : on garde le détail par valeur (500, 100, 25, 5, 1)
// ----------------------------------------------------------------
export const totalJetons = (j) => VALEURS.reduce((s, v) => s + v * (j[v] || 0), 0);

// Décompose un montant avec le moins de jetons possible.
export function decomposer(montant) {
  const j = {};
  for (const v of VALEURS) { j[v] = Math.floor(montant / v); montant -= j[v] * v; }
  return j;
}

// Paie un montant avec ses jetons. Si on n'a pas la monnaie exacte, la banque
// (invisible) rend la monnaie sur le plus petit jeton suffisant.
export function payer(j, montant) {
  let reste = montant;
  for (const v of VALEURS) {
    const n = Math.min(j[v] || 0, Math.floor(reste / v));
    j[v] = (j[v] || 0) - n;
    reste -= n * v;
  }
  if (reste > 0) {
    const v = [...VALEURS].reverse().find((x) => x > reste && (j[x] || 0) > 0);
    j[v] -= 1;
    const monnaie = decomposer(v - reste);
    for (const x of VALEURS) j[x] = (j[x] || 0) + monnaie[x];
  }
}

export function recevoir(j, montant) {
  const plus = decomposer(montant);
  for (const v of VALEURS) j[v] = (j[v] || 0) + plus[v];
}

// Échange à valeur égale : casser un jeton en plus petits, ou en regrouper.
function echanger(j, valeur, sens) {
  const i = VALEURS.indexOf(valeur);
  if (i < 0) return "Jeton inconnu";
  if (sens === "casser") {
    if (i === VALEURS.length - 1) return "Impossible de casser un jeton de 1";
    if (!(j[valeur] > 0)) return `Tu n'as pas de jeton de ${valeur}`;
    const petit = VALEURS[i + 1];
    j[valeur] -= 1;
    j[petit] = (j[petit] || 0) + valeur / petit;
    return null;
  }
  if (sens === "grouper") {
    if (i === 0) return "Pas de jeton plus gros que 500";
    const gros = VALEURS[i - 1], n = gros / valeur;
    if ((j[valeur] || 0) < n) return `Il faut ${n} jetons de ${valeur}`;
    j[valeur] -= n;
    j[gros] = (j[gros] || 0) + 1;
    return null;
  }
  return "Échange inconnu";
}

// ----------------------------------------------------------------
//  Évaluation d'une main (meilleures 5 cartes parmi 7)
// ----------------------------------------------------------------
const ORDRE = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const val = (c) => ORDRE.indexOf(rankOf(c)) + 2; // 2 … 14
const NOM_VAL = { 11: "valet", 12: "dame", 13: "roi", 14: "as" };
const nomV = (v) => NOM_VAL[v] || String(v);
const nomVs = (v) => (v === 14 ? "as" : NOM_VAL[v] ? NOM_VAL[v] + "s" : String(v));

function quinte(valeursUniques) { // valeurs triées décroissantes, sans doublon
  const v = valeursUniques.includes(14) ? [...valeursUniques, 1] : valeursUniques;
  for (let i = 0; i + 4 < v.length; i++) if (v[i] - v[i + 4] === 4) return v[i];
  return 0;
}

// Renvoie { score: [catégorie, départages…], nom }. Un score plus grand gagne.
export function evaluer(cartes) {
  const vals = cartes.map(val).sort((a, b) => b - a);
  const parCouleur = {};
  for (const c of cartes) (parCouleur[suitOf(c)] ||= []).push(val(c));
  const couleur = Object.values(parCouleur).find((l) => l.length >= 5);
  if (couleur) {
    const haut = quinte([...new Set(couleur.sort((a, b) => b - a))]);
    if (haut) return { score: [8, haut], nom: haut === 14 ? "Quinte flush royale" : `Quinte flush hauteur ${nomV(haut)}` };
  }
  const compte = {};
  for (const v of vals) compte[v] = (compte[v] || 0) + 1;
  const groupes = Object.entries(compte).map(([v, n]) => [n, +v]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const autres = (exclus, n) => vals.filter((v) => !exclus.includes(v)).slice(0, n);

  if (groupes[0][0] === 4) {
    const q = groupes[0][1];
    return { score: [7, q, ...autres([q], 1)], nom: `Carré de ${nomVs(q)}` };
  }
  if (groupes[0][0] === 3 && groupes[1] && groupes[1][0] >= 2) {
    const [t, p] = [groupes[0][1], groupes[1][1]];
    return { score: [6, t, p], nom: `Full aux ${nomVs(t)} par les ${nomVs(p)}` };
  }
  if (couleur) {
    const c = couleur.sort((a, b) => b - a).slice(0, 5);
    return { score: [5, ...c], nom: `Couleur hauteur ${nomV(c[0])}` };
  }
  const haut = quinte([...new Set(vals)]);
  if (haut) return { score: [4, haut], nom: `Quinte hauteur ${nomV(haut)}` };
  if (groupes[0][0] === 3) {
    const t = groupes[0][1];
    return { score: [3, t, ...autres([t], 2)], nom: `Brelan de ${nomVs(t)}` };
  }
  if (groupes[0][0] === 2 && groupes[1] && groupes[1][0] === 2) {
    const [a, b] = [groupes[0][1], groupes[1][1]];
    return { score: [2, a, b, ...autres([a, b], 1)], nom: `Double paire ${nomVs(a)} et ${nomVs(b)}` };
  }
  if (groupes[0][0] === 2) {
    const p = groupes[0][1];
    return { score: [1, p, ...autres([p], 3)], nom: `Paire de ${nomVs(p)}` };
  }
  return { score: [0, ...vals.slice(0, 5)], nom: `Carte haute ${nomV(vals[0])}` };
}

export function comparer(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d;
  }
  return 0;
}

// Découpe les mises en pot principal + pots secondaires.
// totaux : { uid: jetons mis pendant la main }, enLice : joueurs non couchés.
export function decouperPots(totaux, enLice) {
  const reste = { ...totaux };
  const pots = [];
  for (;;) {
    const vivants = enLice.filter((u) => reste[u] > 0);
    const autres = Object.keys(reste).filter((u) => reste[u] > 0);
    if (!autres.length) break;
    if (!vivants.length) { // jetons de joueurs couchés au-delà du dernier tapis
      const montant = autres.reduce((s, u) => s + reste[u], 0);
      if (pots.length) pots[pots.length - 1].montant += montant;
      autres.forEach((u) => (reste[u] = 0));
      break;
    }
    const niveau = Math.min(...vivants.map((u) => reste[u]));
    let montant = 0;
    for (const u of autres) {
      const part = Math.min(reste[u], niveau);
      montant += part;
      reste[u] -= part;
    }
    pots.push({ montant, eligibles: vivants });
  }
  return pots;
}

// ----------------------------------------------------------------
//  Moteur
// ----------------------------------------------------------------
const nomDe = (st, uid) => (st.players.find((p) => p.uid === uid) || {}).pseudo || "Quelqu'un";
const flash = (st, text) => { st.seq = (st.seq || 0) + 1; st.flash = { id: st.seq, text }; };
const uids = (st) => st.players.map((p) => p.uid);
const enJeu = (st) => uids(st).filter((u) => st.stacks[u] > 0 && !st.left[u]); // encore dans la partie
const peutAgir = (st, u) => st.cartes[u] && !st.couche[u] && !st.tapis[u] && !st.left[u];
const enLice = (st) => uids(st).filter((u) => st.cartes[u] && !st.couche[u]);
const blindes = (st) => NIVEAUX[Math.min(st.niveau, NIVEAUX.length - 1)];

// Prochain siège (dans l'ordre des joueurs) qui remplit la condition.
function suivant(st, depuis, cond) {
  const liste = uids(st);
  const i = liste.indexOf(depuis);
  for (let k = 1; k <= liste.length; k++) {
    const u = liste[(i + k) % liste.length];
    if (cond(u)) return u;
  }
  return null;
}

function miser(st, u, montant) {
  const m = Math.min(montant, st.stacks[u]);
  payer(st.jetons[u], m);
  st.stacks[u] -= m;
  st.mise[u] = (st.mise[u] || 0) + m;
  st.total[u] = (st.total[u] || 0) + m;
  if (st.stacks[u] === 0) st.tapis[u] = true;
  return m;
}

function nouvelleMain(st) {
  const joueurs = enJeu(st);
  if (joueurs.length < 2) return finir(st);
  st.main += 1;
  st.niveau = Math.floor((st.main - 1) / MAINS_PAR_NIVEAU);
  st.donneur = suivant(st, st.donneur, (u) => joueurs.includes(u)); // le bouton tourne
  st.paquet = shuffle(DECK_52());
  st.cartes = {};
  for (const u of joueurs) st.cartes[u] = [st.paquet.pop(), st.paquet.pop()];
  Object.assign(st, { board: [], couche: {}, tapis: {}, mise: {}, total: {}, aParle: {}, rue: 0, resultat: null, derniere: {} });

  const [pb, gb] = blindes(st);
  const dans = (u) => joueurs.includes(u);
  const sb = joueurs.length === 2 ? st.donneur : suivant(st, st.donneur, dans);
  const bb = suivant(st, sb, dans);
  miser(st, sb, pb);
  miser(st, bb, gb);
  st.derniere[sb] = `Petite blinde ${pb}`;
  st.derniere[bb] = `Grosse blinde ${gb}`;
  st.sb = sb;
  st.bb = bb;
  st.miseMax = gb;
  st.relanceMin = gb;
  st.phase = "mise";
  st.actif = null;
  const premier = suivant(st, bb, (u) => peutAgir(st, u));
  st.actif = premier;
  if (st.main > 1 && (st.main - 1) % MAINS_PAR_NIVEAU === 0) flash(st, `Les blindes montent : ${pb} / ${gb}`);
  else flash(st, `Main n°${st.main} · blindes ${pb} / ${gb}`);
  avancer(st, true);
}

// Après chaque action : au suivant, ou fin du tour d'enchères.
// garder : le joueur actif n'a pas encore joué (début de main, départ d'un autre joueur).
function avancer(st, garder = false) {
  const lice = enLice(st);
  if (lice.length === 1) return gagnerSansAbattage(st, lice[0]);
  const agissants = lice.filter((u) => peutAgir(st, u));
  const doitParler = (u) => !st.aParle[u] || (st.mise[u] || 0) < st.miseMax;
  const fini = agissants.every((u) => !doitParler(u))
    || (agissants.length <= 1 && agissants.every((u) => (st.mise[u] || 0) >= st.miseMax));
  if (!fini) {
    if (!garder || !st.actif || !peutAgir(st, st.actif) || !doitParler(st.actif)) {
      st.actif = suivant(st, st.actif || st.donneur, (u) => peutAgir(st, u) && doitParler(u));
    }
    st.tour += 1;
    return;
  }
  rueSuivante(st);
}

function rueSuivante(st) {
  st.mise = {};
  st.aParle = {};
  st.miseMax = 0;
  st.relanceMin = blindes(st)[1];
  st.actif = null;
  st.rue += 1;
  st.tour += 1;
  if (st.rue === 4) return abattage(st);
  st.board.push(...st.paquet.splice(-(st.rue === 1 ? 3 : 1)));
  st.derniere = Object.fromEntries(Object.entries(st.derniere).filter(([u]) => st.couche[u] || st.tapis[u]));
  const agissants = enLice(st).filter((u) => peutAgir(st, u));
  if (agissants.length <= 1) {
    // Plus personne ne peut miser : on retourne la suite tranquillement.
    st.phase = "pause";
    st.apres = "rue";
    st.wait = PAUSE_RUE;
    return;
  }
  st.phase = "mise";
  st.actif = suivant(st, st.donneur, (u) => peutAgir(st, u));
}

function gagnerSansAbattage(st, gagnant) {
  const pot = Object.values(st.total).reduce((s, n) => s + n, 0);
  st.stacks[gagnant] += pot;
  recevoir(st.jetons[gagnant], pot);
  st.resultat = { lignes: [`${nomDe(st, gagnant)} remporte ${pot}`], gagnants: [gagnant], abattage: false };
  flash(st, `${nomDe(st, gagnant)} remporte ${pot} (les autres se sont couchés)`);
  finDeMain(st);
}

function abattage(st) {
  const lice = enLice(st);
  const mains = {};
  for (const u of lice) mains[u] = evaluer([...st.cartes[u], ...st.board]);
  const pots = decouperPots(st.total, lice);
  const ordre = []; // à partir de la gauche du donneur (pour le jeton impair)
  for (let u = suivant(st, st.donneur, () => true), k = 0; k < st.players.length; k++, u = suivant(st, u, () => true)) ordre.push(u);
  const lignes = [];
  const gagnants = new Set();
  pots.forEach((pot, i) => {
    const meilleur = pot.eligibles.reduce((m, u) => (comparer(mains[u].score, mains[m].score) > 0 ? u : m));
    const ex = pot.eligibles.filter((u) => comparer(mains[u].score, mains[meilleur].score) === 0)
      .sort((a, b) => ordre.indexOf(a) - ordre.indexOf(b));
    const part = Math.floor(pot.montant / ex.length);
    let impair = pot.montant - part * ex.length;
    for (const u of ex) {
      const gain = part + (impair-- > 0 ? 1 : 0);
      st.stacks[u] += gain;
      recevoir(st.jetons[u], gain);
      gagnants.add(u);
    }
    const quoi = pots.length > 1 ? (i === 0 ? "le pot principal" : `le pot secondaire n°${i}`) : "le pot";
    lignes.push(ex.length > 1
      ? `${ex.map((u) => nomDe(st, u)).join(" et ")} se partagent ${quoi} (${pot.montant}) avec ${mains[meilleur].nom.toLowerCase()}`
      : `${nomDe(st, meilleur)} remporte ${quoi} (${pot.montant}) avec ${mains[meilleur].nom.toLowerCase()}`);
  });
  st.resultat = {
    lignes, gagnants: [...gagnants], abattage: true,
    mains: Object.fromEntries(lice.map((u) => [u, mains[u].nom]))
  };
  flash(st, lignes[0]);
  finDeMain(st);
}

function finDeMain(st) {
  st.phase = "pause";
  st.apres = "main";
  st.actif = null;
  st.tour += 1;
  st.wait = PAUSE_FIN;
}

function finir(st) {
  st.phase = "over";
  st.actif = null;
  st.tour += 1;
  const restants = enJeu(st).sort((a, b) => st.stacks[b] - st.stacks[a]);
  // Classement : les restants (par jetons), puis les éliminés du dernier au premier.
  st.classement = [...restants, ...[...st.elimines].reverse().filter((u) => !restants.includes(u))];
  const gagnant = restants[0];
  st.gagnant = gagnant || null;
  if (gagnant) flash(st, `${nomDe(st, gagnant)} gagne la partie !`);
}

function creer(players, tour = 0) {
  const st = {
    kind: "poker", players, host: players[0].uid, tour, seq: 0, flash: null,
    stacks: {}, jetons: {}, left: {}, elimines: [], main: 0, niveau: 0, donneur: null,
    phase: "mise", rue: 0, board: [], cartes: {}, couche: {}, tapis: {}, mise: {}, total: {},
    aParle: {}, derniere: {}, miseMax: 0, relanceMin: 0, actif: null, resultat: null,
    classement: null, gagnant: null, aborted: false
  };
  for (const p of players) {
    st.stacks[p.uid] = DEPART;
    st.jetons[p.uid] = { 500: 1, 100: 3, 25: 7, 5: 4, 1: 5 }; // = 1 000
  }
  // Premier donneur au hasard (nouvelleMain avance le bouton d'un cran).
  const i = Math.floor(Math.random() * players.length);
  st.donneur = players[(i + players.length - 1) % players.length].uid;
  nouvelleMain(st);
  return st;
}

const ACTIONS = {
  coucher(st, u) {
    st.couche[u] = true;
    st.derniere[u] = "Couché";
  },
  parler(st, u) {
    if ((st.mise[u] || 0) < st.miseMax) return "Il y a une mise : suis, relance ou couche-toi";
    st.derniere[u] = "Parole";
  },
  suivre(st, u) {
    const reste = st.miseMax - (st.mise[u] || 0);
    if (reste <= 0) return "Rien à suivre : tu peux parler";
    const m = miser(st, u, reste);
    st.derniere[u] = st.tapis[u] ? `Tapis (${st.mise[u]})` : `Suit ${m}`;
  },
  relancer(st, u, m) {
    const a = Math.floor(Number(m.montant));
    const max = (st.mise[u] || 0) + st.stacks[u];
    if (!Number.isFinite(a)) return "Montant invalide";
    if (a > max) return `Tu n'as que ${st.stacks[u]} jetons`;
    if (a === max) return ACTIONS.tapis(st, u);
    if (a < st.miseMax + st.relanceMin) return `Relance minimum : ${st.miseMax + st.relanceMin}`;
    st.relanceMin = a - st.miseMax;
    st.miseMax = a;
    miser(st, u, a - (st.mise[u] || 0));
    st.aParle = {};
    st.derniere[u] = st.miseMax === st.relanceMin ? `Mise ${a}` : `Relance à ${a}`;
  },
  tapis(st, u) {
    if (!st.stacks[u]) return "Tu es déjà à tapis";
    miser(st, u, st.stacks[u]);
    const a = st.mise[u];
    if (a > st.miseMax) {
      if (a - st.miseMax >= st.relanceMin) st.relanceMin = a - st.miseMax;
      st.miseMax = a;
      st.aParle = {};
    }
    st.derniere[u] = `Tapis (${a})`;
  }
};

export default {
  id: "poker",
  minPlayers: 2,
  maxPlayers: 8,
  enDirect: true, // les échanges de jetons restent possibles pendant les pauses

  create: (players) => creer(players),
  again: (st, players) => creer(players, st.tour + 1),

  move(st, uid, m) {
    if (!st.players.some((p) => p.uid === uid)) return { error: "Tu ne joues pas dans cette partie" };
    if (m.type === "echanger") {
      const err = echanger(st.jetons[uid], Number(m.valeur), m.sens);
      return err ? { error: err } : { ok: true };
    }
    if (!Object.hasOwn(ACTIONS, m.type)) return { error: "Action inconnue" };
    if (m.tour !== st.tour) return { ok: true }; // double appui ou coup en retard
    if (st.phase !== "mise") return { error: "Attends la prochaine main" };
    if (st.actif !== uid) return { error: "Ce n'est pas ton tour" };
    const err = ACTIONS[m.type](st, uid, m);
    if (err) return { error: err };
    st.aParle[uid] = true;
    avancer(st);
    return { ok: true };
  },

  advance(st) {
    if (st.phase !== "pause") return;
    if (st.apres === "rue") return rueSuivante(st);
    // Fin de main : les joueurs sans jeton sont éliminés.
    const partis = uids(st).filter((u) => st.stacks[u] === 0 && !st.elimines.includes(u));
    st.elimines.push(...partis);
    nouvelleMain(st);
    if (partis.length && st.phase !== "over") {
      flash(st, `${partis.map((u) => nomDe(st, u)).join(", ")} ${partis.length > 1 ? "sont éliminés" : "est éliminé"} · ${st.flash.text}`);
    }
  },

  playerLeft(st, uid) {
    if (st.left[uid] || st.phase === "over") return;
    st.left[uid] = true;
    if (!st.elimines.includes(uid)) st.elimines.push(uid);
    flash(st, `${nomDe(st, uid)} a quitté la table`);
    if (enJeu(st).length < 2) {
      // Ses mises restent dans le pot : le dernier joueur les récupère.
      const pot = Object.values(st.total).reduce((s, n) => s + n, 0);
      const reste = enJeu(st)[0];
      if (reste && st.phase !== "pause") { st.stacks[reste] += pot; recevoir(st.jetons[reste], pot); st.total = {}; }
      return finir(st);
    }
    if (st.cartes[uid] && !st.couche[uid]) {
      st.couche[uid] = true;
      st.derniere[uid] = "Parti";
      if (st.phase === "mise") avancer(st, st.actif !== uid);
    }
  },

  view(st) {
    const pot = Object.values(st.total).reduce((s, n) => s + n, 0);
    return {
      kind: "poker", players: st.players, host: st.host, tour: st.tour, phase: st.phase, flash: st.flash,
      stacks: st.stacks, jetons: st.jetons, mise: st.mise, couche: st.couche, tapis: st.tapis,
      enMain: Object.fromEntries(Object.keys(st.cartes).map((u) => [u, true])),
      derniere: st.derniere, board: st.board, rue: st.rue, pot, miseMax: st.miseMax, relanceMin: st.relanceMin,
      actif: st.actif, donneur: st.donneur, sb: st.sb, bb: st.bb, blindes: blindes(st), main: st.main,
      resultat: st.resultat, elimines: st.elimines, classement: st.classement, gagnant: st.gagnant,
      left: st.left, aborted: st.aborted
    };
  },

  // Chacun ne reçoit que ses 2 cartes.
  hands(st) {
    const out = {};
    for (const p of st.players) out[p.uid] = st.cartes[p.uid] || [];
    return out;
  },

  monTour: (view, me) => view.phase === "mise" && view.actif === me,

  // Pour les points et médailles : place de chacun à la fin.
  classement: (view) => (view.phase === "over" && !view.aborted ? view.classement : null),

  html(view, me, hand, ui) {
    if (view.phase === "over") return fin(view, me, ui);
    return table(view, me, hand || [], ui);
  }
};

// ----------------------------------------------------------------
//  Écran
// ----------------------------------------------------------------
const nomV2 = (view, uid) => (view.players.find((p) => p.uid === uid) || {}).pseudo || "?";
const jeton = (v, n) => h`<span class="pk-jeton v${v}" aria-label="${n} jeton${n > 1 ? "s" : ""} de ${v}"><b>${v}</b>${n > 1 ? h`<i>×${n}</i>` : ""}</span>`;
const piles = (j) => VALEURS.filter((v) => j[v] > 0).map((v) => jeton(v, j[v]));
const fmt = (n) => n.toLocaleString("fr-FR");

function siege(view, u) {
  const etats = [];
  if (u === view.donneur) etats.push(h`<em class="pk-d">D</em>`);
  const actif = view.actif === u;
  const parti = view.left[u], elimine = view.elimines.includes(u) && !view.enMain[u];
  const classe = actif ? "actif" : view.couche[u] || parti || elimine ? "eteint" : "";
  const etat = parti ? "parti" : elimine ? "éliminé" : view.derniere[u] || (actif ? "réfléchit…" : "");
  return h`
    <li class="pk-siege ${classe}">
      <span class="nom">${etats}${nomV2(view, u)}</span>
      <span class="pile">${fmt(view.stacks[u] || 0)}</span>
      ${view.mise[u] ? h`<span class="mise">${fmt(view.mise[u])}</span>` : ""}
      <small>${etat}</small>
    </li>`;
}

function table(view, me, hand, ui) {
  const autres = view.players.map((p) => p.uid).filter((u) => u !== me);
  const monTour = view.phase === "mise" && view.actif === me;
  const maMise = view.mise[me] || 0;
  const aSuivre = Math.max(0, view.miseMax - maMise);
  const pile = view.stacks[me] || 0;
  const max = maMise + pile;
  const min = Math.min(max, view.miseMax + view.relanceMin);
  const cinq = Array.from({ length: 5 }, (_, i) => view.board[i]);
  const resultat = view.phase === "pause" && view.resultat;
  const maMain = view.resultat && view.resultat.mains && view.resultat.mains[me];
  const elimine = view.elimines.includes(me) && !pile && !view.enMain[me];
  const [pb, gb] = view.blindes;

  return h`
    <div class="jx-corps pk">
      <ul class="pk-sieges">${autres.map((u) => siege(view, u))}</ul>

      <section class="pk-milieu">
        <div class="pk-board">${cinq.map((c, i) => (c ? carteHtml(c, "b" + i) : h`<span class="jx-vide"></span>`))}</div>
        <p class="pk-pot">Pot <strong>${fmt(view.pot)}</strong></p>
        <p class="muted">${RUES[Math.min(view.rue, 3)]} · main n°${view.main} · blindes ${pb}/${gb}</p>
        ${resultat ? h`<div class="pk-resultat">${view.resultat.lignes.map((l) => h`<p>${l}</p>`)}</div>` : ""}
      </section>

      <section class="pk-moi ${monTour ? "actif" : ""}">
        <div class="pk-mes-cartes">${hand.length && !view.couche[me]
          ? hand.map((c, i) => carteHtml(c, "m" + i))
          : hand.length ? hand.map(() => h`<span class="jx-carte dos"></span>`) : ""}</div>
        <div class="pk-infos">
          <p><span class="muted">${me === view.donneur ? "Donneur · " : ""}Mes jetons</span> <strong>${fmt(pile)}</strong>
            ${maMise ? h`<span class="mise">mise ${fmt(maMise)}</span>` : ""}</p>
          <div class="pk-jetons">${piles(view.jetons[me] || {})}</div>
          ${maMain && resultat ? h`<p class="muted">Ta main : ${maMain}</p>` : ""}
          ${view.couche[me] ? h`<p class="muted">Tu t'es couché pour cette main.</p>` : ""}
          ${elimine ? h`<p class="muted">Tu es éliminé. Tu peux regarder la fin de la partie.</p>` : ""}
        </div>
      </section>

      ${ui.choix === "echange" ? echanges(view, me) : ""}
      ${blocRegles(REGLES)}
    </div>
    <div class="jx-pied">
      ${monTour ? actions(view, aSuivre, pile, min, max) : h`<p class="muted">${
        view.phase === "pause" ? "Main suivante dans un instant…"
          : view.actif ? `${nomV2(view, view.actif)} réfléchit…` : ""}</p>`}
      ${pile ? h`<button class="btn btn-ghost btn-small" data-choix="echange">${ui.choix === "echange" ? "Fermer l'échange" : "Échanger des jetons"}</button>` : ""}
    </div>`;
}

function actions(view, aSuivre, pile, min, max) {
  const t = view.tour;
  const btn = (texte, type, genre = "btn-ghost") => h`<button class="btn ${genre}" ${coup({ type, tour: t })}>${texte}</button>`;
  const peutRelancer = pile > aSuivre && min < max;
  const pas = view.blindes[1];
  return h`
    <div class="pk-actions">
      ${btn("Se coucher", "coucher")}
      ${aSuivre === 0 ? btn("Parler", "parler") : aSuivre >= pile ? "" : btn(`Suivre ${fmt(aSuivre)}`, "suivre", "btn-primary")}
      ${btn(`Tapis ${fmt(pile)}`, "tapis", "btn-danger")}
    </div>
    ${peutRelancer ? h`
      <form class="pk-relance" ${coup({ type: "relancer", tour: t })}>
        <input type="range" name="montant" min="${min}" max="${max}" step="${pas}" value="${min}"
          oninput="this.form.querySelector('output').value = this.value" aria-label="Montant de la relance" />
        <button class="btn btn-primary" type="submit">${view.miseMax ? "Relancer à" : "Miser"} <output>${min}</output></button>
      </form>` : ""}`;
}

function echanges(view, me) {
  const j = view.jetons[me] || {};
  const lignes = [];
  VALEURS.forEach((v, i) => {
    if (i < VALEURS.length - 1 && j[v] > 0) {
      const p = VALEURS[i + 1];
      lignes.push(h`<button class="btn btn-ghost btn-small" data-garder ${coup({ type: "echanger", valeur: v, sens: "casser" })}>1 × ${v} → ${v / p} × ${p}</button>`);
    }
    if (i > 0 && j[v] >= VALEURS[i - 1] / v) {
      const g = VALEURS[i - 1];
      lignes.push(h`<button class="btn btn-ghost btn-small" data-garder ${coup({ type: "echanger", valeur: v, sens: "grouper" })}>${g / v} × ${v} → 1 × ${g}</button>`);
    }
  });
  return h`
    <section class="pk-echange">
      <h3>Échanger à la banque</h3>
      <p class="muted">Même valeur au total : la banque ne donne jamais de jetons en plus.</p>
      <div class="pk-echange-liste">${lignes}</div>
    </section>`;
}

function fin(view, me, ui) {
  if (view.aborted || !view.classement) {
    return h`<div class="jx-corps"><section class="jx-question"><h2>Partie arrêtée</h2></section></div>
      <div class="jx-pied">${piedFin(ui.hote)}</div>`;
  }
  return h`
    <div class="jx-corps">
      <section class="jx-question"><h2>${view.gagnant === me ? "Tu as gagné ! 🏆" : `${nomV2(view, view.gagnant)} gagne ! 🏆`}</h2>
        <p>Il a ramassé tous les jetons.</p></section>
      <ol class="jx-tableau">${view.classement.map((u, i) => h`
        <li><span>${i + 1}. ${nomV2(view, u)}${u === me ? " (toi)" : ""}</span><strong>${fmt(view.stacks[u] || 0)}</strong></li>`)}</ol>
    </div>
    <div class="jx-pied">${piedFin(ui.hote)}</div>`;
}
