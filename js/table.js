// ============================================================
//  TABLE DE JEU (commune à tous les jeux de cartes)
//
//  Principe :
//  - Le maître du jeu (celui qui a invité) fait tourner le « moteur » du jeu
//    sur son téléphone : il distribue, vérifie les coups, compte les points.
//  - Les joueurs envoient seulement leurs coups :  sessions/{id}/moves/{uid}
//  - Le maître publie :
//      sessions/{id}/game   → ce que tout le monde voit (même écran pour tous)
//      hands/{id}/{uid}     → la main de chaque joueur (lisible par lui seul)
//      engine/{id}          → l'état complet (pour reprendre après une mise en veille)
//
//  Pour ajouter un jeu : écrire un fichier dans js/games/ (voir bataille.js)
//  et l'ajouter dans ENGINES ci-dessous.
//  Un jeu sans main de cartes à glisser (voir mouton.js) fournit html() à la
//  place de scene() : il dessine alors tout son écran lui-même.
// ============================================================

import {
  ref, get, set, update, remove, onValue, onChildAdded, onChildChanged
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";
import { cardElement } from "./cards.js";
import bataille from "./games/bataille.js";
import belote from "./games/belote.js";
import poker from "./games/poker.js";
import blindtest from "./games/blindtest.js";
import bombe from "./games/bombe.js";
import cachecache from "./games/cachecache.js";
import mouton from "./games/mouton.js";
import nomdecode from "./games/nomdecode.js";
import pyramide from "./games/pyramide.js";
import roulette from "./games/roulette.js";
import { trace, autoroute } from "./games/trace.js";
import { afficher } from "./rendu.js";
import { attribuer } from "./progression.js";

const ENGINES = { bataille, belote, poker, mouton, nomdecode, trace, autoroute, pyramide, blindtest, roulette, bombe, cachecache };

export const hasEngine = (gameId) => Boolean(ENGINES[gameId]);
// Choix à faire avant de lancer (voir cachecache.js), ou undefined si le jeu n'en a pas.
export const reglagesDe = (gameId) => ENGINES[gameId]?.reglages;

// Ordre des places : l'hôte d'abord, puis les joueurs dans l'ordre d'arrivée.
function seatedPlayers(session) {
  return Object.entries(session.players || {})
    .filter(([, p]) => p.state === "host" || p.state === "joined")
    .sort(([, a], [, b]) => (a.state === "host" ? -1 : b.state === "host" ? 1 : (a.joinedAt || 0) - (b.joinedAt || 0)))
    .map(([uid, p]) => ({ uid, pseudo: p.pseudo }));
}

// Appelé par le maître du jeu quand il appuie sur « Lancer la partie ».
export async function startGame(db, sessionId, session, choix = {}) {
  const engine = ENGINES[session.gameId];
  const st = engine.create(seatedPlayers(session), choix);
  await publish(db, sessionId, engine, st, { status: "playing" });
}

async function publish(db, sessionId, engine, st, extra = {}, notice = null) {
  if (st.wait) {
    st.resumeAt = Date.now() + st.wait;
    st.wait = null;
  }
  // Données qu'un jeu doit écrire ailleurs (ex. les rôles du cache-cache, lus par les règles de sécurité).
  const updates = engine.ecritures ? engine.ecritures(st, sessionId) : {};
  updates[`engine/${sessionId}`] = JSON.stringify(st);
  // partie : numéro de la partie dans ce salon (pour compter les points une seule fois)
  updates[`sessions/${sessionId}/game`] = JSON.stringify({ ...engine.view(st), notice, partie: st.partie || 1 });
  const hands = engine.hands(st);
  if (hands) for (const [uid, cards] of Object.entries(hands)) updates[`hands/${sessionId}/${uid}`] = JSON.stringify(cards);
  for (const [k, v] of Object.entries(extra)) updates[`sessions/${sessionId}/${k}`] = v;
  await update(ref(db), updates);
}

// ------------------------------------------------------------
//  Affichage de la table + moteur (si on est le maître du jeu)
// ------------------------------------------------------------
export function mountTable({ db, sessionId, uid, isHost, root, notify }) {
  let session = null;
  let view = null;
  let hand = null;
  let scene = null;
  let lastFlash = null;
  let lastNotice = null;
  let lastGame = null;
  let pendingCard = null;
  let dragging = false;
  let dirty = false;
  let destroyed = false;
  const unsubs = [];

  // ----- Structure HTML de la table -----
  root.replaceChildren();
  const $info = div("tbl-info");
  const $felt = div("tbl-felt");
  const $prompt = div("tbl-prompt");
  const $actions = div("tbl-actions");
  const $hand = div("tbl-hand");
  const $flash = div("tbl-flash");
  const $overlay = div("tbl-overlay");
  $overlay.hidden = true;
  $flash.hidden = true;
  const $board = div("jx-ecran"); // écran des jeux qui fournissent html()
  $board.hidden = true;
  root.append($info, $felt, $prompt, $actions, $hand, $board, $flash, $overlay);

  // Ma main (cachée aux autres)
  unsubs.push(onValue(ref(db, `hands/${sessionId}/${uid}`), (snap) => {
    hand = snap.exists() ? JSON.parse(snap.val()) : null;
    pendingCard = null;
    render();
  }));

  // ----- Moteur (maître du jeu uniquement) -----
  let st = null;
  let engine = null;
  let queue = Promise.resolve();
  let timer = null;
  const enqueue = (fn) => (queue = queue.then(fn).catch((err) => console.error(err)));

  async function startEngine() {
    const snap = await get(ref(db, `engine/${sessionId}`));
    if (!snap.exists() || destroyed) return;
    st = JSON.parse(snap.val());
    engine = ENGINES[st.kind];
    if (st.resumeAt) schedule(Math.max(0, st.resumeAt - Date.now()));
    const movesRef = ref(db, `sessions/${sessionId}/moves`);
    const onMove = (s) => enqueue(() => handleMove(s.key, s.val()));
    unsubs.push(onChildAdded(movesRef, onMove));
    unsubs.push(onChildChanged(movesRef, onMove));
    if (session) enqueue(checkLeavers);
  }

  async function handleMove(playerUid, move) {
    if (!move || !st) return;
    await remove(ref(db, `sessions/${sessionId}/moves/${playerUid}`));
    // Pendant une pause, on ignore les coups, sauf si le jeu se joue en temps réel (La Bombe).
    if (st.resumeAt && !engine.enDirect) return;
    const result = engine.move(st, playerUid, move);
    if (result.error) {
      st.noticeSeq = (st.noticeSeq || 0) + 1;
      st.notice = { uid: playerUid, text: result.error, id: st.noticeSeq };
    }
    await publishAndSchedule();
  }

  async function publishAndSchedule() {
    const notice = st.notice || null;
    st.notice = null;
    const hadWait = Boolean(st.wait);
    await publish(db, sessionId, engine, st, {}, notice);
    if (hadWait) schedule(Math.max(0, st.resumeAt - Date.now()));
  }

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => enqueue(async () => {
      if (!st || !st.resumeAt) return;
      st.resumeAt = null;
      engine.advance(st);
      await publishAndSchedule();
    }), ms);
  }

  const gone = new Set();
  async function checkLeavers() {
    if (!st || !session) return;
    let changed = false;
    for (const p of st.players) {
      const sp = (session.players || {})[p.uid];
      if (sp && sp.state === "left" && !gone.has(p.uid)) {
        gone.add(p.uid);
        engine.playerLeft(st, p.uid);
        changed = true;
      }
    }
    if (changed) await publishAndSchedule();
  }

  async function restart() {
    if (!st) return;
    clearTimeout(timer);
    const players = st.players.filter((p) => !gone.has(p.uid));
    if (players.length < engine.minPlayers) {
      notify(`Il faut au moins ${engine.minPlayers} joueurs pour rejouer.`);
      return;
    }
    const seq = st.seq, noticeSeq = st.noticeSeq, partie = st.partie || 1;
    st = engine.again ? engine.again(st, players) : engine.create(players);
    st.seq = (seq || 0) + (st.seq || 0); // les messages restent uniques
    if (st.flash) st.flash.id = st.seq;
    st.noticeSeq = noticeSeq;
    st.partie = partie + 1;
    await publishAndSchedule();
  }

  if (isHost) startEngine();

  // Garde l'écran allumé pendant la partie (si le téléphone le permet).
  let wakeLock = null;
  async function keepAwake() {
    try {
      if ("wakeLock" in navigator && document.visibilityState === "visible" && !destroyed) {
        wakeLock = await navigator.wakeLock.request("screen");
      }
    } catch (_) { /* non supporté ou refusé : pas grave */ }
  }
  const onVisible = () => { if (document.visibilityState === "visible") keepAwake(); };
  document.addEventListener("visibilitychange", onVisible);
  keepAwake();
  let wasMyTurn = false;

  // ----- Envoi d'un coup -----
  function sendMove(move) {
    set(ref(db, `sessions/${sessionId}/moves/${uid}`), { ...move, at: Date.now() })
      .catch((err) => { notify("Coup non envoyé : " + err.message); render(); });
  }

  // ----- Jeux qui dessinent leur propre écran -----
  let choix = null; // carte ou réponse touchée, pas encore confirmée
  let lastStep = null;
  function renderBoard(game) {
    const step = `${view.tour} ${view.phase}`;
    const changed = step !== lastStep;
    if (changed) choix = null;
    // Son ou vibration d'un jeu, une seule fois (et pas quand on recharge la page).
    if (changed && lastStep !== null && game.effet) game.effet(view, uid);
    lastStep = step;
    for (const node of [$info, $felt, $prompt, $actions, $hand]) node.hidden = true;
    $board.hidden = false;
    afficher($board, game.html(view, uid, hand, { choix, hote: isHost }));
    // Jeux qui ont besoin de plus que du HTML (carte, GPS…).
    if (game.apres) game.apres($board, view, uid, { db, sessionId, hand, hote: isHost, envoyer: sendMove, notify });
    if (changed && $board.firstElementChild) $board.firstElementChild.scrollTop = 0;
  }
  $board.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.choix !== undefined) {
      choix = choix === b.dataset.choix ? null : b.dataset.choix;
      render();
    } else if (b.dataset.rejouer !== undefined) {
      enqueue(restart);
    } else if (b.dataset.coup) {
      b.disabled = true; // réactivé à la prochaine mise à jour
      if (b.dataset.garder === undefined) choix = null; // data-garder : le panneau reste ouvert
      sendMove(JSON.parse(b.dataset.coup));
    }
  });
  $board.addEventListener("submit", (e) => {
    e.preventDefault();
    sendMove({ ...JSON.parse(e.target.dataset.coup), ...Object.fromEntries(new FormData(e.target)) });
  });

  // ----- Rendu -----
  function render() {
    if (destroyed || !view) return;
    if (dragging) { dirty = true; return; }
    const game = ENGINES[view.kind];
    if (game.html) {
      renderBoard(game);
      announce(game.monTour(view, uid));
      return;
    }
    scene = game.scene(view, uid, hand);

    $info.replaceChildren(...scene.info.map((t) => span("", t)));
    renderFelt();
    $prompt.textContent = scene.prompt || "";
    $prompt.classList.toggle("mine", Boolean(scene.hand.canPlay || scene.actions.length));
    $actions.replaceChildren(...scene.actions.map((a) =>
      button(a.primary ? "btn btn-primary" : "btn btn-ghost", a.label, () => {
        $actions.querySelectorAll("button").forEach((b) => (b.disabled = true));
        sendMove(a.move);
      })
    ));
    renderHand();
    renderOverlay();
    announce(Boolean(scene.hand.canPlay || scene.actions.length));
  }

  // Vibration, annonces et messages, communs à tous les jeux.
  function announce(myTurn) {
    // Petite vibration quand c'est à moi de jouer.
    if (myTurn && !wasMyTurn && navigator.vibrate) navigator.vibrate(60);
    wasMyTurn = myTurn;

    if (view.flash && view.flash.id !== lastFlash) {
      lastFlash = view.flash.id;
      showFlash(view.flash.text);
    }
    if (view.notice && view.notice.uid === uid && view.notice.id !== lastNotice) {
      lastNotice = view.notice.id;
      notify(view.notice.text);
    }
  }

  // Position d'un joueur autour de la table : moi en bas, les autres
  // répartis de droite à gauche en passant par le haut (sens du jeu).
  function seatAngle(index, myIndex, n) {
    const k = (index - myIndex + n) % n;
    if (k === 0) return -90;
    if (n === 2) return 90;
    return ((k - 1) * 180) / (n - 2);
  }

  function renderFelt() {
    const n = scene.seats.length;
    const myIndex = Math.max(0, scene.seats.findIndex((s) => s.uid === uid));
    const nodes = [];

    scene.seats.forEach((s, i) => {
      if (s.uid === uid) return;
      const a = (seatAngle(i, myIndex, n) * Math.PI) / 180;
      const seat = div("seat" + (s.active ? " active" : "") + (s.out ? " out" : "") + (s.team ? " " + s.team : ""));
      seat.style.left = 50 + 40 * Math.cos(a) + "%";
      seat.style.top = 50 - 40 * Math.sin(a) + "%";
      seat.append(span("seat-name", s.name), span("seat-detail", s.detail));
      nodes.push(seat);
    });

    const indexOf = (u) => scene.seats.findIndex((s) => s.uid === u);
    for (const group of scene.center) {
      const i = indexOf(group.uid);
      const a = (seatAngle(i, myIndex, n) * Math.PI) / 180;
      const pile = div("played");
      pile.style.left = 50 + 20 * Math.cos(a) + "%";
      pile.style.top = 50 - 22 * Math.sin(a) + "%";
      group.cards.forEach((c, k) => {
        const el = cardElement(c.card, { faceDown: c.faceDown });
        el.style.transform = `translate(${k * 10}px, ${k * 6}px)`;
        pile.append(el);
      });
      nodes.push(pile);
    }

    if (scene.middle) {
      const mid = div("middle");
      mid.append(cardElement(scene.middle.card), span("middle-label", scene.middle.label));
      nodes.push(mid);
    }

    const meSeat = scene.seats.find((s) => s.uid === uid);
    if (meSeat) {
      const mine = div("seat me" + (meSeat.active ? " active" : ""));
      mine.style.left = "50%";
      mine.style.top = "93%";
      mine.append(span("seat-name", "Toi"), span("seat-detail", meSeat.detail));
      nodes.push(mine);
    }
    $felt.replaceChildren(...nodes);
  }

  function renderHand() {
    const h = scene.hand;
    $hand.className = "tbl-hand" + (h.canPlay ? " can-play" : "");
    if (h.type === "pile") {
      if (!h.count) { $hand.replaceChildren(span("muted", "Plus de cartes")); return; }
      const pile = div("deck");
      for (let i = 0; i < Math.min(3, h.count); i++) pile.append(cardElement(null, { faceDown: true }));
      const top = pile.lastChild;
      top.classList.add("top");
      if (h.canPlay && !pendingCard) swipeable(top, () => { pendingCard = "pile"; sendMove({ type: "play" }); return true; });
      if (pendingCard === "pile") top.style.visibility = "hidden";
      $hand.replaceChildren(pile, span("deck-count", `${h.count} carte${h.count > 1 ? "s" : ""}`));
      return;
    }
    // Éventail de cartes
    const cards = h.cards.filter((c) => c !== pendingCard);
    const fan = div("fan");
    const overlap = cards.length > 1 ? Math.min(54, (Math.min(window.innerWidth, 520) - 90) / (cards.length - 1)) : 0;
    cards.forEach((card, i) => {
      const el = cardElement(card);
      el.style.left = `calc(50% - 35px + ${(i - (cards.length - 1) / 2) * overlap}px)`;
      el.style.zIndex = i + 1;
      if (h.canPlay) {
        const why = h.check ? h.check(card) : null;
        if (why) el.classList.add("disabled");
        swipeable(el, () => {
          const reason = h.check ? h.check(card) : null;
          if (reason) { notify(reason); return false; }
          pendingCard = card;
          sendMove({ type: "play", card });
          return true;
        });
      }
      fan.append(el);
    });
    $hand.replaceChildren(fan);
  }

  function renderOverlay() {
    const o = scene.overlay;
    $overlay.hidden = !o;
    if (!o) return;
    const box = div("tbl-overlay-box");
    box.append(el("h3", o.title));
    for (const line of o.lines || []) box.append(el("p", line));
    if (o.note) box.append(el("p", o.note, "muted"));
    if (o.restart) {
      if (isHost) box.append(button("btn btn-primary btn-block", "Rejouer", () => enqueue(restart)));
      else box.append(el("p", "Le maître du jeu peut relancer une partie.", "muted"));
    }
    $overlay.replaceChildren(box);
  }

  let flashTimer = null;
  function showFlash(text) {
    $flash.textContent = text;
    $flash.hidden = false;
    $flash.classList.remove("show");
    void $flash.offsetWidth; // relance l'animation
    $flash.classList.add("show");
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => ($flash.hidden = true), 2200);
  }

  // ----- Glisser une carte vers l'avant pour la jouer -----
  function swipeable(node, onPlay) {
    node.classList.add("swipe");
    let startX = 0, startY = 0, pointer = null;
    node.addEventListener("pointerdown", (e) => {
      if (pointer !== null) return;
      pointer = e.pointerId;
      node.setPointerCapture(pointer);
      startX = e.clientX;
      startY = e.clientY;
      dragging = true;
      node.classList.add("dragging");
    });
    node.addEventListener("pointermove", (e) => {
      if (e.pointerId !== pointer) return;
      const dx = e.clientX - startX;
      const dy = Math.min(30, e.clientY - startY);
      node.style.translate = `${dx}px ${dy}px`;
    });
    const end = (e, cancelled) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      dragging = false;
      node.classList.remove("dragging");
      const dy = e.clientY - startY;
      const threshold = Math.min(110, window.innerHeight * 0.15);
      if (!cancelled && dy < -threshold && onPlay()) {
        node.classList.add("fly");
        node.style.translate = `0px -${window.innerHeight}px`;
        setTimeout(() => { if (dirty) { dirty = false; render(); } }, 250);
        return;
      }
      if (!cancelled && dy < -threshold) node.classList.add("shake");
      node.style.translate = "";
      setTimeout(() => node.classList.remove("shake"), 400);
      if (dirty) { dirty = false; render(); }
    };
    node.addEventListener("pointerup", (e) => end(e, false));
    node.addEventListener("pointercancel", (e) => end(e, true));
  }

  return {
    // Appelé à chaque changement de la partie (depuis app.js)
    update(newSession) {
      session = newSession;
      if (isHost && st) enqueue(checkLeavers);
      // On ne redessine que si la partie a changé (pas à chaque coup envoyé).
      if (!session.game || session.game === lastGame) return;
      lastGame = session.game;
      view = JSON.parse(session.game);
      pendingCard = null;
      // Points et médailles : chacun ajoute les siens.
      attribuer(db, uid, sessionId, view)
        .then((n) => { if (n > 0 && !destroyed) notify(`+${n} points 🏅`); })
        .catch((err) => console.warn("points", err));
      render();
    },
    unmount() {
      destroyed = true;
      if (view && ENGINES[view.kind] && ENGINES[view.kind].demonter) ENGINES[view.kind].demonter({ db, sessionId, hote: isHost });
      document.removeEventListener("visibilitychange", onVisible);
      if (wakeLock) wakeLock.release().catch(() => {});
      clearTimeout(timer);
      clearTimeout(flashTimer);
      unsubs.forEach((u) => u());
      root.replaceChildren();
    }
  };
}

// Petits outils DOM
function div(cls) { const d = document.createElement("div"); d.className = cls; return d; }
function span(cls, text) { const s = document.createElement("span"); if (cls) s.className = cls; s.textContent = text; return s; }
function el(tag, text, cls) { const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n; }
function button(cls, text, onclick) { const b = document.createElement("button"); b.className = cls; b.textContent = text; b.addEventListener("click", onclick); return b; }
