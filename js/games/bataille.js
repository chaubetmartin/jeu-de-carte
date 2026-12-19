// ============================================================
//  BATAILLE (2 à 6 joueurs, 52 cartes)
//  - Toutes les cartes sont distribuées, chacun a un tas face cachée.
//  - À chaque tour, chacun glisse la carte du dessus de son tas vers l'avant.
//  - La plus forte carte remporte toutes les cartes du tour (As > Roi > … > 2).
//  - Égalité au plus fort : « Bataille ! » → les joueurs à égalité rejouent
//    une carte cachée + une carte visible (automatiquement, en un seul geste).
//  - Les cartes gagnées vont sous le tas du gagnant (automatique).
//  - Un joueur sans carte est éliminé. Le dernier joueur avec des cartes gagne.
//  - Pour éviter une partie sans fin : après MAX_ROUNDS tours, celui qui a le
//    plus de cartes gagne.
// ============================================================

import { DECK_52, shuffle, rankOf } from "../cards.js";

const ORDER = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const value = (card) => ORDER.indexOf(rankOf(card));
const MAX_ROUNDS = 300;
const PAUSE_MS = 2200;

const nameOf = (st, uid) => (st.players.find((p) => p.uid === uid) || {}).pseudo || "?";
const flash = (st, text) => { st.seq = (st.seq || 0) + 1; st.flash = { id: st.seq, text }; };

export default {
  id: "bataille",
  minPlayers: 2,
  maxPlayers: 6,

  create(players) {
    const deck = shuffle(DECK_52());
    const piles = {};
    players.forEach((p) => (piles[p.uid] = []));
    deck.forEach((card, i) => piles[players[i % players.length].uid].push(card));
    const st = {
      kind: "bataille", players, piles, table: {}, pot: [],
      contenders: players.map((p) => p.uid), played: {},
      battle: false, phase: "play", round: 1, seq: 0, flash: null,
      wait: null, pendingWinner: null, winner: null, left: {}
    };
    flash(st, "C'est parti ! Glisse ta carte vers l'avant");
    return st;
  },

  move(st, uid, m) {
    if (m.type !== "play") return { error: "Action inconnue" };
    if (st.phase !== "play") return { error: "Attends la fin du tour" };
    if (!st.contenders.includes(uid)) return { error: "Ce n'est pas à toi de jouer" };
    if (st.played[uid]) return { error: "Tu as déjà joué" };

    const pile = st.piles[uid];
    const placed = st.table[uid] || (st.table[uid] = []);
    if (st.battle && pile.length >= 2) {
      const hidden = pile.shift();
      placed.push({ c: hidden, up: false });
      st.pot.push(hidden);
    }
    const card = pile.shift();
    placed.push({ c: card, up: true });
    st.pot.push(card);
    st.played[uid] = true;

    if (st.contenders.every((u) => st.played[u])) resolve(st);
    return { ok: true };
  },

  advance(st) {
    if (st.pendingWinner) st.piles[st.pendingWinner].push(...shuffle(st.pot));
    st.pendingWinner = null;
    st.pot = [];
    st.table = {};
    st.played = {};
    st.battle = false;
    const alive = st.players.map((p) => p.uid).filter((u) => st.piles[u].length > 0 && !st.left[u]);
    if (alive.length <= 1 || st.round >= MAX_ROUNDS) {
      finish(st, alive);
      return;
    }
    st.contenders = alive;
    st.round += 1;
    st.phase = "play";
  },

  playerLeft(st, uid) {
    if (st.left[uid] || st.phase === "over") return;
    st.left[uid] = true;
    st.piles[uid] = [];
    st.contenders = st.contenders.filter((u) => u !== uid);
    flash(st, `${nameOf(st, uid)} a quitté la partie`);
    const alive = st.players.map((p) => p.uid).filter((u) => st.piles[u].length > 0 && !st.left[u]);
    if (alive.length <= 1) finish(st, alive);
    else if (st.phase === "play" && st.contenders.length && st.contenders.every((u) => st.played[u])) resolve(st);
  },

  // Ce que tout le monde voit (les tas restent cachés : on ne montre que leur taille).
  view(st) {
    const counts = {};
    for (const p of st.players) counts[p.uid] = st.piles[p.uid].length;
    // Une carte cachée de la bataille reste cachée pour tout le monde.
    const table = {};
    for (const [u, cards] of Object.entries(st.table)) table[u] = cards.map((x) => (x.up ? x : { c: null, up: false }));
    return {
      kind: "bataille", players: st.players, counts, table,
      contenders: st.contenders, played: st.played, battle: st.battle,
      phase: st.phase, round: st.round, maxRounds: MAX_ROUNDS,
      flash: st.flash, winner: st.winner, left: st.left, pot: st.pot.length
    };
  },

  hands() {
    return null; // personne ne voit ses cartes à la bataille
  },

  // Traduit l'état public en écran pour le joueur « me ».
  scene(view, me) {
    const myCount = view.counts[me] || 0;
    const canPlay = view.phase === "play" && view.contenders.includes(me) && !view.played[me];
    const out = myCount === 0 && !(view.table[me] || []).length;

    let prompt;
    if (view.phase === "over") prompt = "Partie terminée";
    else if (canPlay) prompt = view.battle ? "Bataille ! Glisse ta carte vers l'avant" : "Glisse ta carte vers l'avant";
    else if (out) prompt = "Tu n'as plus de cartes";
    else if (view.phase === "play" && view.played[me]) prompt = "En attente des autres…";
    else if (view.phase === "play") prompt = "Bataille entre les autres joueurs…";
    else prompt = "";

    const ranking = [...view.players]
      .sort((a, b) => (view.counts[b.uid] || 0) - (view.counts[a.uid] || 0))
      .map((p) => `${p.pseudo} : ${view.counts[p.uid] || 0} cartes`);

    let overlay = null;
    if (view.phase === "over") {
      const winner = view.players.find((p) => p.uid === view.winner);
      overlay = {
        title: winner ? (winner.uid === me ? "Tu as gagné ! 🏆" : `${winner.pseudo} gagne ! 🏆`) : "Partie terminée",
        lines: ranking,
        restart: true
      };
    }

    return {
      info: [`Tour ${view.round}`, view.pot ? `${view.pot} cartes en jeu` : ""].filter(Boolean),
      seats: view.players.map((p) => ({
        uid: p.uid,
        name: p.pseudo,
        detail: view.left[p.uid] ? "parti" : `${view.counts[p.uid] || 0} cartes`,
        active: view.phase === "play" && view.contenders.includes(p.uid) && !view.played[p.uid],
        out: (view.counts[p.uid] || 0) === 0 && !(view.table[p.uid] || []).length
      })),
      center: Object.entries(view.table).map(([uid, cards]) => ({
        uid, cards: cards.map((x) => ({ card: x.c, faceDown: !x.up }))
      })),
      hand: { type: "pile", count: myCount, canPlay },
      actions: [],
      prompt,
      overlay
    };
  }
};

function resolve(st) {
  const best = Math.max(...st.contenders.map((u) => value(lastUp(st, u))));
  const top = st.contenders.filter((u) => value(lastUp(st, u)) === best);
  if (top.length === 1) return win(st, top[0]);

  const canContinue = top.filter((u) => st.piles[u].length > 0);
  if (canContinue.length === 1) return win(st, canContinue[0]);
  if (canContinue.length === 0) {
    flash(st, "Égalité et plus de cartes : les cartes du tour sont retirées");
    st.pendingWinner = null;
    st.phase = "pause";
    st.wait = PAUSE_MS;
    return;
  }
  st.battle = true;
  st.contenders = canContinue;
  st.played = {};
  flash(st, `Bataille ! ${canContinue.map((u) => nameOf(st, u)).join(" contre ")}`);
}

function win(st, uid) {
  flash(st, `${nameOf(st, uid)} remporte ${st.pot.length} cartes`);
  st.pendingWinner = uid;
  st.phase = "pause";
  st.wait = PAUSE_MS;
}

function lastUp(st, uid) {
  const cards = st.table[uid] || [];
  for (let i = cards.length - 1; i >= 0; i--) if (cards[i].up) return cards[i].c;
  return null;
}

function finish(st, alive) {
  st.phase = "over";
  st.contenders = [];
  let winner = alive.length === 1 ? alive[0] : null;
  if (!winner) {
    const sorted = st.players.map((p) => p.uid).filter((u) => !st.left[u])
      .sort((a, b) => st.piles[b].length - st.piles[a].length);
    if (sorted.length && (sorted.length === 1 || st.piles[sorted[0]].length > st.piles[sorted[1]].length)) winner = sorted[0];
  }
  st.winner = winner;
  flash(st, winner ? `${nameOf(st, winner)} gagne la partie !` : "Partie terminée");
}
