// ============================================================
//  BELOTE classique (4 joueurs, 2 équipes, 32 cartes)
//  - Équipes : les joueurs assis en face (places 1 et 3 contre 2 et 4).
//  - Donne : 5 cartes chacun, une carte est retournée au milieu.
//  - 1er tour d'enchères : « Prendre » (l'atout est la couleur retournée) ou « Passer ».
//    2e tour : choisir une autre couleur ou passer. Si tout le monde passe : on redistribue.
//  - Le preneur reçoit la carte retournée + 2 cartes, les autres 3 (automatique).
//  - Jeu : fournir la couleur demandée ; sinon couper (sauf si le partenaire est
//    maître du pli) ; à l'atout il faut monter si on peut.
//  - Points : atout V20 9:14 A11 10:10 R4 D3 ; hors atout A11 10:10 R4 D3 V2.
//    Dernier pli +10 (« dix de der »), Belote-Rebelote +20, Capot = 252.
//  - Le preneur doit faire plus de points que la défense, sinon il est « dedans » :
//    la défense marque 162 (+ sa belote).
//  - Partie gagnée par la première équipe à TARGET points.
// ============================================================

import { DECK_32, shuffle, rankOf, suitOf, SUITS, SUIT_SYMBOL, SUIT_NAME, cardLabel } from "../cards.js";

const TARGET = 501;
const TRUMP_ORDER = ["7", "8", "Q", "K", "10", "A", "9", "J"];
const PLAIN_ORDER = ["7", "8", "9", "J", "Q", "K", "10", "A"];
const TRUMP_PTS = { J: 20, 9: 14, A: 11, 10: 10, K: 4, Q: 3, 8: 0, 7: 0 };
const PLAIN_PTS = { A: 11, 10: 10, K: 4, Q: 3, J: 2, 9: 0, 8: 0, 7: 0 };
const TRICK_PAUSE_MS = 2000;
const DONNE_PAUSE_MS = 7000;

const points = (card, trump) => (suitOf(card) === trump ? TRUMP_PTS : PLAIN_PTS)[rankOf(card)];
const strength = (card, trump) => (suitOf(card) === trump ? TRUMP_ORDER : PLAIN_ORDER).indexOf(rankOf(card));
const next = (seat) => (seat + 1) % 4;
const flash = (st, text) => { st.seq = (st.seq || 0) + 1; st.flash = { id: st.seq, text }; };
const seatName = (st, seat) => st.players[seat].pseudo;

// Qui remporte le pli (renvoie l'élément { seat, card } gagnant).
export function trickWinner(trick, trump) {
  const lead = suitOf(trick[0].card);
  let best = trick[0];
  for (const t of trick.slice(1)) {
    const s = suitOf(t.card), bs = suitOf(best.card);
    if (s === trump && bs !== trump) best = t;
    else if (s === bs && strength(t.card, trump) > strength(best.card, trump)) best = t;
    else if (s === lead && bs !== trump && bs !== lead) best = t;
  }
  return best;
}

// Cartes autorisées + explication si une carte est refusée.
export function checkCard(hand, trick, trump, seat, card) {
  if (!trick.length) return null;
  const lead = suitOf(trick[0].card);
  const sameSuit = hand.filter((c) => suitOf(c) === lead);
  const trumps = hand.filter((c) => suitOf(c) === trump);
  const trickTrumps = trick.filter((t) => suitOf(t.card) === trump).map((t) => strength(t.card, trump));
  const highest = trickTrumps.length ? Math.max(...trickTrumps) : -1;
  const over = trumps.filter((c) => strength(c, trump) > highest);
  const sym = SUIT_SYMBOL[lead];

  if (sameSuit.length) {
    if (suitOf(card) !== lead) return `Tu dois fournir à ${sym}`;
    if (lead === trump && over.length && !over.includes(card)) return "Tu dois monter à l'atout";
    return null;
  }
  const partnerMaster = trickWinner(trick, trump).seat % 2 === seat % 2;
  if (partnerMaster || !trumps.length) return null;
  if (suitOf(card) !== trump) return `Tu dois couper à l'atout ${SUIT_SYMBOL[trump]}`;
  if (over.length && !over.includes(card)) return "Tu dois surcouper (atout plus fort)";
  return null;
}

function sortHand(hand, trump) {
  const suitOrder = ["S", "H", "C", "D"]; // couleurs noires/rouges alternées
  return hand.slice().sort((a, b) => {
    const sa = suitOf(a), sb = suitOf(b);
    if (sa !== sb) {
      if (sa === trump) return -1;
      if (sb === trump) return 1;
      return suitOrder.indexOf(sa) - suitOrder.indexOf(sb);
    }
    return strength(b, trump) - strength(a, trump);
  });
}

function newDonne(st) {
  const deck = shuffle(DECK_32());
  st.hands = {};
  st.players.forEach((p) => (st.hands[p.uid] = []));
  for (const n of [3, 2]) {
    for (let i = 1; i <= 4; i++) {
      const seat = (st.dealer + i) % 4;
      for (let k = 0; k < n; k++) st.hands[st.players[seat].uid].push(deck.shift());
    }
  }
  st.retourne = deck.shift();
  st.deck = deck;
  st.phase = "bid";
  st.bidRound = 1;
  st.bidTurn = next(st.dealer);
  st.passes = 0;
  st.trump = null;
  st.taker = null;
  st.trick = [];
  st.lastTrick = null;
  st.trickCount = 0;
  st.donnePts = [0, 0];
  st.tricksWon = [0, 0];
  st.beloteSeat = null;
  st.beloteCount = 0;
  st.summary = null;
  st.after = null;
}

export default {
  id: "belote",
  minPlayers: 4,
  maxPlayers: 4,

  create(players) {
    const st = {
      kind: "belote", players, dealer: 3, scores: [0, 0], donne: 1,
      seq: 0, flash: null, wait: null, winnerTeam: null, aborted: false
    };
    newDonne(st);
    flash(st, `Donne n°1 : ${seatName(st, st.bidTurn)} parle en premier`);
    return st;
  },

  move(st, uid, m) {
    const seat = st.players.findIndex((p) => p.uid === uid);
    if (seat < 0) return { error: "Tu ne joues pas dans cette partie" };

    if (m.type === "bid") {
      if (st.phase !== "bid") return { error: "Les enchères sont terminées" };
      if (seat !== st.bidTurn) return { error: "Ce n'est pas à toi de parler" };
      if (!m.take) {
        st.passes += 1;
        st.bidTurn = next(st.bidTurn);
        if (st.passes < 4) {
          flash(st, `${seatName(st, seat)} passe`);
        } else if (st.bidRound === 1) {
          st.bidRound = 2;
          st.passes = 0;
          st.bidTurn = next(st.dealer);
          flash(st, "Deuxième tour : on peut choisir une autre couleur");
        } else {
          flash(st, "Personne ne prend : on redistribue");
          st.phase = "pause";
          st.after = "redeal";
          st.wait = TRICK_PAUSE_MS;
        }
        return { ok: true };
      }
      const retSuit = suitOf(st.retourne);
      const trump = st.bidRound === 1 ? retSuit : m.suit;
      if (!SUITS.includes(trump) || (st.bidRound === 2 && trump === retSuit)) return { error: "Couleur non valable" };
      takeContract(st, seat, trump);
      return { ok: true };
    }

    if (m.type === "play") {
      if (st.phase !== "play") return { error: "Attends la fin du pli" };
      if (seat !== st.turn) return { error: "Ce n'est pas ton tour" };
      const hand = st.hands[uid];
      if (!hand.includes(m.card)) return { error: "Tu n'as pas cette carte" };
      const why = checkCard(hand, st.trick, st.trump, seat, m.card);
      if (why) return { error: why };

      hand.splice(hand.indexOf(m.card), 1);
      st.trick.push({ seat, card: m.card });
      if (seat === st.beloteSeat && suitOf(m.card) === st.trump && ["K", "Q"].includes(rankOf(m.card))) {
        st.beloteCount += 1;
        flash(st, `${seatName(st, seat)} : ${st.beloteCount === 1 ? "Belote !" : "Rebelote !"}`);
      }
      if (st.trick.length < 4) {
        st.turn = next(st.turn);
        return { ok: true };
      }
      // Pli complet
      const w = trickWinner(st.trick, st.trump).seat;
      st.trickCount += 1;
      let pts = st.trick.reduce((sum, t) => sum + points(t.card, st.trump), 0);
      if (st.trickCount === 8) pts += 10; // dix de der
      st.donnePts[w % 2] += pts;
      st.tricksWon[w % 2] += 1;
      st.trickWinnerSeat = w;
      st.turn = null;
      flash(st, `${seatName(st, w)} remporte le pli (+${pts})`);
      st.phase = "pause";
      st.after = "trick";
      st.wait = TRICK_PAUSE_MS;
      return { ok: true };
    }
    return { error: "Action inconnue" };
  },

  advance(st) {
    if (st.after === "trick") {
      st.lastTrick = st.trick;
      st.trick = [];
      st.turn = st.trickWinnerSeat;
      if (st.trickCount < 8) {
        st.phase = "play";
        st.after = null;
        return;
      }
      scoreDonne(st);
      st.phase = "pause";
      st.after = "donne";
      st.wait = DONNE_PAUSE_MS;
      return;
    }
    if (st.after === "donne") {
      const [a, b] = st.scores;
      if ((a >= TARGET || b >= TARGET) && a !== b) {
        st.phase = "over";
        st.winnerTeam = a > b ? 0 : 1;
        flash(st, "Partie terminée !");
        return;
      }
    }
    // Donne suivante (après une donne jouée ou si tout le monde a passé)
    st.dealer = next(st.dealer);
    st.donne += 1;
    newDonne(st);
    flash(st, `Donne n°${st.donne} : ${seatName(st, st.bidTurn)} parle en premier`);
  },

  playerLeft(st, uid) {
    if (st.phase === "over") return;
    const p = st.players.find((x) => x.uid === uid);
    st.phase = "over";
    st.aborted = true;
    flash(st, `${p ? p.pseudo : "Un joueur"} a quitté : partie arrêtée`);
  },

  view(st) {
    const counts = {};
    for (const p of st.players) counts[p.uid] = st.hands[p.uid].length;
    return {
      kind: "belote", players: st.players, dealer: st.dealer, phase: st.phase, after: st.after,
      bidRound: st.bidRound, bidTurn: st.bidTurn,
      retourne: st.phase === "bid" || (st.phase === "pause" && st.after === "redeal") ? st.retourne : null,
      trump: st.trump, taker: st.taker, trick: st.trick, lastTrick: st.lastTrick, turn: st.turn,
      counts, donnePts: st.donnePts, tricksWon: st.tricksWon, scores: st.scores,
      target: TARGET, donne: st.donne, flash: st.flash, summary: st.summary,
      winnerTeam: st.winnerTeam, aborted: st.aborted
    };
  },

  hands(st) {
    const out = {};
    for (const p of st.players) out[p.uid] = sortHand(st.hands[p.uid], st.trump);
    return out;
  },

  scene(view, me, hand) {
    const mySeat = view.players.findIndex((p) => p.uid === me);
    const myTeam = mySeat % 2;
    const teamLabel = (t) => (t === myTeam ? "Nous" : "Eux");
    const teamNames = (t) => view.players.filter((_, i) => i % 2 === t).map((p) => p.pseudo).join(" & ");
    const name = (seat) => (seat === mySeat ? "toi" : view.players[seat].pseudo);

    // Ligne d'infos
    const info = [];
    if (view.trump) info.push(`Atout ${SUIT_SYMBOL[view.trump]} (pris par ${name(view.taker)})`);
    info.push(`Nous ${view.scores[myTeam]} – Eux ${view.scores[1 - myTeam]} / ${view.target}`);
    if (view.phase === "play" || (view.phase === "pause" && view.after === "trick"))
      info.push(`Donne : Nous ${view.donnePts[myTeam]} – Eux ${view.donnePts[1 - myTeam]}`);

    // Places autour de la table
    const seats = view.players.map((p, seat) => {
      const tags = [teamLabel(seat % 2)];
      if (seat === view.dealer) tags.push("donne");
      if (seat === view.taker) tags.push("preneur");
      return {
        uid: p.uid,
        name: p.pseudo,
        detail: tags.join(" · "),
        team: seat % 2 === myTeam ? "us" : "them",
        active: (view.phase === "bid" && view.bidTurn === seat) || (view.phase === "play" && view.turn === seat)
      };
    });

    // Centre de la table
    const center = view.trick.map((t) => ({ uid: view.players[t.seat].uid, cards: [{ card: t.card }] }));
    const middle = view.retourne ? { card: view.retourne, label: "Retourne" } : null;

    // Actions et consignes
    const actions = [];
    let prompt = "";
    if (view.phase === "bid") {
      if (view.bidTurn === mySeat) {
        const retSuit = suitOf(view.retourne);
        if (view.bidRound === 1) {
          prompt = `À toi de parler : prendre à ${SUIT_SYMBOL[retSuit]} ?`;
          actions.push({ label: `Prendre ${SUIT_SYMBOL[retSuit]}`, move: { type: "bid", take: true }, primary: true });
        } else {
          prompt = "À toi de parler : choisis une autre couleur d'atout";
          for (const s of SUITS) {
            if (s !== retSuit) actions.push({ label: `${SUIT_SYMBOL[s]} ${SUIT_NAME[s]}`, move: { type: "bid", take: true, suit: s }, primary: true });
          }
        }
        actions.push({ label: "Passer", move: { type: "bid", take: false } });
      } else {
        prompt = `${view.players[view.bidTurn].pseudo} réfléchit… (${view.bidRound === 1 ? "1er" : "2e"} tour)`;
      }
    } else if (view.phase === "play") {
      prompt = view.turn === mySeat ? "À toi ! Glisse une carte vers l'avant" : `À ${view.players[view.turn].pseudo} de jouer`;
    }

    // Fenêtre de fin de donne / fin de partie
    let overlay = null;
    if (view.phase === "pause" && view.after === "donne" && view.summary) {
      const s = view.summary;
      const takerTeam = s.takerTeam;
      overlay = {
        title: s.made ? `Contrat réussi par ${teamLabel(takerTeam) === "Nous" ? "nous" : "eux"} ✓` : `${teamLabel(takerTeam) === "Nous" ? "Nous sommes" : "Ils sont"} dedans ✗`,
        lines: [
          s.capot ? "CAPOT ! Tous les plis pour une équipe" : null,
          `Points de la donne : Nous ${s.pts[myTeam]} – Eux ${s.pts[1 - myTeam]}`,
          s.bel[0] || s.bel[1] ? `Belote-Rebelote : +20 pour ${s.bel[myTeam] ? "nous" : "eux"}` : null,
          `Marqué : Nous +${s.gain[myTeam]} – Eux +${s.gain[1 - myTeam]}`,
          `Score : Nous ${view.scores[myTeam]} – Eux ${view.scores[1 - myTeam]}`
        ].filter(Boolean),
        note: "Donne suivante dans quelques secondes…"
      };
    } else if (view.phase === "over") {
      overlay = view.aborted
        ? { title: "Partie arrêtée", lines: ["Un joueur a quitté la partie."], restart: true }
        : {
            title: view.winnerTeam === myTeam ? "Victoire ! 🏆" : "Défaite…",
            lines: [`${teamNames(view.winnerTeam)} gagnent`, `Score final : Nous ${view.scores[myTeam]} – Eux ${view.scores[1 - myTeam]}`],
            restart: true
          };
    }

    const myHand = hand || [];
    return {
      info, seats, center, middle, actions, prompt, overlay,
      hand: {
        type: "fan",
        cards: myHand,
        canPlay: view.phase === "play" && view.turn === mySeat,
        check: (card) => checkCard(myHand, view.trick, view.trump, mySeat, card)
      },
      lastTrick: view.lastTrick && view.lastTrick.map((t) => `${view.players[t.seat].pseudo} ${cardLabel(t.card)}`)
    };
  }
};

function takeContract(st, seat, trump) {
  st.trump = trump;
  st.taker = seat;
  const takerUid = st.players[seat].uid;
  st.hands[takerUid].push(st.retourne);
  st.retourne = null;
  for (let i = 1; i <= 4; i++) {
    const s = (st.dealer + i) % 4;
    const n = s === seat ? 2 : 3;
    for (let k = 0; k < n; k++) st.hands[st.players[s].uid].push(st.deck.shift());
  }
  st.deck = [];
  st.players.forEach((p, s) => {
    const h = st.hands[p.uid];
    if (h.includes("K" + trump) && h.includes("Q" + trump)) st.beloteSeat = s;
  });
  st.phase = "play";
  st.turn = next(st.dealer);
  flash(st, `${seatName(st, seat)} prend à ${SUIT_SYMBOL[trump]} ${SUIT_NAME[trump]}`);
}

function scoreDonne(st) {
  const t = st.taker % 2, d = 1 - t;
  const bel = [0, 0];
  if (st.beloteSeat != null && st.beloteCount >= 2) bel[st.beloteSeat % 2] = 20;
  const pts = st.donnePts.slice();
  const capotTeam = st.tricksWon[0] === 8 ? 0 : st.tricksWon[1] === 8 ? 1 : null;
  if (capotTeam != null) pts[capotTeam] = 252;
  const made = pts[t] + bel[t] > pts[d] + bel[d];
  const gain = [0, 0];
  if (made) {
    gain[t] = pts[t] + bel[t];
    gain[d] = pts[d] + bel[d];
  } else {
    gain[d] = (capotTeam === d ? 252 : 162) + bel[d];
    gain[t] = bel[t];
  }
  st.scores = [st.scores[0] + gain[0], st.scores[1] + gain[1]];
  st.summary = { takerTeam: t, made, pts, bel, gain, capot: capotTeam != null };
  flash(st, made ? "Contrat réussi ✓" : "Dedans ✗");
}
