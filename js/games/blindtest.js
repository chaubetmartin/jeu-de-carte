// ============================================================
//  BLIND TEST (3 à 16 joueurs)
//  - Chacun est DJ à son tour. Il lance un de ses titres likés, en lecture
//    aléatoire, depuis SA propre appli de musique (Spotify, Deezer…).
//  - Les autres buzzent. Le premier arrivé répond à voix haute, le DJ juge.
//  - 1 point pour le titre, 1 point pour l'artiste. Une mauvaise réponse
//    bloque le joueur jusqu'au morceau suivant.
//
//  L'appli ne se connecte à aucun service de musique, et c'est voulu : Spotify
//  interdit les blind tests faits avec son API, et Deezer exige un accord.
// ============================================================

import { shuffle } from "../cards.js";
import { h, coup, blocRegles, piedFin } from "../rendu.js";

const PASSAGES = [1, 2, 3]; // morceaux par DJ
const REGLES = [
  "Chacun est DJ à son tour, dans un ordre tiré au sort.",
  "Le DJ ouvre ses titres likés dans son appli de musique, en lecture aléatoire, et lance un morceau sans montrer son écran.",
  "Les autres buzzent. Le plus rapide répond à voix haute et le DJ met en pause.",
  "Le DJ juge : 1 point pour le titre, 1 point pour l'artiste. S'il en manque un, la musique reprend.",
  "Une mauvaise réponse te bloque jusqu'au morceau suivant.",
  "Quand tout le monde a été DJ, celui qui a le plus de points gagne."
];

const joueursDe = (st) => st.players.filter((p) => p.uid !== st.dj).map((p) => p.uid);

function changerPhase(st, phase) {
  st.phase = phase;
  st.tour += 1; // périme les appuis en retard
}

// Prépare le morceau suivant, ou termine la partie.
function morceauSuivant(st) {
  st.dj = st.file.shift() || null;
  st.buzz = null;
  st.bloques = [];
  st.trouve = { titre: null, artiste: null };
  if (st.dj) st.morceau += 1;
  changerPhase(st, st.dj ? "pret" : "over");
}

// Après une réponse : on continue s'il reste quelque chose à trouver et quelqu'un pour jouer.
function reprendre(st) {
  st.buzz = null;
  const fini = st.trouve.titre && st.trouve.artiste;
  const libres = joueursDe(st).some((u) => !st.bloques.includes(u));
  changerPhase(st, fini || !libres ? "bilan" : "ecoute");
}

// Chaque action renvoie un message d'erreur, ou rien si tout va bien.
// Un appui en retard (m.tour périmé) est ignoré sans message.
const ACTIONS = {
  regler(st, uid, m) {
    if (st.phase !== "reglage") return;
    if (uid !== st.host) return "C'est le maître du jeu qui choisit";
    const passages = Number(m.passages);
    if (!PASSAGES.includes(passages)) return "Choisis un nombre de morceaux";
    const ordre = shuffle(st.players.map((p) => p.uid));
    st.file = Array(passages).fill(ordre).flat();
    st.total = st.file.length;
    morceauSuivant(st);
  },

  lancer(st, uid) {
    if (st.phase !== "pret") return;
    if (uid !== st.dj) return "C'est le DJ qui lance la musique";
    changerPhase(st, "ecoute");
  },

  buzzer(st, uid) {
    if (st.phase !== "ecoute") return;
    if (uid === st.dj) return "Le DJ ne joue pas";
    if (st.bloques.includes(uid)) return "Tu es bloqué jusqu'au morceau suivant";
    st.buzz = uid;
    changerPhase(st, "reponse");
  },

  juger(st, uid, m) {
    if (st.phase !== "reponse") return;
    if (uid !== st.dj) return "C'est le DJ qui juge";
    const justes = { titre: ["titre"], artiste: ["artiste"], deux: ["titre", "artiste"], faux: [] }[m.verdict];
    if (!justes || justes.some((quoi) => st.trouve[quoi])) return "Réponse déjà trouvée";
    for (const quoi of justes) {
      st.trouve[quoi] = st.buzz;
      st.scores[st.buzz] = (st.scores[st.buzz] || 0) + 1;
    }
    if (!justes.length) st.bloques.push(st.buzz);
    reprendre(st);
  },

  // Personne ne trouve : on passe au bilan du morceau.
  abandonner(st, uid) {
    if (st.phase !== "ecoute") return;
    if (uid !== st.dj) return "C'est le DJ qui décide";
    changerPhase(st, "bilan");
  },

  suivant(st, uid) {
    if (st.phase !== "bilan") return;
    if (uid !== st.dj && uid !== st.host) return "C'est le DJ qui passe à la suite";
    morceauSuivant(st);
  },

  // Le DJ ne répond plus : le maître du jeu passe au suivant.
  changer_dj(st, uid) {
    if (uid !== st.host) return "Seul le maître du jeu peut faire ça";
    if (["pret", "ecoute", "reponse"].includes(st.phase)) morceauSuivant(st);
  }
};

function creer(players, tour = 0) {
  return {
    kind: "blindtest", players, host: players[0].uid, phase: "reglage", tour,
    file: [], // prochains DJ
    total: 0, morceau: 0, dj: null, buzz: null, bloques: [], trouve: { titre: null, artiste: null },
    scores: {}, seq: 0, flash: null, aborted: false
  };
}

export default {
  id: "blindtest",
  minPlayers: 3,
  maxPlayers: 16,

  create: (players) => creer(players),
  again: (st, players) => creer(players, st.tour + 1),

  move(st, uid, m) {
    if (!st.players.some((p) => p.uid === uid)) return { error: "Tu ne joues pas dans cette partie" };
    if (!Object.hasOwn(ACTIONS, m.type)) return { error: "Action inconnue" };
    if (m.tour !== st.tour) return { ok: true };
    const error = ACTIONS[m.type](st, uid, m);
    return error ? { error } : { ok: true };
  },

  advance() {},

  playerLeft(st, uid) {
    st.players = st.players.filter((p) => p.uid !== uid);
    const avant = st.file.length;
    st.file = st.file.filter((u) => u !== uid);
    st.total -= avant - st.file.length;
    st.bloques = st.bloques.filter((u) => u !== uid);
    delete st.scores[uid];
    if (st.phase === "over") return;
    if (st.players.length < 2) {
      st.aborted = true;
      changerPhase(st, "over");
    } else if (st.phase !== "reglage" && uid === st.dj) {
      if (st.phase !== "bilan") { // son morceau n'a pas été joué jusqu'au bout
        st.total -= 1;
        st.morceau -= 1;
      }
      morceauSuivant(st);
    } else if (uid === st.buzz || (st.phase === "ecoute" && joueursDe(st).every((u) => st.bloques.includes(u)))) {
      reprendre(st);
    }
  },

  view(st) {
    return {
      kind: "blindtest", players: st.players, host: st.host, phase: st.phase, tour: st.tour,
      morceau: st.morceau, total: st.total, dj: st.dj, prochain: st.file[0] || null, buzz: st.buzz,
      bloques: st.bloques, trouve: st.trouve, scores: st.scores, aborted: st.aborted, flash: st.flash
    };
  },

  hands: () => null,

  monTour: (view, me) => (view.phase === "pret" && view.dj === me)
    || (view.phase === "reponse" && (view.dj === me || view.buzz === me)),

  html(view, me, hand, ui) {
    if (view.phase === "reglage") return reglage(view, ui);
    if (view.phase === "over") return fin(view, ui);
    return manche(view, me, ui);
  }
};

// ----- Écrans -----
const nomDe = (view, uid) => (view.players.find((p) => p.uid === uid) || {}).pseudo || "Un joueur";
const bouton = (view, texte, type, genre = "btn-primary btn-block", plus = {}) =>
  h`<button class="btn ${genre}" ${coup({ type, tour: view.tour, ...plus })}>${texte}</button>`;

function reglage(view, ui) {
  return h`
    <div class="jx-corps">
      <h2>Blind test</h2>
      <p class="muted">La musique sort du téléphone du DJ, avec sa propre appli : Spotify, Deezer ou autre. Montez le son, ou prenez une petite enceinte.</p>
      ${ui.hote ? h`
        <form id="jx-reglage" ${coup({ type: "regler", tour: view.tour })}>
          <h3>Combien de morceaux par DJ ?</h3>
          ${PASSAGES.map((n) => h`
            <label class="jx-option"><input type="radio" name="passages" value="${n}" ${n === 2 ? h`checked` : ""} /> ${n} par DJ, ${n * view.players.length} en tout</label>`)}
        </form>` : ""}
      ${blocRegles(REGLES)}
    </div>
    <div class="jx-pied">${ui.hote
      ? h`<button class="btn btn-primary btn-block" form="jx-reglage">C'est parti</button>`
      : h`<p class="muted">${nomDe(view, view.host)} choisit le nombre de morceaux.</p>`}</div>`;
}

function tableau(view) {
  const score = (p) => view.scores[p.uid] || 0;
  const etat = (p) => (p.uid === view.dj ? "🎧 DJ" : view.bloques.includes(p.uid) ? "bloqué" : "");
  return h`<ol class="jx-tableau">${[...view.players].sort((a, b) => score(b) - score(a)).map((p) => h`
    <li><span>${p.pseudo} <small>${etat(p)}</small></span><strong>${score(p)}</strong></li>`)}</ol>`;
}

// Ce qui a été trouvé sur ce morceau, et par qui.
const trouvailles = (view) => h`
  <ul class="jx-trouve">${[["titre", "Titre"], ["artiste", "Artiste"]].map(([cle, nom]) => h`
    <li class="${view.trouve[cle] ? "fait" : ""}">${nom}<strong>${view.trouve[cle] ? nomDe(view, view.trouve[cle]) : view.phase === "bilan" ? "personne" : "?"}</strong></li>`)}</ul>`;

function manche(view, me, ui) {
  const moi = view.dj === me;
  const titre = {
    pret: moi ? "Tu es le DJ !" : `${nomDe(view, view.dj)} est DJ`,
    ecoute: moi ? "Ça joue… Guette les buzzers" : "Écoute bien !",
    reponse: view.buzz === me ? "À toi, réponds à voix haute !" : `${nomDe(view, view.buzz)} a buzzé !`,
    bilan: "Morceau terminé"
  }[view.phase];
  return h`
    <div class="jx-corps">
      <div><p class="muted">Morceau ${view.morceau} sur ${view.total}</p><h2>${titre}</h2></div>
      ${view.phase === "pret" && moi ? h`
        <ol class="jx-etapes">
          <li>Ouvre tes <strong>titres likés</strong> dans Spotify, Deezer ou autre.</li>
          <li>Active la <strong>lecture aléatoire</strong> et lance un morceau. Cache ton écran !</li>
          <li>Reviens ici et touche le bouton du bas.</li>
        </ol>` : ""}
      ${view.phase === "pret" ? "" : trouvailles(view)}
      ${!moi && (view.phase === "ecoute" || view.phase === "pret") ? buzzer(view, me) : ""}
      ${tableau(view)}
    </div>
    <div class="jx-pied">${pied(view, me, moi)}
      ${ui.hote && !moi && view.phase !== "bilan" ? bouton(view, `${nomDe(view, view.dj)} ne répond pas ? DJ suivant`, "changer_dj", "btn-ghost btn-small") : ""}</div>`;
}

function buzzer(view, me) {
  const bloque = view.bloques.includes(me);
  const actif = view.phase === "ecoute" && !bloque;
  return h`<button class="jx-buzzer" ${actif ? coup({ type: "buzzer", tour: view.tour }) : h`disabled`}>${bloque ? "Bloqué" : actif ? "BUZZ" : "Attends…"}</button>`;
}

function pied(view, me, moi) {
  const { phase, trouve } = view;
  if (phase === "pret") return moi
    ? bouton(view, "La musique est lancée", "lancer")
    : h`<p class="muted">${nomDe(view, view.dj)} choisit un morceau au hasard dans ses titres likés.</p>`;
  if (phase === "ecoute") return moi
    ? bouton(view, "Personne ne trouve, on arrête", "abandonner", "btn-ghost btn-block")
    : h`<p class="muted">${view.bloques.includes(me) ? "Mauvaise réponse : tu rejoues au prochain morceau." : "Buzze dès que tu as le titre ou l'artiste."}</p>`;
  if (phase === "reponse") return moi ? h`
      <p><strong>Mets en pause et écoute sa réponse. C'est juste ?</strong></p>
      <div class="jx-verdicts">
        ${trouve.titre || trouve.artiste ? "" : bouton(view, "Titre + artiste", "juger", "btn-primary large", { verdict: "deux" })}
        ${trouve.titre ? "" : bouton(view, trouve.artiste ? "Titre juste" : "Titre seul", "juger", trouve.artiste ? "btn-primary large" : "btn-primary", { verdict: "titre" })}
        ${trouve.artiste ? "" : bouton(view, trouve.titre ? "Artiste juste" : "Artiste seul", "juger", trouve.titre ? "btn-primary large" : "btn-primary", { verdict: "artiste" })}
        ${bouton(view, "Faux", "juger", "btn-danger large", { verdict: "faux" })}
      </div>`
    : h`<p class="muted">${nomDe(view, view.dj)} juge la réponse.</p>`;
  const suite = view.prochain ? `Suivant : ${view.prochain === me ? "à toi d'être DJ" : `${nomDe(view, view.prochain)} est DJ`}` : "Voir les résultats";
  return moi || view.host === me
    ? h`${moi ? h`<p>Dis à tout le monde ce que c'était !</p>` : ""}${bouton(view, suite, "suivant")}`
    : h`<p class="muted">${nomDe(view, view.dj)} donne la réponse et passe à la suite.</p>`;
}

function fin(view, ui) {
  const max = Math.max(0, ...view.players.map((p) => view.scores[p.uid] || 0));
  const gagnants = view.players.filter((p) => max && view.scores[p.uid] === max).map((p) => p.pseudo);
  return h`
    <div class="jx-corps">
      <section class="jx-question"><h2>${view.aborted ? "Partie arrêtée"
        : gagnants.length ? `${gagnants.join(" et ")} ${gagnants.length > 1 ? "gagnent" : "gagne"} ! 🏆` : "Personne n'a rien trouvé !"}</h2></section>
      ${tableau({ ...view, dj: null, bloques: [] })}
    </div>
    <div class="jx-pied">${piedFin(ui.hote)}</div>`;
}
