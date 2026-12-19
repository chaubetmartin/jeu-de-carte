// ============================================================
//  ROULETTE RUSSE (2 à 16 joueurs)
//  - Le barillet a 6 chambres et 1 seule balle.
//  - Chacun son tour fait tourner le barillet : 1 risque sur 6 à chaque fois.
//  - Une manche = tout le monde est passé une fois.
//  - Personne ne voit où est la balle. Si le coup part, c'est ce joueur qui prend. Son écran explose, et le numéro
//    de la manche s'affiche en grand chez les autres.
//  - On recharge, on repart à la manche 1, et le perdant commence.
// ============================================================

import { shuffle } from "../cards.js";
import { h, coup, blocRegles, piedFin } from "../rendu.js";

const CHAMBRES = 6;
const SUSPENSE_MS = 3200; // le barillet tourne, le chien s'arme, puis on attend (voir .jx-revolver.tourne)
const REGLES = [
  "Le barillet a 6 chambres et 1 seule balle.",
  "À ton tour, fais-le tourner. Tu as 1 risque sur 6, à chaque fois.",
  "Personne ne sait où est la balle. Clic : tu es sauvé, au joueur suivant. Boum : c'est toi qui prends !",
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
    st.wait = SUSPENSE_MS; // le résultat est tiré au sort à la fin, dans advance()
    st.tour += 1;
  },

  recharger(st, uid) {
    if (st.phase !== "boum") return;
    if (uid !== st.perdant && uid !== st.host) return "C'est au perdant de recharger";
    st.premier = st.perdant;
    st.perdant = null;
    st.dernier = null;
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
    const balle = shuffle(Array.from({ length: CHAMBRES }, (_, i) => i === 0))[0];
    if (balle) {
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
    if (actif) st.phase = "pret";
  },

  view(st) {
    return {
      kind: "roulette", players: st.players, host: st.host, phase: st.phase, tour: st.tour, manche: st.manche,
      actif: st.file[0] || null, suivant: st.file[1] || null,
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

// Revolver de profil. Le barillet se voit par le côté : impossible de savoir où est la balle.
// Ses rainures défilent pendant la rotation.
const RAINURES = Array.from({ length: 30 }, (_, i) => h`<rect x="106" y="${38 + i * 24}" width="60" height="11" rx="5.5"/>`);

function revolver(view) {
  const etat = view.phase === "tourne" ? "tourne" : view.dernier ? "clic" : "";
  return h`
    <div class="jx-arme" data-cle="${view.tour}">
      <svg class="jx-revolver ${etat}" viewBox="0 0 330 205" role="img" aria-label="${etat === "tourne" ? "Le barillet du revolver tourne" : "Revolver à 6 coups, une seule balle"}">
        <defs>
          <linearGradient id="jx-acier" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9ccd6"/><stop offset=".35" stop-color="#8b8e99"/><stop offset="1" stop-color="#45474f"/></linearGradient>
          <linearGradient id="jx-bois" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a8602f"/><stop offset="1" stop-color="#5c2f14"/></linearGradient>
          <linearGradient id="jx-rond" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".65"/><stop offset=".3" stop-color="#fff" stop-opacity=".28"/><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".75"/></linearGradient>
          <clipPath id="jx-fenetre"><rect x="90" y="54" width="76" height="56" rx="8"/></clipPath>
        </defs>
        <g class="corps">
          <path class="chien" d="M70 84L60 50Q55 38 38 38L36 46Q47 50 48 60L52 88z" fill="#6a6c75" stroke="#2b2c31" stroke-width="2"/>
          <path d="M122 112Q116 124 126 138" fill="none" stroke="#6a6c75" stroke-width="7" stroke-linecap="round"/>
          <path d="M94 116Q96 152 124 152Q152 152 154 114" fill="none" stroke="#5b5d66" stroke-width="8"/>
          <path d="M168 44H306V72H168z" fill="url(#jx-acier)"/>
          <path d="M168 72H268Q274 72 274 79T268 86H168z" fill="#5b5d66"/>
          <path d="M284 44L291 33H301V44z" fill="#45474f"/>
          <rect x="302" y="41" width="10" height="34" rx="3" fill="#a3a6b1"/>
          <path d="M60 78Q40 98 36 124L18 180Q15 194 30 196L62 199Q74 199 76 187L88 130L100 116z" fill="url(#jx-bois)" stroke="#3a1c0a" stroke-width="2"/>
          <circle cx="54" cy="160" r="5" fill="#d9a441"/>
          <path d="M56 78Q58 42 84 42H178V104L160 120H98L84 130Q62 112 56 78z" fill="url(#jx-acier)" stroke="#2b2c31" stroke-width="2"/>
          <g clip-path="url(#jx-fenetre)">
            <rect x="90" y="54" width="76" height="56" fill="#9b9eaa"/>
            <g class="rainures" fill="#3a3b42">${RAINURES}</g>
            <rect x="90" y="54" width="76" height="56" fill="url(#jx-rond)"/>
          </g>
          <rect x="90" y="54" width="76" height="56" rx="8" fill="none" stroke="#2b2c31" stroke-width="3"/>
        </g>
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
    : view.dernier ? `Clic ! ${view.dernier === me ? "Tu es sauvé" : `${nomDe(view, view.dernier)} est hors de danger`}.` : "Une balle, six chambres. Où est-elle ?";
  return h`
    <div class="jx-corps">
      <div><p class="muted">Manche ${view.manche}</p><h2>${moi ? "À toi de jouer" : `${nomDe(view, view.actif)} joue`}</h2></div>
      ${revolver(view)}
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
