// ============================================================
//  LA BOMBE (3 à 16 joueurs)
//  - Un thème s'affiche, la bombe apparaît sur un seul téléphone.
//  - Celui qui l'a dit une réponse à voix haute, puis touche la bombe : elle
//    saute chez un autre joueur, au hasard.
//  - Elle explose à un moment secret. Celui qui l'a prend la mise et
//    commencera le tour suivant, avec un nouveau thème.
//  - Réponse fausse ou déjà dite : on conteste, la mèche s'arrête et la table
//    vote. Si elle est refusée, la bombe revient à l'envoyeur.
//  - La mise augmente de 1 toutes les 3 explosions.
//
//  Équité : quand la mèche est finie, tout se fige un court instant (phase
//  « gel »). Un envoi parti juste avant a ainsi le temps d'arriver.
// ============================================================

import { THEMES } from "../contenu/themes.js";
import { shuffle } from "../cards.js";
import { piocher } from "../mots.js";
import { h, coup, blocRegles, piedFin } from "../rendu.js";
import { exploser, ticTac, vibrer } from "../sons.js";

const MECHE_MIN_S = 15, MECHE_MAX_S = 45;
const GEL_MS = 700;
const VOTE_MS = 12000;
const HAUSSE = 3; // explosions avant que la mise augmente
const REGLES = [
  "Un thème s'affiche et la bombe apparaît sur un seul téléphone.",
  "Si tu l'as, dis une réponse à voix haute, puis touche la bombe : elle saute chez quelqu'un d'autre, au hasard.",
  "Elle explose quand elle veut. Si c'est chez toi, tu prends !",
  "Réponse fausse ou déjà dite ? N'importe qui peut contester. La mèche s'arrête et la table vote : si la majorité refuse, la bombe revient à l'envoyeur.",
  `La mise commence à 1 et augmente toutes les ${HAUSSE} explosions.`,
  "Le perdant commence le tour suivant, avec un nouveau thème."
];

const auHasard = (liste) => shuffle(liste)[0];
const autres = (st, ...sauf) => st.players.map((p) => p.uid).filter((u) => !sauf.includes(u));
const mise = (st) => 1 + Math.floor(st.explosions / HAUSSE);

// Minuterie du maître du jeu : table.js appelle advance() au bout de « ms ».
function minuterie(st, ms) {
  st.resumeAt = null;
  st.wait = ms;
}
const tempsRestant = (st) => Math.max(0, (st.resumeAt || 0) - Date.now());

// Temps garanti à celui qui reçoit la bombe in extremis, de plus en plus court.
const rallonge = (st) => Math.max(600, 2500 - 400 * st.rallonges++);

function nouveauTheme(st) {
  const { tirage, dejaVu } = piocher(THEMES, 1, st.dejaVu);
  st.dejaVu = dejaVu;
  st.theme = tirage[0];
}

function preparer(st, porteur) {
  Object.assign(st, { phase: "pret", porteur, theme: null, envoi: null, vote: null, avis: null, perdant: null });
  st.resumeAt = null;
  st.tour += 1;
}

// Reprend le jeu après un vote ou un départ.
function reprendre(st, ms) {
  st.vote = null;
  st.phase = "jeu";
  st.tour += 1;
  minuterie(st, Math.max(ms, 2500));
}

// Tranche le vote dès que c'est joué, ou de force quand le temps est écoulé.
function depouiller(st, force) {
  const votants = autres(st, st.envoi.de);
  const votes = votants.filter((u) => u in st.vote.votes);
  const contre = votes.filter((u) => !st.vote.votes[u]).length, pour = votes.length - contre;
  const refuse = contre * 2 > votants.length, accepte = pour * 2 >= votants.length;
  if (!refuse && !accepte && !force && votes.length < votants.length) return;
  const { reste } = st.vote;
  if (contre > pour && !accepte) {
    st.porteur = st.envoi.de;
    st.avis = "refuse";
  } else st.avis = "accepte";
  reprendre(st, reste);
}

// Chaque action renvoie un message d'erreur, ou rien si tout va bien.
// Un appui en retard (m.tour périmé) est ignoré sans message.
const ACTIONS = {
  regler(st, uid, m) {
    if (st.phase !== "reglage") return;
    if (uid !== st.host) return "C'est le maître du jeu qui choisit";
    st.sansAlcool = m.unite === "points";
    preparer(st, auHasard(autres(st)));
  },

  allumer(st, uid) {
    if (st.phase !== "pret") return;
    if (uid !== st.porteur && uid !== st.host) return "Ce n'est pas à toi d'allumer la mèche";
    nouveauTheme(st);
    st.phase = "jeu";
    st.rallonges = 0;
    st.tour += 1;
    const secondes = auHasard(Array.from({ length: MECHE_MAX_S - MECHE_MIN_S + 1 }, (_, i) => MECHE_MIN_S + i));
    minuterie(st, secondes * 1000);
  },

  passer(st, uid) {
    if (uid !== st.porteur || (st.phase !== "jeu" && st.phase !== "gel")) return;
    // Pas de renvoi immédiat à l'expéditeur, sauf si on n'est plus que deux.
    const cibles = autres(st, uid, st.envoi?.de);
    const vers = auHasard(cibles.length ? cibles : autres(st, uid));
    if (st.phase === "gel" || tempsRestant(st) < 2500) minuterie(st, rallonge(st));
    Object.assign(st, { phase: "jeu", porteur: vers, envoi: { de: uid, vers, conteste: false }, avis: null });
    st.tour += 1;
  },

  contester(st, uid) {
    if (st.phase !== "jeu" || !st.envoi || st.envoi.conteste) return;
    if (uid === st.envoi.de) return "Tu ne peux pas contester ta propre réponse";
    st.envoi.conteste = true;
    st.vote = { par: uid, votes: { [uid]: false }, reste: tempsRestant(st) };
    st.phase = "vote";
    st.tour += 1;
    minuterie(st, VOTE_MS);
    depouiller(st, false);
  },

  voter(st, uid, m) {
    if (st.phase !== "vote" || uid in st.vote.votes) return;
    if (uid === st.envoi.de) return "C'est ta réponse : tu ne votes pas";
    st.vote.votes[uid] = m.valide === true;
    depouiller(st, false);
  },

  // Thème trop dur ou déjà épuisé.
  changer_theme(st, uid) {
    if (st.phase !== "jeu") return;
    if (uid !== st.host) return "Seul le maître du jeu peut changer le thème";
    nouveauTheme(st);
  },

  suivant(st, uid) {
    if (st.phase !== "boum") return;
    if (uid !== st.perdant && uid !== st.host) return "C'est au perdant de continuer";
    preparer(st, st.perdant);
  }
};

function creer(players, ancien = {}) {
  return {
    kind: "bombe", players, host: players[0].uid, phase: "reglage", tour: (ancien.tour || 0) + 1,
    dejaVu: ancien.dejaVu || [], sansAlcool: false, explosions: 0, rallonges: 0, miseJouee: 0,
    porteur: null, theme: null, envoi: null, vote: null, avis: null, perdant: null,
    seq: 0, flash: null, aborted: false
  };
}

export default {
  id: "bombe",
  minPlayers: 3,
  maxPlayers: 16,
  enDirect: true, // on peut jouer pendant que la minuterie tourne

  create: (players) => creer(players),
  again: (st, players) => creer(players, st),

  move(st, uid, m) {
    if (!st.players.some((p) => p.uid === uid)) return { error: "Tu ne joues pas dans cette partie" };
    if (!Object.hasOwn(ACTIONS, m.type)) return { error: "Action inconnue" };
    if (m.tour !== st.tour) return { ok: true };
    const error = ACTIONS[m.type](st, uid, m);
    return error ? { error } : { ok: true };
  },

  advance(st) {
    if (st.phase === "jeu") {
      st.phase = "gel"; // st.tour ne change pas : un envoi déjà parti reste valable
      st.wait = GEL_MS;
    } else if (st.phase === "gel") {
      st.phase = "boum";
      st.perdant = st.porteur;
      st.miseJouee = mise(st);
      st.explosions += 1;
      st.tour += 1;
    } else if (st.phase === "vote") depouiller(st, true);
  },

  playerLeft(st, uid) {
    st.players = st.players.filter((p) => p.uid !== uid);
    if (st.phase === "over" || st.phase === "reglage") return;
    if (st.players.length < 2) {
      st.phase = "over";
      st.aborted = true;
      st.resumeAt = null;
      st.tour += 1;
      return;
    }
    if (st.phase === "boum") {
      if (st.perdant === uid) preparer(st, auHasard(autres(st)));
      return;
    }
    const concerne = st.envoi && (st.envoi.de === uid || st.envoi.vers === uid);
    const avaitLaBombe = st.porteur === uid;
    if (avaitLaBombe) st.porteur = auHasard(autres(st));
    if (st.phase === "pret") {
      if (avaitLaBombe) st.tour += 1;
    } else if (st.phase === "vote") {
      if (concerne) {
        const { reste } = st.vote;
        st.envoi = null;
        reprendre(st, reste);
      } else depouiller(st, false);
    } else {
      if (concerne) st.envoi = null;
      if (avaitLaBombe) reprendre(st, st.phase === "gel" ? 0 : tempsRestant(st));
    }
  },

  // Le temps restant n'est jamais envoyé.
  view(st) {
    return {
      kind: "bombe", players: st.players, host: st.host, phase: st.phase, tour: st.tour, sansAlcool: st.sansAlcool,
      porteur: st.porteur, theme: st.theme, envoi: st.envoi, avis: st.avis, perdant: st.perdant,
      vote: st.vote && { par: st.vote.par, ontVote: Object.keys(st.vote.votes) },
      mise: st.phase === "boum" ? st.miseJouee : mise(st), aborted: st.aborted, flash: st.flash
    };
  },

  hands: () => null,

  monTour: (view, me) => (view.phase === "pret" && view.porteur === me)
    || (view.phase === "vote" && view.envoi.de !== me && !view.vote.ontVote.includes(me)),

  // Appelé une seule fois quand l'écran change.
  effet(view, me) {
    if (view.phase === "boum" && view.perdant === me) exploser();
    if (view.phase === "jeu" && view.porteur === me) {
      vibrer([120, 60, 120]);
      const tour = String(view.tour);
      ticTac(() => document.querySelector(".jx-bombe.active")?.dataset.cle === tour);
    }
  },

  html(view, me, hand, ui) {
    return { reglage, pret, jeu, gel: jeu, vote, boum, over: fin }[view.phase](view, me, ui);
  }
};

// ----- Écrans -----
const nomDe = (view, uid) => (view.players.find((p) => p.uid === uid) || {}).pseudo || "Un joueur";
const unite = (view) => `${view.mise} ${view.sansAlcool ? "point" : "gorgée"}${view.mise > 1 ? "s" : ""}`;
const bouton = (view, texte, type, genre = "btn-primary btn-block", plus = {}) =>
  h`<button class="btn ${genre}" ${coup({ type, tour: view.tour, ...plus })}>${texte}</button>`;
const theme = (view) => h`<section class="jx-question"><p>Thème</p><h2>${view.theme}</h2></section>`;

const DESSIN = h`
  <svg viewBox="0 0 200 210" aria-hidden="true">
    <path d="M128 58Q140 22 168 34" fill="none" stroke="#c9a36a" stroke-width="7" stroke-linecap="round"/>
    <g class="etincelle"><path d="M168 12l5 14 14-5-8 13 14 7-15 4 3 15-13-9-10 11-1-15-15-1 12-9-9-12 15 2z" fill="#ffb31a"/><circle cx="168" cy="34" r="7" fill="#fff3c4"/></g>
    <path d="M104 56l30-16 14 24-28 18z" fill="#4a4a55"/>
    <circle cx="92" cy="126" r="76" fill="#23232b" stroke="#55555f" stroke-width="4"/>
    <path d="M42 104Q52 72 84 66" fill="none" stroke="#8b8b98" stroke-width="10" stroke-linecap="round"/>
  </svg>`;

function reglage(view, me, ui) {
  return h`
    <div class="jx-corps">
      <h2>La Bombe</h2>
      <p class="muted">Réponds, refile-la, et croise les doigts.</p>
      <div class="jx-bombe">${DESSIN}</div>
      ${ui.hote ? h`
        <form id="jx-reglage" ${coup({ type: "regler", tour: view.tour })}>
          <label class="jx-option"><input type="radio" name="unite" value="gorgees" checked /> On joue des gorgées</label>
          <label class="jx-option"><input type="radio" name="unite" value="points" /> On joue des points, sans alcool</label>
        </form>` : ""}
      ${blocRegles(REGLES)}
    </div>
    <div class="jx-pied">${ui.hote
      ? h`<button class="btn btn-primary btn-block" form="jx-reglage">C'est parti</button>`
      : h`<p class="muted">${nomDe(view, view.host)} prépare la bombe.</p>`}</div>`;
}

function pret(view, me, ui) {
  const moi = view.porteur === me;
  return h`
    <div class="jx-corps jx-centre">
      <h2>${moi ? "Tu commences avec la bombe" : `${nomDe(view, view.porteur)} commence avec la bombe`}</h2>
      <div class="jx-bombe">${DESSIN}</div>
      <p>Cette fois, on joue <strong>${unite(view)}</strong>.</p>
      ${blocRegles(REGLES)}
    </div>
    <div class="jx-pied">${moi || ui.hote
      ? bouton(view, "Allumer la mèche", "allumer")
      : h`<p class="muted">Le thème apparaîtra dès que la mèche est allumée.</p>`}</div>`;
}

function jeu(view, me, ui) {
  const moi = view.porteur === me;
  const gel = view.phase === "gel";
  const avis = view.avis === "refuse" ? `Réponse refusée : ${moi ? "tu récupères" : `${nomDe(view, view.porteur)} récupère`} la bombe !`
    : view.avis === "accepte" ? "Réponse acceptée, on continue !" : "";
  const contestable = !gel && view.envoi && !view.envoi.conteste && view.envoi.de !== me;
  return h`
    <div class="jx-corps jx-centre ${moi ? "jx-danger" : ""}">
      ${theme(view)}
      ${avis ? h`<p class="jx-avis">${avis}</p>` : ""}
      ${moi ? h`
        <h2>Réponds, puis touche la bombe !</h2>
        <button class="jx-bombe active ${gel ? "gel" : ""}" data-cle="${view.tour}" ${gel ? h`disabled` : coup({ type: "passer", tour: view.tour })} aria-label="Envoyer la bombe">${DESSIN}</button>`
      : h`
        <p class="jx-verdict">${nomDe(view, view.porteur)} a la bombe</p>
        <div class="jx-bombe petite ${gel ? "gel" : "active"}">${DESSIN}</div>`}
    </div>
    <div class="jx-pied">
      ${contestable ? bouton(view, `Contester la réponse de ${nomDe(view, view.envoi.de)}`, "contester", "btn-danger btn-block") : h`<p class="muted">${moi ? "Vite !" : "Prépare ta réponse…"}</p>`}
      ${ui.hote && !gel ? bouton(view, "Changer de thème", "changer_theme", "btn-ghost btn-small") : ""}
    </div>`;
}

function vote(view, me) {
  const { de } = view.envoi;
  const peutVoter = de !== me && !view.vote.ontVote.includes(me);
  return h`
    <div class="jx-corps jx-centre">
      ${theme(view)}
      <h2>${nomDe(view, view.vote.par)} conteste !</h2>
      <p>La mèche est arrêtée. ${de === me ? "Ta réponse" : `La réponse de ${nomDe(view, de)}`} est-elle valable\u00A0?</p>
      <p class="muted">${view.vote.ontVote.length} vote${view.vote.ontVote.length > 1 ? "s" : ""} sur ${view.players.length - 1}</p>
    </div>
    <div class="jx-pied">${peutVoter ? h`
        <div class="jx-verdicts">${bouton(view, "Valable", "voter", "btn-primary", { valide: true })}${bouton(view, "Refusée", "voter", "btn-danger", { valide: false })}</div>`
      : h`<p class="muted">${de === me ? "Défends ta réponse !" : "A voté ! On attend les autres."}</p>`}</div>`;
}

// Étoile d'explosion à n branches, centrée en 0.
const etoile = (n, grand, petit) => Array.from({ length: n * 2 }, (_, i) => {
  const r = i % 2 ? petit : grand * (i % 4 ? 0.8 : 1), a = (i * Math.PI) / n;
  return `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`;
}).join(" ");

function boum(view, me, ui) {
  if (view.perdant === me) return h`
    <div class="jx-feu" data-cle="${view.tour}" aria-hidden="true">
      <svg viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid slice">
        <polygon points="${etoile(14, 150, 78)}" fill="#c62807"/><polygon points="${etoile(12, 112, 58)}" fill="#ff7a00"/><polygon points="${etoile(10, 78, 42)}" fill="#ffd23d"/>
      </svg><span class="eclair"></span>
    </div>
    <div class="jx-corps jx-boum jx-boum-bombe" role="alert">
      <h2>BOUM\u00A0!</h2>
      <p>Tu prends ${unite(view)}</p>
    </div>
    <div class="jx-pied jx-devant">${bouton(view, "C'est fait, on continue", "suivant")}</div>`;
  return h`
    <div class="jx-corps jx-centre jx-fume">
      <span class="emoji" aria-hidden="true">💥</span>
      <h2>${nomDe(view, view.perdant)} a explosé !</h2>
      <p class="jx-verdict">et prend ${unite(view)}</p>
      <p class="muted">Thème : ${view.theme}</p>
    </div>
    <div class="jx-pied">${ui.hote
      ? bouton(view, "Tour suivant", "suivant")
      : h`<p class="muted">${nomDe(view, view.perdant)} lance la suite.</p>`}</div>`;
}

function fin(view, me, ui) {
  return h`
    <div class="jx-corps"><section class="jx-question"><h2>Partie arrêtée</h2><p>Il n'y a plus assez de joueurs.</p></section></div>
    <div class="jx-pied">${piedFin(ui.hote)}</div>`;
}
