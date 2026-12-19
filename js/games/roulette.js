// ============================================================
//  ROULETTE RUSSE (2 à 16 joueurs)
//  - Le barillet a 6 chambres et 1 seule balle.
//  - Chacun son tour fait tourner le barillet : 1 risque sur 6 à chaque fois.
//  - Une manche = tout le monde est passé une fois.
//  - Si la balle s'arrête sous la flèche rouge, c'est ce joueur qui prend. Son écran explose, et le numéro
//    de la manche s'affiche en grand chez les autres.
//  - On recharge, on repart à la manche 1, et le perdant commence.
// ============================================================

import { shuffle } from "../cards.js";
import { h, coup, blocRegles, piedFin } from "../rendu.js";

const CHAMBRES = 6;
const REPOS = 2; // place de la balle dans un barillet tout juste rechargé
const ROTATION_MS = 4100; // 2,6 s d'animation (voir .jx-barillet.tourne) + une marge pour les téléphones lents et pour voir où est la balle
const REGLES = [
  "Le barillet a 6 chambres et 1 seule balle.",
  "À ton tour, fais-le tourner. Tu as 1 risque sur 6, à chaque fois.",
  "La balle s'arrête sous la flèche rouge : boum, c'est toi qui prends ! Ailleurs : clic, au joueur suivant.",
  "Une manche est finie quand tout le monde est passé une fois.",
  "Après une explosion, on recharge, on repart à la manche 1 et le perdant commence."
];

// File de passage d'une manche, à partir de st.premier.
function nouvelleFile(st) {
  const uids = st.players.map((p) => p.uid);
  const debut = Math.max(0, uids.indexOf(st.premier));
  st.file = [...uids.slice(debut), ...uids.slice(0, debut)];
}

function joueurSuivant(st) {
  st.file.shift();
  if (!st.file.length) {
    st.manche += 1;
    nouvelleFile(st);
  }
}

// Chaque action renvoie un message d'erreur, ou rien si tout va bien.
const ACTIONS = {
  // Le maître du jeu peut tourner à la place d'un joueur qui ne répond plus.
  tourner(st, uid) {
    if (st.phase !== "pret") return;
    if (uid !== st.file[0] && uid !== st.host) return "Ce n'est pas ton tour";
    st.phase = "tourne";
    // Tiré au sort dès le départ, pour que le barillet s'arrête au bon endroit chez tout le monde.
    st.avant = st.chambre;
    st.chambre = shuffle(Array.from({ length: CHAMBRES }, (_, i) => i))[0];
    st.wait = ROTATION_MS;
    st.tour += 1;
  },

  recharger(st, uid) {
    if (st.phase !== "boum") return;
    if (uid !== st.perdant && uid !== st.host) return "C'est au perdant de recharger";
    st.premier = st.perdant;
    st.perdant = null;
    st.dernier = null;
    st.chambre = REPOS;
    st.manche = 1;
    nouvelleFile(st);
    st.phase = "pret";
    st.tour += 1;
  }
};

function creer(players, pertes = {}, tour = 0) {
  const st = {
    kind: "roulette", players, host: players[0].uid, phase: "pret", tour, manche: 1,
    premier: shuffle(players)[0].uid, file: [],
    chambre: REPOS, // place de la balle (0 = sous la flèche rouge, puis dans le sens des aiguilles)
    avant: REPOS, // sa place avant la rotation en cours
    dernier: null, // dernier joueur sauvé
    perdant: null, pertes, seq: 0, flash: null, aborted: false
  };
  nouvelleFile(st);
  return st;
}

export default {
  id: "roulette",
  minPlayers: 2,
  maxPlayers: 16,

  create: (players) => creer(players),
  again: (st, players) => creer(players, st.pertes, st.tour + 1),

  move(st, uid, m) {
    if (!st.players.some((p) => p.uid === uid)) return { error: "Tu ne joues pas dans cette partie" };
    if (!Object.hasOwn(ACTIONS, m.type)) return { error: "Action inconnue" };
    if (m.tour !== st.tour) return { ok: true }; // double appui
    const error = ACTIONS[m.type](st, uid);
    return error ? { error } : { ok: true };
  },

  // Fin de la rotation : on découvre le résultat.
  advance(st) {
    if (st.phase !== "tourne") return;
    const uid = st.file[0];
    st.tour += 1;
    if (st.chambre === 0) {
      st.phase = "boum";
      st.perdant = uid;
      st.pertes[uid] = (st.pertes[uid] || 0) + 1;
      return;
    }
    st.phase = "pret";
    st.dernier = uid;
    joueurSuivant(st);
  },

  playerLeft(st, uid) {
    const actif = st.file[0] === uid;
    st.players = st.players.filter((p) => p.uid !== uid);
    delete st.pertes[uid];
    if (st.dernier === uid) st.dernier = null;
    if (st.phase === "over") return;
    st.tour += 1;
    if (st.players.length < 2) {
      st.phase = "over";
      st.aborted = true;
      return;
    }
    st.file = st.file.filter((u) => u !== uid);
    if (st.phase === "boum") {
      if (st.perdant === uid) {
        // Le perdant s'est enfui : on recharge sans lui.
        st.perdant = st.players[0].uid;
        ACTIONS.recharger(st, st.perdant);
      }
      return;
    }
    if (!st.file.length) {
      st.manche += 1;
      nouvelleFile(st);
    }
    if (actif) {
      st.phase = "pret";
      st.chambre = REPOS; // la rotation de celui qui est parti ne compte pas
    }
  },

  view(st) {
    return {
      kind: "roulette", players: st.players, host: st.host, phase: st.phase, tour: st.tour, manche: st.manche,
      actif: st.file[0] || null, suivant: st.file[1] || null, chambre: st.chambre, avant: st.avant,
      dernier: st.dernier, perdant: st.perdant, pertes: st.pertes, aborted: st.aborted, flash: st.flash
    };
  },

  hands: () => null,

  monTour: (view, me) => view.phase === "pret" && view.actif === me,

  // Appelé une seule fois quand l'écran change : bruit et vibration du perdant.
  effet(view, me) {
    if (view.phase === "boum" && view.perdant === me) exploser();
  },

  html(view, me, hand, ui) {
    if (view.phase === "over") return fin(view, ui);
    if (view.phase === "boum") return view.perdant === me ? explosion(view) : annonce(view, ui);
    return attente(view, me, ui);
  }
};

// ----- Bruit d'explosion, fabriqué sans fichier son -----
function exploser() {
  try { navigator.vibrate?.([400, 80, 250, 80, 150]); } catch (_) { /* non supporté */ }
  try {
    const audio = new (window.AudioContext || window.webkitAudioContext)();
    const duree = 1.4;
    const tampon = audio.createBuffer(1, audio.sampleRate * duree, audio.sampleRate);
    const son = tampon.getChannelData(0);
    for (let i = 0; i < son.length; i++) son[i] = (Math.random() * 2 - 1) * (1 - i / son.length) ** 4;
    const source = audio.createBufferSource();
    const filtre = audio.createBiquadFilter();
    filtre.type = "lowpass";
    filtre.frequency.setValueAtTime(2400, audio.currentTime);
    filtre.frequency.exponentialRampToValueAtTime(90, audio.currentTime + duree);
    source.buffer = tampon;
    source.connect(filtre).connect(audio.destination);
    source.onended = () => audio.close();
    source.start();
  } catch (_) { /* son bloqué par le téléphone : l'écran suffit */ }
}

// ----- Écrans -----
const nomDe = (view, uid) => (view.players.find((p) => p.uid === uid) || {}).pseudo || "Un joueur";
const bouton = (view, texte, type, genre = "btn-primary btn-block") =>
  h`<button class="btn ${genre}" ${coup({ type, tour: view.tour })}>${texte}</button>`;

function barillet(view) {
  const places = Array.from({ length: CHAMBRES }, (_, i) => {
    const a = (i * 2 * Math.PI) / CHAMBRES - Math.PI / 2;
    const x = (100 + 56 * Math.cos(a)).toFixed(1), y = (100 + 56 * Math.sin(a)).toFixed(1);
    const balle = i === view.chambre;
    return h`<circle cx="${x}" cy="${y}" r="21" fill="#0b0b0b" stroke="#2d2d31" stroke-width="3"/>${balle
      ? h`<circle cx="${x}" cy="${y}" r="17" fill="#d9a441"/><circle cx="${x}" cy="${y}" r="6" fill="#8a5f16"/>` : ""}`;
  });
  const tourne = view.phase === "tourne";
  // Le dessin est déjà à sa place finale : on l'anime depuis l'ancienne place, 6 tours plus tôt.
  const depart = (view.avant - view.chambre) * (360 / CHAMBRES) - 6 * 360;
  return h`
    <div class="jx-arme">
      <span class="canon" aria-hidden="true">▼</span>
      <svg class="jx-barillet ${tourne ? "tourne" : ""}" style="--depart: ${depart}deg" data-cle="${tourne ? "rotation" : "arret"}" viewBox="0 0 200 200" role="img" aria-label="Barillet à 6 chambres, une seule balle">
        <circle cx="100" cy="100" r="92" fill="#77777f" stroke="#a9a9b2" stroke-width="5"/>
        ${places}<circle cx="100" cy="100" r="15" fill="#3c3c42" stroke="#a9a9b2" stroke-width="3"/>
      </svg>
    </div>`;
}

function tableau(view) {
  const pertes = (p) => view.pertes[p.uid] || 0;
  if (!view.players.some(pertes)) return "";
  return h`<h3>Explosions</h3><ol class="jx-tableau">${[...view.players].sort((a, b) => pertes(b) - pertes(a)).map((p) => h`
    <li><span>${p.pseudo}</span><strong>${pertes(p)}</strong></li>`)}</ol>`;
}

function attente(view, me, ui) {
  const moi = view.actif === me;
  const tourne = view.phase === "tourne";
  const message = tourne ? "Ça tourne…"
    : view.dernier ? `Clic ! ${view.dernier === me ? "Tu es sauvé" : `${nomDe(view, view.dernier)} est hors de danger`}.` : "Une balle, six chambres.";
  return h`
    <div class="jx-corps">
      <div><p class="muted">Manche ${view.manche}</p><h2>${moi ? "À toi de jouer" : `${nomDe(view, view.actif)} joue`}</h2></div>
      ${barillet(view)}
      <p class="jx-verdict center" aria-live="polite">${message}</p>
      ${tableau(view)}
      ${blocRegles(REGLES)}
    </div>
    <div class="jx-pied">${moi
      ? (tourne ? h`<button class="btn btn-primary btn-block" disabled>Retiens ton souffle…</button>` : bouton(view, "Faire tourner le barillet", "tourner"))
      : h`<p class="muted">${view.suivant === me ? "Tu es le prochain…" : view.suivant ? `Ensuite : ${nomDe(view, view.suivant)}` : "Dernier joueur de la manche."}</p>
        ${ui.hote && !tourne ? bouton(view, `${nomDe(view, view.actif)} ne répond pas ? Tourner à sa place`, "tourner", "btn-ghost btn-small") : ""}`}</div>`;
}

// Écran des autres : le numéro de la manche en très grand.
function annonce(view, ui) {
  return h`
    <div class="jx-corps jx-annonce-perte">
      <p class="jx-verdict center">${nomDe(view, view.perdant)} a explosé à la manche</p>
      <strong class="jx-manche" data-cle="${view.tour}">${view.manche}</strong>
      ${tableau(view)}
    </div>
    <div class="jx-pied">${ui.hote
      ? bouton(view, "Recharger et recommencer", "recharger")
      : h`<p class="muted">${nomDe(view, view.perdant)} prend, puis recharge.</p>`}</div>`;
}

// Taches et coulures : [x, y, rayon] et [x, largeur, longueur], sur un écran de 100 × 200.
const TACHES = [[50, 78, 24], [22, 48, 13], [80, 52, 15], [30, 112, 12], [74, 110, 13], [12, 88, 7], [91, 86, 7], [50, 30, 9], [62, 142, 6], [36, 148, 5], [10, 140, 4], [88, 136, 5], [8, 22, 5], [92, 24, 6], [66, 24, 3], [34, 20, 3], [20, 168, 3], [80, 166, 3]];
const COULURES = [[4, 9, 62], [16, 6, 38], [27, 8, 80], [40, 5, 30], [53, 9, 54], [66, 6, 92], [78, 8, 44], [91, 9, 70]];

function explosion(view) {
  return h`
    <div class="jx-sang" data-cle="${view.tour}" aria-hidden="true">
      <svg viewBox="0 0 100 200" preserveAspectRatio="none" class="coulures"><path d="M0 0H100V9H0z"/>${COULURES.map(([x, l, y], i) => h`
        <path class="c${i % 4}" d="M${x - l} 8Q${x - l / 2} 9 ${x - l / 2} 15V${y}a${l / 2} ${l / 2} 0 0 0 ${l} 0V15Q${x + l / 2} 9 ${x + l} 8z"/>`)}</svg>
      <svg viewBox="0 0 100 200" preserveAspectRatio="xMidYMid slice" class="taches">${TACHES.map(([x, y, r], i) => h`
        <g transform="translate(${x} ${y}) rotate(${i * 47}) scale(${r / 10})"><path d="M0-10C3-9 3-5 6-6s6-4 7-2-4 4-4 6 5 3 4 5-5 0-6 2 1 7-1 8-4-5-6-5-5 5-7 3 2-5 1-7-7-1-7-4 5-2 6-4-3-5-1-6 4 1 5 0 1-1 3 0z"/></g>`)}</svg>
      <span class="eclair"></span>
    </div>
    <div class="jx-corps jx-boum" role="alert">
      <h2>BOUM\u00A0!</h2>
      <p>C'est toi qui prends.</p>
      <p class="petit">Perdu à la manche ${view.manche}</p>
    </div>
    <div class="jx-pied jx-devant">${bouton(view, "J'ai pris, on recharge", "recharger")}</div>`;
}

function fin(view, ui) {
  return h`
    <div class="jx-corps">
      <section class="jx-question"><h2>Partie arrêtée</h2><p>Il faut au moins 2 joueurs.</p></section>
      ${tableau(view)}
    </div>
    <div class="jx-pied">${piedFin(ui.hote)}</div>`;
}
