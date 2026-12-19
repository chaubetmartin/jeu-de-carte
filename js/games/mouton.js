// ============================================================
//  MOUTON MOUTON (3 à 16 joueurs)
//  - Tout le monde répond en secret à la même question.
//  - Le plus gros groupe de réponses identiques marque 1 point par joueur.
//    Égalité entre plusieurs groupes : personne ne marque.
//  - Si un seul joueur a une réponse unique, il reçoit le mouton noir et le garde
//    jusqu'à ce qu'un autre l'attrape. Avec le mouton noir, impossible de gagner.
//  - Premier à OBJECTIF points.
//  - Le maître du jeu regroupe les réponses qui veulent dire la même chose.
// ============================================================

import { QUESTIONS } from "../contenu/questions.js";
import { normaliser, piocher } from "../mots.js";
import { h, coup, blocRegles, piedFin } from "../rendu.js";

const OBJECTIF = 8;
const REGLES = [
  "Tout le monde répond en secret à la même question.",
  "Le plus gros groupe de réponses identiques marque 1 point chacun. En cas d'égalité, personne ne marque.",
  "Si tu es le seul à avoir une réponse unique, tu récupères le mouton noir. Tu le gardes jusqu'à ce qu'un autre l'attrape.",
  `Premier à ${OBJECTIF} points. Impossible de gagner avec le mouton noir.`
];
const TROP_TARD = { error: "Trop tard, la partie a avancé" };
// Actions du maître du jeu, et la phase où elles sont permises.
const PHASE_ATTENDUE = {
  reveler: "reponse", passer: "reponse",
  fusionner: "revelation", separer: "revelation", valider: "revelation",
  suivante: "scores"
};

function nouvelleQuestion(st) {
  const { tirage, dejaVu } = piocher(QUESTIONS, 1, st.dejaVu);
  st.dejaVu = dejaVu;
  st.question = tirage[0];
  st.tour += 1;
  st.reponses = {};
  st.groupes = [];
  st.marquent = [];
  st.phase = "reponse";
}

function trier(st) {
  st.groupes.sort((a, b) => b.joueurs.length - a.joueurs.length);
}

// Met ensemble les réponses identiques, aux accents et pluriels près.
function regrouper(st) {
  const parCle = new Map();
  for (const { uid } of st.players) {
    const texte = st.reponses[uid];
    if (!texte) continue;
    const cle = normaliser(texte);
    if (!parCle.has(cle)) parCle.set(cle, { cle, texte, joueurs: [] });
    parCle.get(cle).joueurs.push(uid);
  }
  st.groupes = [...parCle.values()];
  trier(st);
  st.phase = "revelation";
}

function revelerSiComplet(st) {
  if (st.players.length >= 2 && st.players.every((p) => st.reponses[p.uid])) regrouper(st);
}

function compter(st) {
  const tailles = st.groupes.map((g) => g.joueurs.length);
  const max = Math.max(0, ...tailles);
  const combien = (n) => tailles.filter((t) => t === n).length;
  st.marquent = max >= 2 && combien(max) === 1 ? [...st.groupes[0].joueurs] : [];
  for (const uid of st.marquent) st.scores[uid] = (st.scores[uid] || 0) + 1;
  if (max >= 2 && combien(1) === 1) st.noir = st.groupes[st.groupes.length - 1].joueurs[0];

  const prets = st.players.map((p) => p.uid).filter((u) => (st.scores[u] || 0) >= OBJECTIF && u !== st.noir);
  const meilleur = Math.max(0, ...prets.map((u) => st.scores[u]));
  st.gagnants = prets.filter((u) => st.scores[u] === meilleur);
  st.phase = prets.length ? "over" : "scores";
}

function creer(players, dejaVu = [], tour = 0) {
  const st = {
    kind: "mouton", players, host: players[0].uid, dejaVu, tour, manche: 1, scores: {}, noir: null,
    gagnants: [], envois: {}, seq: 0, flash: null, aborted: false
  };
  nouvelleQuestion(st);
  return st;
}

export default {
  id: "mouton",
  minPlayers: 3,
  maxPlayers: 16,

  create: (players) => creer(players),
  again: (st, players) => creer(players, st.dejaVu, st.tour),

  move(st, uid, m) {
    if (!st.players.some((p) => p.uid === uid)) return { error: "Tu ne joues pas dans cette partie" };
    if (m.type === "repondre") {
      if (st.phase !== "reponse" || m.tour !== st.tour) return TROP_TARD;
      const texte = String(m.texte || "").trim().replace(/\s+/g, " ").slice(0, 40);
      if (!normaliser(texte)) return { error: "Écris une réponse" };
      st.reponses[uid] = texte;
      st.envois[uid] = (st.envois[uid] || 0) + 1;
      revelerSiComplet(st);
      return { ok: true };
    }

    if (uid !== st.host) return { error: "C'est le maître du jeu qui s'en occupe" };
    if (!PHASE_ATTENDUE[m.type]) return { error: "Action inconnue" };
    if (m.tour !== st.tour || st.phase !== PHASE_ATTENDUE[m.type]) return TROP_TARD;
    if (m.type === "reveler") {
      if (Object.keys(st.reponses).length < 2) return { error: "Il faut au moins 2 réponses" };
      regrouper(st);
    } else if (m.type === "passer") {
      nouvelleQuestion(st);
    } else if (m.type === "fusionner") {
      const a = st.groupes.find((g) => g.cle === m.a), b = st.groupes.find((g) => g.cle === m.b);
      if (!a || !b || a === b) return { error: "Choisis deux réponses différentes" };
      a.joueurs.push(...b.joueurs);
      st.groupes = st.groupes.filter((g) => g !== b);
      trier(st);
    } else if (m.type === "separer") {
      regrouper(st);
    } else if (m.type === "valider") {
      compter(st);
    } else {
      nouvelleQuestion(st);
      st.manche += 1;
    }
    return { ok: true };
  },

  advance() {},

  playerLeft(st, uid) {
    const sans = (liste) => liste.filter((u) => u !== uid);
    st.players = st.players.filter((p) => p.uid !== uid);
    delete st.reponses[uid];
    delete st.scores[uid];
    if (st.noir === uid) st.noir = null;
    st.groupes = st.groupes.map((g) => ({ ...g, joueurs: sans(g.joueurs) })).filter((g) => g.joueurs.length);
    trier(st);
    st.marquent = sans(st.marquent);
    st.gagnants = sans(st.gagnants);
    if (st.phase === "over") return;
    if (st.players.length < 2) {
      st.phase = "over";
      st.aborted = true;
    } else if (st.phase === "reponse") revelerSiComplet(st);
  },

  // Les réponses des autres ne partent qu'une fois révélées.
  view(st) {
    return {
      kind: "mouton", players: st.players, host: st.host, phase: st.phase, tour: st.tour, manche: st.manche,
      question: st.question, ontRepondu: Object.keys(st.reponses), groupes: st.groupes, marquent: st.marquent,
      scores: st.scores, noir: st.noir, gagnants: st.gagnants, flash: st.flash, aborted: st.aborted
    };
  },

  hands(st) {
    return Object.fromEntries(st.players.map(({ uid }) =>
      [uid, { tour: st.tour, texte: st.reponses[uid] || null, envois: st.envois[uid] || 0 }]));
  },

  monTour: (view, me) => view.phase === "reponse" && !view.ontRepondu.includes(me),

  html: (view, me, hand, ui) => ({ reponse, revelation, scores, over: fin })[view.phase](view, hand, ui)
};

// ----- Écrans -----
const nomDe = (view, uid) => (view.players.find((p) => p.uid === uid) || {}).pseudo || "Quelqu'un";
const score = (view, uid) => view.scores[uid] || 0;
const question = (view) => h`
  <section class="jx-question"><p>Question ${view.manche}</p><h2>${view.question}</h2></section>`;

function reponse(view, hand, ui) {
  const mienne = hand && hand.tour === view.tour ? hand.texte : null;
  const champ = `jx-reponse-${view.tour}-${hand ? hand.envois : 0}`;
  return h`
    <div class="jx-corps">
      ${question(view)}
      <form ${coup({ type: "repondre", tour: view.tour })} autocomplete="off">
        <label for="${champ}">${mienne ? "Changer ma réponse" : "Que va répondre le troupeau ?"}</label>
        <input id="${champ}" type="text" name="texte" maxlength="40" required enterkeyhint="send" />
        <button class="btn btn-primary btn-block">${mienne ? "Changer" : "Répondre"}</button>
      </form>
      ${mienne ? h`<p class="center">Ta réponse : <strong>${mienne}</strong></p>` : ""}
      <h3>Ont répondu : ${view.ontRepondu.length} sur ${view.players.length}</h3>
      <ul class="jx-jetons">${view.players.map((p) => h`
        <li class="${view.ontRepondu.includes(p.uid) ? "fait" : ""}">${p.pseudo}${view.ontRepondu.includes(p.uid) ? " ✓" : ""}</li>`)}</ul>
      ${blocRegles(REGLES)}
    </div>
    ${ui.hote ? h`<div class="jx-pied">
      ${view.ontRepondu.length >= 2 ? h`<button class="btn btn-ghost btn-block" ${coup({ type: "reveler", tour: view.tour })}>Révéler sans attendre</button>` : ""}
      <button class="btn btn-ghost btn-block" ${coup({ type: "passer", tour: view.tour })}>Passer cette question</button></div>` : ""}`;
}

const contenuGroupe = (view, g) => h`
  <span class="texte">${g.texte}</span>
  <span class="noms">${g.joueurs.map((u) => nomDe(view, u)).join(", ")}</span>
  <span class="nombre">${view.marquent.includes(g.joueurs[0]) ? "+1" : g.joueurs.length}</span>`;

function revelation(view, hand, ui) {
  const choisi = view.groupes.find((g) => g.cle === ui.choix);
  const ligne = (g) => {
    if (!ui.hote) return h`<div class="jx-groupe">${contenuGroupe(view, g)}</div>`;
    if (choisi && choisi !== g)
      return h`<button class="jx-groupe" ${coup({ type: "fusionner", tour: view.tour, a: choisi.cle, b: g.cle })}>${contenuGroupe(view, g)}</button>`;
    return h`<button class="jx-groupe ${choisi ? "choisi" : ""}" data-choix="${g.cle}" aria-pressed="${String(!!choisi)}">${contenuGroupe(view, g)}</button>`;
  };
  return h`
    <div class="jx-corps">
      ${question(view)}
      <p class="muted">${!ui.hote ? `${nomDe(view, view.host)} regroupe les réponses qui veulent dire la même chose.`
        : choisi ? `Touche la réponse à regrouper avec « ${choisi.texte} ».`
        : "Deux réponses veulent dire la même chose ? Touche l'une puis l'autre."}</p>
      <ul class="jx-groupes">${view.groupes.map((g) => h`<li>${ligne(g)}</li>`)}</ul>
    </div>
    ${ui.hote ? h`<div class="jx-pied">
      <button class="btn btn-primary btn-block" ${coup({ type: "valider", tour: view.tour })}>Compter les points</button>
      <button class="btn btn-ghost btn-block" ${coup({ type: "separer", tour: view.tour })}>Annuler mes regroupements</button></div>` : ""}`;
}

function tableau(view) {
  const rang = [...view.players].sort((a, b) => score(view, b.uid) - score(view, a.uid));
  return h`<ol class="jx-tableau">${rang.map((p) => h`
    <li><span>${p.pseudo}${view.noir === p.uid ? h` <small>🐑 mouton noir</small>` : ""}</span><strong>${score(view, p.uid)}</strong></li>`)}</ol>`;
}

function scores(view, hand, ui) {
  return h`
    <div class="jx-corps">
      ${question(view)}
      ${view.marquent.length ? "" : h`<p class="muted">Pas de majorité : personne ne marque.</p>`}
      <ul class="jx-groupes">${view.groupes.map((g) => h`
        <li><div class="jx-groupe ${view.marquent.includes(g.joueurs[0]) ? "choisi" : ""}">${contenuGroupe(view, g)}</div></li>`)}</ul>
      <h3>Scores, premier à ${OBJECTIF}</h3>
      ${tableau(view)}
    </div>
    <div class="jx-pied">${ui.hote
      ? h`<button class="btn btn-primary btn-block" ${coup({ type: "suivante", tour: view.tour })}>Question suivante</button>`
      : h`<p class="muted">${nomDe(view, view.host)} passe à la suite.</p>`}</div>`;
}

function fin(view, hand, ui) {
  const noms = view.gagnants.map((u) => nomDe(view, u));
  return h`
    <div class="jx-corps">
      <section class="jx-question"><h2>${view.aborted || !noms.length ? "Partie arrêtée"
        : `${noms.join(" et ")} ${noms.length > 1 ? "mènent" : "mène"} le troupeau ! 🏆`}</h2></section>
      ${tableau(view)}
    </div>
    <div class="jx-pied">${piedFin(ui.hote)}</div>`;
}
