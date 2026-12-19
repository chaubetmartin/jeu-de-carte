// ============================================================
//  TRACE (5 cases) et AUTOROUTE (10 cases), chacun son tour
//  - Première carte du joueur : il annonce « rouge » ou « noir », une seule fois.
//    Juste ou non, elle est posée sur la case 1.
//  - Case suivante encore vide : « plus » ou « moins » que la carte d'avant.
//    Juste, la carte tirée s'y pose. Raté, elle recouvre la carte d'avant.
//  - Après une erreur, les cartes restent et il repart de la case 1 :
//    « plus » ou « moins » que chaque carte déjà posée, dans l'ordre. La carte
//    tirée recouvre celle à laquelle on la compare, que ce soit juste ou raté.
//  - Même valeur : c'est raté. L'as est la carte la plus forte.
//  - Quand il passe la dernière case, c'est au joueur suivant.
// ============================================================

import { DECK_52, shuffle, rankOf, suitOf, isRed, RANK_LABEL, SUIT_SYMBOL, SUIT_NAME } from "../cards.js";
import { h, coup, blocRegles, piedFin } from "../rendu.js";

const ORDRE = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const valeur = (carte) => ORDRE.indexOf(rankOf(carte));
const NOMS = { J: "valet", Q: "dame", K: "roi", A: "as" };
const nomCarte = (c) => `${NOMS[rankOf(c)] || rankOf(c)} de ${SUIT_NAME[suitOf(c)].toLowerCase()}`;

const reglesPour = (longueur) => [
  "Chacun joue seul, à son tour. Les autres regardent.",
  "Pour ta toute première carte, annonce rouge ou noir. Tu ne le dis qu'une seule fois.",
  "Ensuite, annonce si la prochaine carte sera plus ou moins forte que la précédente. L'as est la plus forte, et une carte de même valeur compte comme une erreur.",
  "Si tu te trompes, la carte tirée recouvre celle que tu devais battre, et tu repars de la case 1.",
  "Tu repasses alors chaque carte déjà posée dans l'ordre, en plus ou moins. La carte tirée la recouvre.",
  `Quand tu passes la ${longueur}e case, tu as réussi : au joueur suivant.`
];

// Case de la carte à comparer (null avant la toute première carte).
const repereDe = (st) => (st.trace.length ? Math.min(st.position, st.trace.length - 1) : null);
const prochain = (st) => st.ordre.find((u) => u !== st.actif && !st.finis.includes(u)) || null;

function auSuivant(st) {
  st.actif = st.ordre.find((u) => !st.finis.includes(u)) || null;
  st.phase = st.actif ? "play" : "over";
  st.trace = []; // carte visible sur chaque case
  st.position = 0; // cases passées depuis la dernière erreur
  st.reussies = 0; // cases passées juste avant la dernière erreur
  st.derniere = null;
  st.annonce = null;
  st.juste = null;
  if (st.actif && !st.rates[st.actif]) st.rates[st.actif] = 0;
}

function retourner(st, annonce, longueur) {
  if (!st.paquet.length) st.paquet = shuffle(DECK_52().filter((c) => !st.trace.includes(c)));
  const carte = st.paquet.pop();
  const repere = repereDe(st);
  let juste;
  if (repere === null) {
    juste = isRed(carte) === (annonce === "rouge");
  } else {
    const ecart = valeur(carte) - valeur(st.trace[repere]);
    juste = annonce === "plus" ? ecart > 0 : ecart < 0;
  }
  st.tour += 1;
  st.derniere = carte;
  st.annonce = annonce;
  st.juste = juste;
  if (repere === null || (juste && st.position === st.trace.length)) st.trace.push(carte); // case encore vide
  else st.trace[repere] = carte;
  if (!juste) {
    st.rates[st.actif] += 1;
    st.reussies = st.position;
    st.position = 0;
    return;
  }
  st.position += 1;
  if (st.position === longueur) st.phase = "reussi";
}

function creerJeu(id, longueur) {
  const regles = reglesPour(longueur);
  const creer = (players, tour = 0) => {
    const st = {
      kind: id, players, host: players[0].uid, ordre: players.map((p) => p.uid), paquet: [],
      rates: {}, finis: [], tour, seq: 0, flash: null
    };
    auSuivant(st);
    return st;
  };
  return {
    id,
    minPlayers: 2,
    maxPlayers: 16,

    create: (players) => creer(players),
    again: (st, players) => creer(players, st.tour + 1),

    move(st, uid, m) {
      if (m.tour !== st.tour) return { ok: true }; // double appui : la carte est déjà tombée
      if (m.type === "annoncer") {
        if (st.phase !== "play" || uid !== st.actif) return { error: "Ce n'est pas ton tour" };
        const choix = st.trace.length ? ["plus", "moins"] : ["rouge", "noir"];
        if (!choix.includes(m.annonce)) return { error: "Annonce impossible" };
        retourner(st, m.annonce, longueur);
        return { ok: true };
      }
      if (m.type === "suivant") {
        if (st.phase !== "reussi") return { error: "Ce n'est pas encore fini" };
        if (uid !== st.actif && uid !== st.host) return { error: "C'est au joueur de passer la main" };
        st.finis.push(st.actif);
      } else if (m.type === "reporter") {
        if (uid !== st.host || st.phase !== "play") return { error: "Seul le maître du jeu peut faire ça" };
        st.ordre = [...st.ordre.filter((u) => u !== st.actif), st.actif]; // il rejouera en dernier
      } else {
        return { error: "Action inconnue" };
      }
      st.tour += 1;
      auSuivant(st);
      return { ok: true };
    },

    advance() {},

    playerLeft(st, uid) {
      st.players = st.players.filter((p) => p.uid !== uid);
      st.ordre = st.ordre.filter((u) => u !== uid);
      st.finis = st.finis.filter((u) => u !== uid);
      if (uid === st.actif) {
        st.tour += 1;
        auSuivant(st);
      }
    },

    view(st) {
      return {
        kind: id, players: st.players, host: st.host, phase: st.phase, tour: st.tour, actif: st.actif,
        suivant: prochain(st), trace: st.trace, position: st.position, repere: repereDe(st),
        derniere: st.derniere, annonce: st.annonce, juste: st.juste, reussies: st.reussies,
        rates: st.rates, finis: st.finis, flash: st.flash
      };
    },

    hands: () => null, // rien de secret : tout le monde voit les cartes tirées

    monTour: (view, me) => view.phase === "play" && view.actif === me,

    html: (view, me, hand, ui) => (view.phase === "over" ? fin(view, ui) : tour(view, me, ui, longueur, regles))
  };
}

export const trace = creerJeu("trace", 5);
export const autoroute = creerJeu("autoroute", 10);

// ----- Écrans -----
// \uFE0E demande le symbole simple : sans lui, les téléphones affichent un emoji.
const carteHtml = (c, cle = "") => h`
  <span class="jx-carte ${isRed(c) ? "rouge" : ""}" data-cle="${cle}" role="img" aria-label="${nomCarte(c)}"><b>${RANK_LABEL[rankOf(c)] || rankOf(c)}</b><i>${SUIT_SYMBOL[suitOf(c)]}\uFE0E</i></span>`;
const BOUTONS = { rouge: "♥\uFE0E Rouge", noir: "♠\uFE0E Noir", plus: "▲ Plus", moins: "▼ Moins" };
const nomDe = (view, uid) => (view.players.find((p) => p.uid === uid) || {}).pseudo || "Quelqu'un";
const erreurs = (n) => (n ? `${n} erreur${n > 1 ? "s" : ""}` : "sans faute");

function tour(view, me, ui, longueur, regles) {
  const moi = view.actif === me;
  const rate = view.juste === false;
  const verdict = !view.derniere ? "Rouge ou noir ?"
    : view.phase === "reussi" ? (longueur === 10 ? "Autoroute réussie !" : "Trace réussie !")
    : rate ? `Raté à la case ${view.reussies + 1}`
    : view.position === longueur - 1 ? "Juste ! Plus qu'une." : "Juste !";
  const detail = !view.derniere ? "" : rate
    ? `Annonce : ${view.annonce}. ${view.reussies || "Aucune"} carte${view.reussies > 1 ? "s réussies" : " réussie"}, on repart de la case 1.`
    : `Annonce : ${view.annonce}.`;
  const classe = (c, i) => (view.phase !== "play" || !c ? "" : i === view.repere ? "repere" : i >= view.position ? "a-refaire" : "");
  return h`
    <div class="jx-corps jx-trace ${longueur > 5 ? "longue" : ""}">
      <div><h2>${moi ? "À toi de jouer" : `${nomDe(view, view.actif)} joue`}</h2>
        <p class="muted">${erreurs(view.rates[view.actif])}${view.suivant ? `, puis ${view.suivant === me ? "ce sera à toi" : nomDe(view, view.suivant)}` : ""}</p></div>
      <ol class="jx-file" aria-label="Cases passées : ${view.position} sur ${longueur}">${Array.from({ length: longueur }, (_, i) => h`
        <li class="${classe(view.trace[i], i)}">${view.trace[i] ? carteHtml(view.trace[i]) : h`<span class="jx-vide">${i + 1}</span>`}</li>`)}</ol>
      <div class="jx-table ${view.derniere ? (rate ? "rate" : "juste") : ""}">
        <div class="jx-tirage">
          ${view.derniere ? carteHtml(view.derniere, view.tour) : h`<span class="jx-carte dos" data-cle="dos"></span>`}
          ${rate ? h`<strong class="jx-numero" data-cle="${view.tour}" aria-hidden="true">${view.reussies + 1}</strong>` : ""}
        </div>
        <p class="jx-verdict" aria-live="polite">${verdict}<small>${detail}</small></p>
      </div>
      ${view.derniere ? "" : blocRegles(regles)}
    </div>
    <div class="jx-pied">${pied(view, moi, ui)}</div>`;
}

function pied(view, moi, ui) {
  if (view.phase === "reussi") return moi || ui.hote
    ? h`<button class="btn btn-primary btn-block" ${coup({ type: "suivant", tour: view.tour })}>${view.suivant ? `Au tour de ${nomDe(view, view.suivant)}` : "Voir les résultats"}</button>`
    : h`<p class="muted">${nomDe(view, view.actif)} passe la main.</p>`;
  const reporter = ui.hote && view.suivant
    ? h`<button class="btn btn-ghost btn-small" ${coup({ type: "reporter", tour: view.tour })}>Faire passer ${moi ? "mon tour" : nomDe(view, view.actif)} en dernier</button>` : "";
  if (!moi) return h`<p class="muted">Regarde bien, et fais-lui perdre ses moyens.</p>${reporter}`;
  return h`
    <div class="jx-annonces">${(view.trace.length ? ["moins", "plus"] : ["rouge", "noir"]).map((a) => h`
      <button class="jx-annonce ${a}" ${coup({ type: "annoncer", annonce: a, tour: view.tour })}>${BOUTONS[a]}${view.trace.length ? h`<small>que ${nomCarte(view.trace[view.repere])}</small>` : ""}</button>`)}</div>${reporter}`;
}

function fin(view, ui) {
  const rang = [...view.finis].sort((a, b) => view.rates[a] - view.rates[b]);
  return h`
    <div class="jx-corps">
      <section class="jx-question"><h2>${rang.length > 1 ? "Tout le monde est passé !" : "Partie terminée !"}</h2></section>
      <ol class="jx-tableau">${rang.map((u) => h`<li><span>${nomDe(view, u)}</span><strong>${erreurs(view.rates[u])}</strong></li>`)}</ol>
    </div>
    <div class="jx-pied">${piedFin(ui.hote)}</div>`;
}
