// ============================================================
//  JEUX DE BAR : logique principale
//  - Connexion par pseudo (authentification anonyme Firebase)
//  - Liste des joueurs en ligne (présence en temps réel)
//  - Accueil avec les jeux, invitations, salon d'attente
//
//  Structure de la base (Realtime Database) :
//    users/{uid}                    { pseudo, createdAt }
//    status/{uid}                   { pseudo, conns: { idConnexion: true } }
//    invitations/{uid}/{sessionId}  { fromUid, fromPseudo, gameId, createdAt }
//    sessions/{sessionId}           { gameId, hostUid, hostPseudo, status, createdAt,
//                                     players: { uid: { pseudo, state } } }
//      status d'une partie : "lobby" (salon) | "playing" (en cours) | "closed" (fermée)
//      state d'un joueur   : "host" | "invited" | "joined" | "declined" | "left"
//      online d'un joueur  : false quand son téléphone est en veille / hors ligne
//    sessions/{id}/game, sessions/{id}/moves, hands/{id}, engine/{id} : voir js/table.js
// ============================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInAnonymously, signOut
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  getDatabase, ref, set, update, remove, push, get,
  onValue, onChildAdded, onChildRemoved, onDisconnect, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";

import { firebaseConfig } from "./firebase-config.js";
import { GAMES, getGame, playersHint } from "./games.js";
import { hasEngine, reglagesDe, startGame, mountTable } from "./table.js";
import {
  PALIERS, DOS, FONDS, STYLES, palierDe, debloque, medaillesDe, appliquerApparence, apparenceEnregistree
} from "./progression.js";

// Le style choisi s'affiche tout de suite, avant même la connexion.
appliquerApparence(apparenceEnregistree());

// Une invitation plus vieille que ça est ignorée et supprimée.
const INVITE_MAX_AGE_MS = 15 * 60 * 1000;

// ------------------------------------------------------------
//  Outils d'affichage
// ------------------------------------------------------------
const $ = (id) => document.getElementById(id);

// Crée un élément HTML. Le texte est toujours inséré en texte brut
// (jamais en HTML), donc un pseudo ne peut pas casser la page.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

const SCREENS = ["loading", "config", "login", "home", "lobby", "game"];
function showScreen(name) {
  for (const s of SCREENS) $(`screen-${s}`).hidden = s !== name;
}

// Petite notification en bas de l'écran.
function notify(text, ms = 3500) {
  // Pas deux fois le même message à l'écran.
  for (const t of document.querySelectorAll(".toast.info")) if (t.textContent === text) return;
  const t = el("div", { class: "toast info" }, el("p", {}, text));
  $("toasts").append(t);
  setTimeout(() => t.remove(), ms);
}

function setBusy(button, busy) {
  button.disabled = busy;
}

// Traduit les erreurs Firebase les plus courantes en message clair.
function explainError(err) {
  const code = (err && (err.code || err.message)) || "";
  if (code.includes("operation-not-allowed") || code.includes("admin-restricted-operation"))
    return "La connexion anonyme n'est pas activée dans Firebase (Authentication → Méthode de connexion → Anonyme).";
  if (code.includes("PERMISSION_DENIED") || code.includes("permission"))
    return "Accès refusé par Firebase : recopie le dernier database.rules.json dans Realtime Database → Règles → Publier.";
  if (code.includes("network")) return "Pas de connexion internet.";
  return "Erreur : " + (err && err.message ? err.message : code);
}

// ------------------------------------------------------------
//  Démarrage
// ------------------------------------------------------------
if (!firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith("COLLE_ICI")) {
  showScreen("config");
  throw new Error("Configuration Firebase manquante dans js/firebase-config.js");
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);

// État de l'appli (une seule source de vérité côté client).
const state = {
  uid: null,
  pseudo: null,
  online: {},          // { uid: pseudo } des joueurs connectés
  scores: {},          // { uid: score final } des joueurs connectés
  stats: null,         // mes points et victoires (users/{uid}/stats)
  apparence: apparenceEnregistree(), // style, dos de cartes, fond de table
  sessionId: null,     // partie en cours (salon ou jeu)
  session: null,       // données de cette partie
  pickerGameId: null,  // jeu choisi dans la fenêtre d'invitation
  pickerSessionId: null, // si on invite en plus dans une partie existante
  listeners: [],       // écouteurs « globaux » à couper à la déconnexion
  sessionListener: null,
  myConnRef: null,
  loggingIn: false,    // évite un double affichage pendant la 1re connexion
  table: null,         // table de jeu affichée (voir table.js)
  renaming: false
};

// Le service worker permet d'installer l'appli sur l'écran d'accueil (PWA).
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

renderGames();
bindUi();

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    stopRealtime();
    state.uid = null;
    state.pseudo = null;
    openLogin();
    return;
  }
  state.uid = user.uid;
  if (state.loggingIn) return; // handleLogin s'occupe de la suite
  try {
    const snap = await get(ref(db, `users/${user.uid}/pseudo`));
    if (snap.exists()) {
      state.pseudo = snap.val();
      enterHome();
    } else {
      openLogin();
    }
  } catch (err) {
    openLogin(explainError(err));
  }
});

// ------------------------------------------------------------
//  Connexion
// ------------------------------------------------------------
function openLogin(errorText) {
  const input = $("login-pseudo");
  input.value = state.pseudo || localStorage.getItem("lastPseudo") || "";
  $("login-btn").textContent = state.renaming ? "Valider" : "Entrer";
  $("login-cancel").hidden = !state.renaming;
  $("login-error").hidden = !errorText;
  $("login-error").textContent = errorText || "";
  showScreen("login");
  input.focus();
}

async function handleLogin(event) {
  event.preventDefault();
  const pseudo = $("login-pseudo").value.trim().replace(/\s+/g, " ").slice(0, 20);
  if (!pseudo) return;
  const button = $("login-btn");
  setBusy(button, true);
  $("login-error").hidden = true;
  state.loggingIn = true;
  try {
    const user = auth.currentUser || (await signInAnonymously(auth)).user;
    await set(ref(db, `users/${user.uid}`), { pseudo, createdAt: serverTimestamp() });
    localStorage.setItem("lastPseudo", pseudo);
    state.uid = user.uid;
    state.pseudo = pseudo;
    if (state.renaming) {
      state.renaming = false;
      if (state.myConnRef) await update(ref(db, `status/${state.uid}`), { pseudo });
      $("me-pseudo").textContent = pseudo;
      showScreen("home");
    } else {
      enterHome();
    }
  } catch (err) {
    $("login-error").textContent = explainError(err);
    $("login-error").hidden = false;
  } finally {
    state.loggingIn = false;
    setBusy(button, false);
  }
}

async function handleLogout() {
  await leaveSession({ silent: true });
  await stopRealtime();
  state.renaming = false;
  await signOut(auth); // onAuthStateChanged réaffichera l'écran de connexion
}

// ------------------------------------------------------------
//  Accueil + temps réel (présence et invitations)
// ------------------------------------------------------------
function enterHome() {
  $("me-pseudo").textContent = state.pseudo;
  showScreen("home");
  startRealtime();
  resumeSession();
}

// Si l'appli a été fermée ou rechargée pendant une partie, on y retourne.
async function resumeSession() {
  const sessionId = localStorage.getItem("activeSession");
  if (!sessionId || state.sessionId) return;
  try {
    const snap = await get(ref(db, `sessions/${sessionId}`));
    const session = snap.val();
    const me = session && session.players && session.players[state.uid];
    if (session && session.status !== "closed" && me && (me.state === "host" || me.state === "joined")) {
      enterSession(sessionId);
    } else {
      localStorage.removeItem("activeSession");
    }
  } catch (_) {
    localStorage.removeItem("activeSession");
  }
}

function startRealtime() {
  if (state.listeners.length) return; // déjà démarré
  const uid = state.uid;

  // 1) Présence : on ajoute une « connexion » qui s'efface toute seule
  //    quand l'appli est fermée ou perd le réseau.
  state.listeners.push(
    onValue(ref(db, ".info/connected"), async (snap) => {
      const connected = snap.val() === true;
      $("conn-dot").classList.toggle("on", connected);
      if (!connected) return;
      try {
        state.myConnRef = push(ref(db, `status/${uid}/conns`));
        await onDisconnect(state.myConnRef).remove();
        await set(state.myConnRef, true);
        await update(ref(db, `status/${uid}`), { pseudo: state.pseudo, score: monScore() });
        if (state.sessionId) await markOnlineInSession(state.sessionId);
      } catch (err) {
        notify(explainError(err), 6000);
      }
    })
  );

  // 2) Liste des joueurs en ligne.
  state.listeners.push(
    onValue(ref(db, "status"), (snap) => {
      const online = {}, scores = {};
      snap.forEach((child) => {
        const v = child.val();
        if (v && v.conns && v.pseudo) { online[child.key] = v.pseudo; scores[child.key] = v.score || 0; }
      });
      state.online = online;
      state.scores = scores;
      renderOnline();
      if (!$("picker").hidden) renderPicker();
    })
  );

  // 3) Mes points, médailles et apparence.
  state.listeners.push(
    onValue(ref(db, `users/${uid}/stats`), (snap) => {
      const avant = state.stats ? palierDe(state.stats.total).index : null;
      state.stats = snap.val() || { total: 0, jeux: {} };
      const apres = palierDe(state.stats.total);
      if (avant !== null && apres.index > avant) {
        notify(`${apres.icone} Palier ${apres.nom} atteint ! Nouveau dos de cartes et nouveau fond débloqués.`, 6000);
      }
      renderProfil();
      update(ref(db, `status/${uid}`), { score: monScore() }).catch(() => {});
    })
  );
  state.listeners.push(
    onValue(ref(db, `users/${uid}/apparence`), (snap) => {
      if (!snap.exists()) return;
      state.apparence = { ...state.apparence, ...snap.val() };
      appliquerApparence(verifierApparence(state.apparence));
      if (!$("perso").hidden) renderPerso();
    })
  );

  // 4) Invitations reçues.
  const myInvites = ref(db, `invitations/${uid}`);
  state.listeners.push(onChildAdded(myInvites, (snap) => showInvite(snap.key, snap.val())));
  state.listeners.push(onChildRemoved(myInvites, (snap) => removeInviteToast(snap.key)));
}

async function stopRealtime() {
  state.listeners.forEach((unsubscribe) => unsubscribe());
  state.listeners = [];
  if (state.myConnRef) {
    try {
      await onDisconnect(state.myConnRef).cancel();
      await remove(state.myConnRef);
    } catch (_) { /* déjà hors ligne */ }
    state.myConnRef = null;
  }
  state.online = {};
  state.stats = null;
  document.querySelectorAll(".toast[data-invite]").forEach((t) => t.remove());
}

function renderGames() {
  const grid = $("games-grid");
  grid.replaceChildren(
    ...GAMES.map((game) =>
      el("button", { class: "game-card", onclick: () => openPicker(game.id) },
        el("span", { class: "emoji" }, game.emoji),
        el("span", { class: "name" }, game.name),
        el("span", { class: "desc" }, game.desc)
      )
    )
  );
}

function renderOnline() {
  const entries = Object.entries(state.online)
    .sort(([a], [b]) => (a === state.uid ? -1 : b === state.uid ? 1 : 0));
  $("online-count").textContent = entries.length;
  $("online-list").replaceChildren(
    ...entries.map(([uid, pseudo]) =>
      el("li", {},
        el("span", { class: "dot on" }),
        pseudo,
        uid === state.uid ? el("span", { class: "you" }, "(toi)") : null,
        el("span", { class: "you" }, `${palierDe(state.scores[uid] || 0).icone} ${(state.scores[uid] || 0).toLocaleString("fr-FR")}`)
      )
    )
  );
}

// ------------------------------------------------------------
//  Profil : score final, palier, médailles, apparence
// ------------------------------------------------------------
const monScore = () => (state.stats && state.stats.total) || 0;

// Un objet verrouillé (palier pas encore atteint) est remplacé par celui de base.
function verifierApparence(a) {
  const total = monScore();
  const ok = (liste, id, defaut) => {
    const i = liste.findIndex((x) => x.id === id);
    return i >= 0 && debloque(total, i) ? id : defaut;
  };
  return {
    style: STYLES.some((x) => x.id === a.style) ? a.style : "classique",
    dos: ok(DOS, a.dos, "classique"),
    fond: ok(FONDS, a.fond, "noir")
  };
}

function renderProfil() {
  const total = monScore();
  const p = palierDe(total);
  $("me-score").textContent = total.toLocaleString("fr-FR");
  $("me-palier").textContent = p.icone;
  $("profil-icone").textContent = p.icone;
  $("profil-palier").textContent = `Palier ${p.nom} · ${total.toLocaleString("fr-FR")} pts`;
  $("profil-reste").textContent = p.suivant
    ? `Encore ${p.manque} pts pour ${p.suivant.icone} ${p.suivant.nom}`
    : "Palier maximum atteint !";
  $("profil-barre").style.width = `${Math.round(p.progression * 100)}%`;
  const obtenues = medaillesDe(state.stats).filter((m) => m.obtenue);
  $("profil-medailles").replaceChildren(
    ...(obtenues.length
      ? obtenues.map((m) => el("span", { title: m.nom }, m.icone))
      : [el("span", { class: "muted" }, "Gagne une partie pour ta première médaille")])
  );
  // L'apparence peut dépendre du palier (objet débloqué ou non).
  appliquerApparence(verifierApparence(state.apparence));
  if (!$("perso").hidden) renderPerso();
}

function choixBouton({ actif, verrou, titre, sousTitre, apercu, onclick }) {
  return el("button", {
    class: "choix" + (actif ? " actif" : "") + (verrou ? " verrou" : ""),
    disabled: Boolean(verrou), onclick
  }, apercu, el("strong", {}, titre), el("small", {}, verrou ? `🔒 ${verrou}` : sousTitre || ""));
}

function changerApparence(changement) {
  state.apparence = { ...state.apparence, ...changement };
  appliquerApparence(verifierApparence(state.apparence));
  renderPerso();
  if (state.uid) set(ref(db, `users/${state.uid}/apparence`), verifierApparence(state.apparence)).catch(() => {});
}

function renderPerso() {
  const total = monScore();
  const a = verifierApparence(state.apparence);
  const p = palierDe(total);
  $("perso-resume").textContent = `${state.pseudo} · ${p.icone} ${p.nom} · ${total.toLocaleString("fr-FR")} points au total`;
  $("perso-styles").replaceChildren(...STYLES.map((x) => choixBouton({
    actif: a.style === x.id, titre: `${x.icone} ${x.nom}`, sousTitre: x.desc,
    apercu: el("span", { class: `apercu style-${x.id}` }), onclick: () => changerApparence({ style: x.id })
  })));
  $("perso-dos").replaceChildren(...DOS.map((x, i) => choixBouton({
    actif: a.dos === x.id, titre: x.nom, sousTitre: PALIERS[i].icone + " " + PALIERS[i].nom,
    verrou: debloque(total, i) ? null : `Palier ${PALIERS[i].nom}`,
    apercu: el("span", { class: `apercu-dos dos-${x.id}` }), onclick: () => changerApparence({ dos: x.id })
  })));
  $("perso-fonds").replaceChildren(...FONDS.map((x, i) => choixBouton({
    actif: a.fond === x.id, titre: x.nom, sousTitre: PALIERS[i].icone + " " + PALIERS[i].nom,
    verrou: debloque(total, i) ? null : `Palier ${PALIERS[i].nom}`,
    apercu: el("span", { class: `apercu-fond fond-${x.id}` }), onclick: () => changerApparence({ fond: x.id })
  })));
  $("perso-paliers").replaceChildren(...PALIERS.map((x, i) => el("li", { class: i <= p.index ? "atteint" : "" },
    el("span", {}, `${x.icone} ${x.nom}`), el("small", {}, `${x.min} pts · ${DOS[i].nom} + ${FONDS[i].nom}`))));
  $("perso-medailles").replaceChildren(...medaillesDe(state.stats).map((m) => el("li", { class: m.obtenue ? "obtenue" : "" },
    el("span", { class: "icone" }, m.icone), el("span", {}, el("strong", {}, m.nom), el("small", {}, m.desc)))));
  const jeux = (state.stats && state.stats.jeux) || {};
  const lignes = GAMES.filter((g) => jeux[g.id]).map((g) => el("li", {},
    el("span", {}, `${g.emoji} ${g.name}`),
    el("small", {}, `${jeux[g.id].points} pts · ${jeux[g.id].victoires} victoire${jeux[g.id].victoires > 1 ? "s" : ""} · ${jeux[g.id].parties} partie${jeux[g.id].parties > 1 ? "s" : ""}`)));
  $("perso-jeux").replaceChildren(...(lignes.length ? lignes : [el("li", { class: "muted" }, "Pas encore de partie terminée.")]));
}

function openPerso() {
  renderPerso();
  $("perso").hidden = false;
}

// ------------------------------------------------------------
//  Fenêtre « Avec qui veux-tu jouer ? »
// ------------------------------------------------------------
function openPicker(gameId, sessionId = null) {
  state.pickerGameId = gameId;
  state.pickerSessionId = sessionId;
  const game = getGame(gameId);
  $("picker-title").textContent = `${game.emoji} ${game.name}`;
  $("picker-hint").textContent = playersHint(game) + " (toi compris).";
  $("picker-list").replaceChildren();
  renderPicker();
  $("picker").hidden = false;
}

function closePicker() {
  $("picker").hidden = true;
  state.pickerGameId = null;
  state.pickerSessionId = null;
}

// Joueurs qu'on ne propose pas (déjà dans la partie en cours d'invitation).
function alreadyInSession() {
  if (!state.pickerSessionId || !state.session) return new Set();
  return new Set(
    Object.entries(state.session.players || {})
      .filter(([, p]) => p.state === "host" || p.state === "joined" || p.state === "invited")
      .map(([uid]) => uid)
  );
}

function renderPicker() {
  const list = $("picker-list");
  // On garde les cases déjà cochées quand la liste se met à jour.
  const checked = new Set([...list.querySelectorAll("input:checked")].map((i) => i.value));
  const exclude = alreadyInSession();
  const others = Object.entries(state.online)
    .filter(([uid]) => uid !== state.uid && !exclude.has(uid))
    .sort((a, b) => a[1].localeCompare(b[1]));

  list.replaceChildren(
    ...others.map(([uid, pseudo]) =>
      el("li", {},
        el("label", {},
          el("input", { type: "checkbox", value: uid, checked: checked.has(uid), onchange: updatePickerButton }),
          el("span", { class: "dot on" }),
          pseudo
        )
      )
    )
  );
  $("picker-empty").hidden = others.length > 0;
  updatePickerButton();
}

// Nombre de joueurs qu'on peut encore inviter pour ce jeu.
function pickerRoom() {
  const game = getGame(state.pickerGameId);
  const already = state.pickerSessionId ? alreadyInSession().size : 1;
  return game.maxPlayers - already;
}

function updatePickerButton() {
  const n = $("picker-list").querySelectorAll("input:checked").length;
  const room = pickerRoom();
  $("picker-list").querySelectorAll("input:not(:checked)").forEach((i) => (i.disabled = n >= room));
  const button = $("picker-send");
  // Certains jeux se jouent aussi seul (Trace, Autoroute).
  const solo = n === 0 && !state.pickerSessionId && getGame(state.pickerGameId).minPlayers === 1;
  button.disabled = n === 0 && !solo;
  button.textContent = n > 1 ? `Inviter ${n} joueurs` : n === 1 ? "Inviter 1 joueur" : solo ? "Jouer seul" : "Inviter";
}

async function handlePickerSend() {
  const uids = [...$("picker-list").querySelectorAll("input:checked")].map((i) => i.value);
  const button = $("picker-send");
  setBusy(button, true);
  try {
    if (state.pickerSessionId) {
      await inviteMore(state.pickerSessionId, uids);
      closePicker();
    } else {
      const gameId = state.pickerGameId;
      closePicker();
      await createSession(gameId, uids);
    }
  } catch (err) {
    notify(explainError(err), 6000);
  } finally {
    setBusy(button, false);
  }
}

// ------------------------------------------------------------
//  Parties et invitations
// ------------------------------------------------------------
async function createSession(gameId, uids) {
  if (state.sessionId) await leaveSession({ silent: true });

  const sessionRef = push(ref(db, "sessions"));
  const sessionId = sessionRef.key;
  const players = { [state.uid]: { pseudo: state.pseudo, state: "host" } };
  for (const uid of uids) players[uid] = { pseudo: state.online[uid] || "?", state: "invited" };

  await set(sessionRef, {
    gameId,
    hostUid: state.uid,
    hostPseudo: state.pseudo,
    status: "lobby",
    createdAt: serverTimestamp(),
    players
  });
  await sendInvitations(sessionId, gameId, uids);
  enterSession(sessionId);
}

async function inviteMore(sessionId, uids) {
  const changes = {};
  for (const uid of uids) changes[uid] = { pseudo: state.online[uid] || "?", state: "invited" };
  await update(ref(db, `sessions/${sessionId}/players`), changes);
  await sendInvitations(sessionId, state.session.gameId, uids);
  notify(uids.length > 1 ? "Invitations envoyées" : "Invitation envoyée");
}

function sendInvitations(sessionId, gameId, uids) {
  return Promise.all(
    uids.map((uid) =>
      set(ref(db, `invitations/${uid}/${sessionId}`), {
        fromUid: state.uid,
        fromPseudo: state.pseudo,
        gameId,
        createdAt: serverTimestamp()
      })
    )
  );
}

function showInvite(sessionId, invite) {
  if (!invite) return;
  const tooOld = invite.createdAt && Date.now() - invite.createdAt > INVITE_MAX_AGE_MS;
  if (tooOld || sessionId === state.sessionId) {
    remove(ref(db, `invitations/${state.uid}/${sessionId}`)).catch(() => {});
    return;
  }
  removeInviteToast(sessionId);
  const game = getGame(invite.gameId);
  const toast = el("div", { class: "toast" },
    el("p", {}, `${game.emoji} `, el("strong", {}, invite.fromPseudo), ` t'invite à jouer à `, el("strong", {}, game.name)),
    el("div", { class: "toast-actions" },
      el("button", { class: "btn btn-ghost btn-small", onclick: () => declineInvite(sessionId) }, "Refuser"),
      el("button", { class: "btn btn-primary btn-small", onclick: () => acceptInvite(sessionId) }, "Rejoindre")
    )
  );
  toast.dataset.invite = sessionId;
  $("toasts").append(toast);
  if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
}

function removeInviteToast(sessionId) {
  document.querySelectorAll(".toast[data-invite]").forEach((t) => {
    if (t.dataset.invite === sessionId) t.remove();
  });
}

async function acceptInvite(sessionId) {
  removeInviteToast(sessionId);
  try {
    await remove(ref(db, `invitations/${state.uid}/${sessionId}`));
    const snap = await get(ref(db, `sessions/${sessionId}`));
    const session = snap.val();
    if (!session || session.status === "closed") {
      notify("Cette partie n'existe plus.");
      return;
    }
    if (state.sessionId) await leaveSession({ silent: true });
    await update(ref(db, `sessions/${sessionId}/players/${state.uid}`), {
      pseudo: state.pseudo,
      state: "joined",
      joinedAt: serverTimestamp()
    });
    enterSession(sessionId);
  } catch (err) {
    notify(explainError(err), 6000);
  }
}

async function declineInvite(sessionId) {
  removeInviteToast(sessionId);
  try {
    await remove(ref(db, `invitations/${state.uid}/${sessionId}`));
    await update(ref(db, `sessions/${sessionId}/players/${state.uid}`), { state: "declined" });
  } catch (_) { /* la partie a peut-être déjà été fermée */ }
}

// ------------------------------------------------------------
//  Salon d'attente et partie
// ------------------------------------------------------------
function isHost() {
  return state.session && state.session.hostUid === state.uid;
}

function enterSession(sessionId) {
  stopSessionListener();
  state.sessionId = sessionId;
  state.session = null;
  localStorage.setItem("activeSession", sessionId);
  markOnlineInSession(sessionId).catch(() => {});

  state.sessionListener = onValue(ref(db, `sessions/${sessionId}`), (snap) => {
    const session = snap.val();
    if (!session || session.status === "closed") {
      const wasGuest = state.session && state.session.hostUid !== state.uid;
      exitSessionLocally();
      if (wasGuest) notify("Le maître du jeu a fermé la partie.");
      return;
    }
    const me = (session.players || {})[state.uid];
    if (me && me.state === "left") { // on a quitté depuis un autre appareil
      exitSessionLocally();
      return;
    }
    state.session = session;
    if (session.status === "playing") renderGame(session);
    else renderLobby(session);
    if (!$("picker").hidden && state.pickerSessionId) renderPicker();
  });
}

// Indique aux autres si on est là. Si le téléphone se met en veille ou perd
// le réseau, on passe « hors ligne » mais on reste dans la partie.
async function markOnlineInSession(sessionId) {
  const onlineRef = ref(db, `sessions/${sessionId}/players/${state.uid}/online`);
  await onDisconnect(onlineRef).set(false);
  await set(onlineRef, true);
}

function stopSessionListener() {
  if (state.sessionListener) state.sessionListener();
  state.sessionListener = null;
}

// Revient à l'accueil sans rien écrire dans la base.
function exitSessionLocally() {
  stopSessionListener();
  unmountTable();
  localStorage.removeItem("activeSession");
  state.sessionId = null;
  state.session = null;
  if (state.pickerSessionId) closePicker();
  if (state.uid && state.pseudo) showScreen("home");
}

async function leaveSession({ silent = false } = {}) {
  const sessionId = state.sessionId;
  const session = state.session;
  if (!sessionId) return;
  exitSessionLocally();
  if (!session) return;
  try {
    await onDisconnect(ref(db, `sessions/${sessionId}/players/${state.uid}/online`)).cancel();
    if (session.hostUid === state.uid) {
      await update(ref(db, `sessions/${sessionId}`), { status: "closed" });
      // On retire les invitations encore en attente.
      const pending = Object.entries(session.players || {}).filter(([, p]) => p.state === "invited");
      await Promise.all(pending.map(([uid]) => remove(ref(db, `invitations/${uid}/${sessionId}`))));
    } else {
      await update(ref(db, `sessions/${sessionId}/players/${state.uid}`), { state: "left", online: false });
    }
  } catch (err) {
    if (!silent) notify(explainError(err), 6000);
  }
}

const STATE_LABELS = {
  host: "Hôte",
  joined: "A rejoint ✓",
  invited: "En attente…",
  declined: "A refusé",
  left: "Parti"
};

function sortedPlayers(session) {
  const order = { host: 0, joined: 1, invited: 2, declined: 3, left: 4 };
  return Object.entries(session.players || {})
    .sort(([, a], [, b]) => (order[a.state] ?? 9) - (order[b.state] ?? 9));
}

function renderLobby(session) {
  const game = getGame(session.gameId);
  const host = isHost();
  const players = sortedPlayers(session);
  const present = players.filter(([, p]) => p.state === "host" || p.state === "joined").length;
  const waiting = players.filter(([, p]) => p.state === "invited").length;

  $("lobby-title").textContent = `${game.emoji} ${game.name}`;
  $("lobby-subtitle").textContent = (host
    ? (players.length > 1 ? "Tes invitations sont envoyées. Les joueurs apparaissent ici quand ils rejoignent." : "Tu peux lancer la partie seul, ou inviter d'autres joueurs.")
    : `Partie de ${session.hostPseudo} (maître du jeu).`) + " " + playersHint(game) + ".";

  $("lobby-players").replaceChildren(
    ...players.map(([uid, p]) =>
      el("li", {},
        el("span", {}, p.pseudo, uid === state.uid ? el("span", { class: "muted" }, " (toi)") : null,
          p.online === false && (p.state === "host" || p.state === "joined") ? el("span", { class: "muted" }, " · hors ligne") : null),
        el("span", { class: `badge ${p.state}` }, STATE_LABELS[p.state] || p.state)
      )
    )
  );

  $("lobby-invite-more").hidden = !host || present + waiting >= game.maxPlayers;
  $("lobby-start").hidden = !host;
  $("lobby-start").disabled = present < game.minPlayers || present > game.maxPlayers;
  $("lobby-start").textContent = present < game.minPlayers
    ? `En attente de joueurs (${present}/${game.minPlayers})…`
    : present > game.maxPlayers
      ? `Trop de joueurs (${game.maxPlayers} maximum)`
      : `Lancer la partie (${present} joueur${present > 1 ? "s" : ""})`;
  $("lobby-wait").hidden = host;
  $("lobby-wait").textContent = `En attente que ${session.hostPseudo} lance la partie…`
    + (waiting ? ` (${waiting} invitation${waiting > 1 ? "s" : ""} en attente)` : "");

  showScreen("lobby");
}

function handleStart() {
  if (!isHost()) return;
  const reglages = reglagesDe(state.session.gameId);
  if (reglages) ouvrirReglages(reglages);
  else lancer();
}

// Fenêtre des choix de début de partie (taille de la zone, durée…).
function ouvrirReglages(reglages) {
  const present = Object.values(state.session.players || {}).filter((p) => p.state === "host" || p.state === "joined").length;
  $("reglages-titre").textContent = reglages.titre;
  $("reglages-info").textContent = reglages.info;
  $("reglages-champs").replaceChildren(...reglages.champs(present).map((c) => el("label", {}, c.titre,
    el("select", { name: c.nom }, ...c.options.map(([value, texte]) => el("option", { value, selected: value === c.defaut }, texte))))));
  $("reglages").hidden = false;
}

const maPosition = () => new Promise((ok, ko) => {
  const echec = () => ko(new Error("Position introuvable. Active la localisation du téléphone et autorise-la pour ce site, puis réessaie."));
  if (!navigator.geolocation) return echec();
  navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), echec,
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
});

async function validerReglages(e) {
  e.preventDefault();
  const sessionId = state.sessionId;
  const bouton = $("reglages-ok");
  const choix = Object.fromEntries(new FormData(e.target));
  bouton.disabled = true;
  bouton.textContent = "Recherche de ta position…";
  try {
    if (reglagesDe(state.session.gameId).centre) choix.centre = await maPosition();
    // Fenêtre fermée ou salon quitté pendant la recherche : on ne lance rien.
    if ($("reglages").hidden || state.sessionId !== sessionId) return;
    $("reglages").hidden = true;
    await lancer(choix);
  } catch (err) {
    notify(err.message, 6000);
  } finally {
    bouton.disabled = false;
    bouton.textContent = "Lancer";
  }
}

async function lancer(choix) {
  $("lobby-start").disabled = true;
  const sessionId = state.sessionId;
  const players = state.session.players || {};
  try {
    if (hasEngine(state.session.gameId)) await startGame(db, sessionId, state.session, choix);
    else await update(ref(db, `sessions/${sessionId}`), { status: "playing" });
    // Les invitations non acceptées n'ont plus de sens.
    const pending = Object.entries(players).filter(([, p]) => p.state === "invited");
    await Promise.all(pending.map(([uid]) => remove(ref(db, `invitations/${uid}/${sessionId}`))));
  } catch (err) {
    $("lobby-start").disabled = false;
    notify(explainError(err), 6000);
  }
}

function renderGame(session) {
  const game = getGame(session.gameId);
  $("game-title").textContent = `${game.emoji} ${game.name}`;
  const playable = hasEngine(session.gameId);
  $("game-placeholder").hidden = playable;
  $("game-table").hidden = !playable;
  if (playable) {
    if (!state.table) {
      state.table = mountTable({
        db, sessionId: state.sessionId, uid: state.uid, isHost: isHost(),
        root: $("game-table"), notify
      });
    }
    state.table.update(session);
  } else {
    $("game-emoji").textContent = game.emoji;
    $("game-players").replaceChildren(
      ...sortedPlayers(session)
        .filter(([, p]) => p.state === "host" || p.state === "joined")
        .map(([uid, p]) => el("span", {}, p.pseudo + (uid === state.uid ? " (toi)" : "")))
    );
  }
  showScreen("game");
}

function unmountTable() {
  if (state.table) state.table.unmount();
  state.table = null;
}

// ------------------------------------------------------------
//  Boutons
// ------------------------------------------------------------
function bindUi() {
  $("login-form").addEventListener("submit", handleLogin);
  $("profil-btn").addEventListener("click", openPerso);
  $("perso-btn").addEventListener("click", openPerso);
  $("perso-fermer").addEventListener("click", () => ($("perso").hidden = true));
  $("perso").addEventListener("click", (e) => { if (e.target === $("perso")) $("perso").hidden = true; });
  $("logout-btn").addEventListener("click", handleLogout);
  $("rename-btn").addEventListener("click", () => {
    state.renaming = true;
    openLogin();
  });
  $("login-cancel").addEventListener("click", () => {
    state.renaming = false;
    showScreen("home");
  });

  $("picker-cancel").addEventListener("click", closePicker);
  $("picker-send").addEventListener("click", handlePickerSend);
  $("picker").addEventListener("click", (e) => { if (e.target === $("picker")) closePicker(); });

  $("lobby-leave").addEventListener("click", () => leaveSession());
  $("game-leave").addEventListener("click", () => {
    const message = isHost()
      ? "Quitter ? La partie s'arrêtera pour tout le monde."
      : "Quitter la partie en cours ?";
    if (confirm(message)) leaveSession();
  });
  $("lobby-start").addEventListener("click", handleStart);
  $("reglages-form").addEventListener("submit", validerReglages);
  $("reglages-annuler").addEventListener("click", () => ($("reglages").hidden = true));
  $("lobby-invite-more").addEventListener("click", () => {
    if (state.session) openPicker(state.session.gameId, state.sessionId);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("picker").hidden) closePicker();
  });
}
