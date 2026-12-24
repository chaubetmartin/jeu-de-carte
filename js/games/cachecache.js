// ============================================================
//  CHATS ET LOUPS : cache-cache GPS en extérieur (3 à 16 joueurs)
//  Des chats se cachent, des loups les cherchent (mode classique de Scram).
//  - Avant de lancer, le maître du jeu choisit la taille de la zone, la durée, l'avance
//    des chats, le nombre de loups et si les loups voient les noms. La zone est centrée
//    sur sa position.
//  - Chaque équipe voit les siens en direct. Les chats ne voient jamais les loups.
//  - Les loups reçoivent la position de chaque chat une fois par minute.
//  - Un loup à moins de PROCHE_M mètres du dernier signal d'un chat peut dire
//    « attrapé ». Le chat confirme ou conteste, et le maître du jeu peut trancher.
//    Un chat peut aussi dire lui-même qu'il est attrapé.
//  - Un chat hors de la zone est signalé plus souvent au bout de 30 secondes,
//    puis éliminé au bout de 2 minutes.
//  - Fin : s'il reste un chat libre à la fin du temps, les chats gagnent. Sinon, les loups.
//
//  Où vont les positions (règles dans database.rules.json) :
//    chase/{partie}/pos/{chat|loup}/{uid} → position en direct, lisible par cette équipe seulement
//    chase/{partie}/pings/{alias}         → copie toutes les minutes, lisible par les loups seulement
//    chase/{partie}/roles, aliasOwner     → écrits par le maître du jeu, pour ces règles
//  Tout est effacé à la fin de la partie.
//  L'alias est un code au hasard : sans le nom, un loup ne peut pas le relier à un joueur.
//  Il n'y a pas de serveur : c'est le téléphone de chaque chat qui envoie sa position
//  et qui signale sa sortie de zone. Celui du maître du jeu connaît tous les rôles.
// ============================================================

import { ref, set, remove, onValue } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";
import { shuffle } from "../cards.js";
import { h, coup, blocRegles, piedFin, afficher } from "../rendu.js";

const TAILLES = {
  petite: { rayon: 250, texte: "Petite : 500 m de large" },
  moyenne: { rayon: 500, texte: "Moyenne : 1 km de large" },
  grande: { rayon: 1000, texte: "Grande : 2 km de large" }
};
const DUREES = [15, 30, 45, 60, 90];
const AVANCES = [0, 1, 2, 3, 5];
const PROCHE_M = 40;
const PING_MS = 60 * 1000;
const PING_VALIDE_MS = 3 * 60 * 1000;
const POS_MIN_MS = 5 * 1000;
const SORTIE_SIGNAL_MS = 30 * 1000; // hors zone depuis 30 s : signal toutes les 10 s
const PING_SORTIE_MS = 10 * 1000;
const SORTIE_MAX_MS = 2 * 60 * 1000;
const REGLES = [
  "Le maître du jeu choisit la zone, la durée, le nombre de loups et l'anonymat. Les rôles sont tirés au sort.",
  "Les chats partent se cacher dans la zone pendant leur avance. Chaque équipe voit les siens en direct, et les chats ne voient jamais les loups.",
  "Ensuite, les loups reçoivent la position de chaque chat une fois par minute, avec son nom si l'anonymat est désactivé.",
  `Un loup à moins de ${PROCHE_M} m du dernier signal d'un chat peut dire « attrapé ». Le chat confirme sur son téléphone. Un chat touché peut aussi le dire lui-même.`,
  "Un chat hors de la zone depuis 30 secondes est signalé aux loups toutes les 10 secondes. Au bout de 2 minutes, il est éliminé.",
  "S'il reste un chat libre à la fin du temps, les chats gagnent. Sinon, les loups gagnent.",
  "Garde l'écran allumé et l'appli ouverte : écran éteint, le téléphone n'envoie plus sa position."
];

// Fenêtre affichée au maître du jeu avant de lancer (voir ouvrirReglages dans app.js).
const reglages = {
  titre: "Réglages de la partie",
  info: "La zone sera centrée sur ta position. Autorise la localisation quand le téléphone la demande.",
  centre: true,
  champs: (joueurs) => [
    { nom: "taille", titre: "Taille de la zone", defaut: "moyenne", options: Object.entries(TAILLES).map(([v, t]) => [v, t.texte]) },
    { nom: "duree", titre: "Durée de la partie", defaut: "30", options: DUREES.map((d) => [String(d), `${d} minutes`]) },
    {
      nom: "avance", titre: "Avance des chats pour se cacher", defaut: "2",
      options: AVANCES.map((d) => [String(d), d ? `${d} minute${d > 1 ? "s" : ""}` : "Aucune"])
    },
    {
      nom: "loups", titre: "Nombre de loups", defaut: "1",
      options: Array.from({ length: Math.max(1, joueurs - 2) }, (_, i) => [String(i + 1), `${i + 1} loup${i ? "s" : ""}`])
    },
    {
      nom: "anonyme", titre: "Que voient les loups ?", defaut: "non",
      options: [["non", "La position et le nom de chaque chat"], ["oui", "La position seulement : chats anonymes"]]
    }
  ]
};

// ----------------------------------------------------------------
//  Moteur (sur le téléphone du maître du jeu)
// ----------------------------------------------------------------
const flash = (st, text) => { st.seq = (st.seq || 0) + 1; st.flash = { id: st.seq, text }; };
const codeAuHasard = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join("");
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;

function creer(players, choix = {}, tour = 0) {
  const taille = TAILLES[choix.taille] || TAILLES.moyenne;
  const duree = (DUREES.includes(Number(choix.duree)) ? Number(choix.duree) : 30) * 60 * 1000;
  const avance = (choix.avance !== undefined && AVANCES.includes(Number(choix.avance)) ? Number(choix.avance) : 2) * 60 * 1000;
  const nbLoups = Math.min(Math.max(1, Math.floor(Number(choix.loups)) || 1), Math.max(1, players.length - 2));
  const centre = choix.centre || { lat: 0, lng: 0 };
  const roles = {}, alias = {};
  for (const p of players) { roles[p.uid] = "chat"; alias[p.uid] = codeAuHasard(); }
  for (const p of shuffle(players).slice(0, nbLoups)) roles[p.uid] = "loup";
  const debut = Date.now();
  const st = {
    kind: "cachecache", players, host: players[0].uid, tour, seq: 0, flash: null, phase: avance ? "cache" : "jeu",
    choix: { ...choix }, roles, alias, vivants: players.filter((p) => roles[p.uid] === "chat").map((p) => p.uid),
    reclamations: {}, dehors: {}, captures: {}, left: {},
    debut, duree, fin: debut + (avance || duree), zone: { lat: centre.lat, lng: centre.lng, rayon: taille.rayon },
    anonyme: choix.anonyme === "oui", gagnant: null, wait: avance || duree, aEcrire: "debut"
  };
  flash(st, `${pluriel(nbLoups, "loup")} dans la partie. Regarde ton rôle !`);
  return st;
}

// arretee : la partie s'interrompt avant la fin. Personne ne gagne et aucun point n'est donné.
function finir(st, arretee = false) {
  if (st.phase === "over") return;
  st.phase = "over";
  st.wait = null;
  st.resumeAt = null; // la minuterie de table.js s'arrête
  st.tour += 1;
  st.aEcrire = "fin";
  st.gagnant = arretee ? null : st.vivants.length ? "chats" : "loups";
  flash(st, arretee ? "Partie arrêtée" : st.gagnant === "chats" ? "Les chats gagnent !" : "Les loups gagnent !");
}

// loup : celui qui a attrapé, s'il est connu.
function sortirDuJeu(st, uid, { loup = null, elimine = false } = {}) {
  const a = st.alias[uid];
  st.vivants = st.vivants.filter((u) => u !== uid);
  delete st.reclamations[a];
  delete st.dehors[a];
  if (loup) st.captures[loup] = (st.captures[loup] || 0) + 1;
  const reste = `il en reste ${st.vivants.length}`;
  flash(st, `Un chat est ${elimine ? "éliminé" : "attrapé"}, ${reste}`);
  if (!st.vivants.length) finir(st);
}
const chatDe = (st, alias) => Object.keys(st.alias).find((u) => st.alias[u] === alias);

const ACTIONS = {
  attraper(st, uid, m) {
    if (st.roles[uid] !== "loup") return "Seuls les loups attrapent";
    if (st.phase !== "jeu") return "Les chats ont encore leur avance";
    const chat = chatDe(st, m.alias);
    if (!chat || !st.vivants.includes(chat)) return "Ce chat n'est plus à attraper";
    if (st.reclamations[m.alias]) return "Le chat doit d'abord répondre";
    st.reclamations[m.alias] = uid;
    flash(st, "Un loup dit avoir attrapé un chat, on attend sa réponse");
  },
  confirmer(st, uid) {
    const loup = st.reclamations[st.alias[uid]];
    if (!st.vivants.includes(uid) || !loup) return "Rien à confirmer";
    sortirDuJeu(st, uid, { loup });
  },
  // Le chat a été touché sans que le loup appuie. Si un loup l'a déjà signalé, c'est lui qui marque.
  touche(st, uid) {
    if (!st.vivants.includes(uid)) return "Tu n'es plus dans la partie";
    if (st.phase !== "jeu") return "La chasse n'a pas commencé";
    sortirDuJeu(st, uid, { loup: st.reclamations[st.alias[uid]] });
  },
  contester(st, uid) {
    const a = st.alias[uid];
    if (!st.vivants.includes(uid) || !st.reclamations[a]) return "Rien à contester";
    delete st.reclamations[a];
    flash(st, "Un chat conteste : il n'a pas été attrapé");
  },
  trancher(st, uid, m) {
    if (uid !== st.host) return "Seul le maître du jeu peut trancher";
    const loup = st.reclamations[m.alias];
    const chat = chatDe(st, m.alias);
    if (!loup || !chat) return "Rien à trancher";
    delete st.reclamations[m.alias];
    if (m.valide) sortirDuJeu(st, chat, { loup });
    else flash(st, "Le maître du jeu annule l'attrape");
  },
  zone(st, uid, m) {
    if (!st.vivants.includes(uid)) return null;
    if (m.dehors) st.dehors[st.alias[uid]] = true;
    else delete st.dehors[st.alias[uid]];
    return null;
  },
  eliminer(st, uid) {
    if (st.vivants.includes(uid)) sortirDuJeu(st, uid, { elimine: true });
    return null;
  },
  arreter(st, uid) {
    if (uid !== st.host) return "Seul le maître du jeu peut arrêter la partie";
    finir(st, true);
  }
};

export default {
  id: "cachecache",
  minPlayers: 3,
  maxPlayers: 16,
  enDirect: true, // les coups comptent pendant toute la partie, pas seulement entre deux minuteries
  reglages,

  create: (players, choix) => creer(players, choix),
  again: (st, players) => creer(players, st.choix, st.tour + 1),

  move(st, uid, m) {
    if (!st.players.some((p) => p.uid === uid)) return { error: "Tu ne joues pas dans cette partie" };
    if (!Object.hasOwn(ACTIONS, m.type)) return { error: "Action inconnue" };
    if (st.phase === "over") return { error: "La partie est finie" };
    // « tour » ne bouge pas ici : l'écran remonterait en haut à chaque coup.
    const error = ACTIONS[m.type](st, uid, m);
    return error ? { error } : { ok: true };
  },

  // Fin de l'avance des chats, ou fin du temps.
  advance(st) {
    if (st.phase !== "cache") return finir(st);
    st.phase = "jeu";
    st.tour += 1;
    st.fin = Date.now() + st.duree;
    st.wait = st.duree;
    flash(st, "La chasse commence !");
  },

  playerLeft(st, uid) {
    if (st.phase === "over" || st.left[uid]) return;
    st.left[uid] = true;
    if (st.vivants.includes(uid)) sortirDuJeu(st, uid, { elimine: true });
    const loups = Object.keys(st.roles).filter((u) => st.roles[u] === "loup" && !st.left[u]);
    if (!loups.length) finir(st, true);
  },

  view(st) {
    const over = st.phase === "over";
    return {
      kind: "cachecache", players: st.players, host: st.host, phase: st.phase, tour: st.tour, flash: st.flash,
      debut: st.debut, fin: st.fin, anonyme: st.anonyme,
      chats: Object.keys(st.roles).filter((u) => st.roles[u] === "chat").map((u) => st.alias[u]).sort(),
      vivants: st.vivants.map((u) => st.alias[u]),
      reclamations: Object.keys(st.reclamations), dehors: Object.keys(st.dehors),
      gagnant: st.gagnant, aborted: over && !st.gagnant, bilan: over ? { roles: st.roles, captures: st.captures, vivants: st.vivants } : null
    }; // la zone n'est pas ici : cet état est lisible par tous les comptes de l'appli
  },

  // Chacun ne reçoit que son rôle et son alias. « debut » évite d'utiliser le rôle de la partie d'avant.
  hands(st) {
    return Object.fromEntries(st.players.map((p) => [p.uid, { debut: st.debut, role: st.roles[p.uid], alias: st.alias[p.uid], nom: p.pseudo, zone: st.zone }]));
  },

  // Rôles et propriétaires d'alias, lus par les règles de sécurité de Firebase.
  // Remplacer tout « chase » efface aussi les positions de la partie d'avant.
  ecritures(st, sessionId) {
    if (!st.aEcrire) return {};
    const debut = st.aEcrire === "debut";
    st.aEcrire = null;
    if (!debut) return { [`chase/${sessionId}`]: null };
    const chats = Object.keys(st.roles).filter((u) => st.roles[u] === "chat");
    return { [`chase/${sessionId}`]: { roles: st.roles, aliasOwner: Object.fromEntries(chats.map((u) => [st.alias[u], u])) } };
  },

  monTour: () => false,

  html(view, me, hand, ui) {
    return view.phase === "over" ? fin(view, me, ui) : jeu(view, actuelle(view, hand), ui);
  },

  apres(racine, view, me, ui) {
    const hand = actuelle(view, ui.hand);
    if (suivi && (view.phase === "over" || suivi.debut !== view.debut)) arreterSuivi();
    if (view.phase === "over" || !hand.role) return;
    suivi = suivi || demarrerSuivi(racine, me, hand, ui);
    majSuivi(view);
  },

  // On quitte la table : ma position est effacée (et toutes, si le maître du jeu arrête).
  demonter({ db, sessionId, hote }) {
    if (suivi) effacerMaPosition(suivi);
    arreterSuivi();
    if (hote) remove(ref(db, `chase/${sessionId}`)).catch(() => {});
  }
};

// ----------------------------------------------------------------
//  Écrans
// ----------------------------------------------------------------
const etiquetteChat = (view, alias) => `Chat ${view.chats.indexOf(alias) + 1}`;
const actuelle = (view, hand) => (hand && hand.debut === view.debut ? hand : {});

// Les blocs du premier niveau sont toujours là, dans le même ordre : la carte garde ainsi sa place.
function jeu(view, hand, ui) {
  const loup = hand.role === "loup";
  const libre = hand.role === "chat" && view.vivants.includes(hand.alias);
  const horsJeu = hand.role === "chat" && !libre;
  const reclame = libre && view.reclamations.includes(hand.alias);
  const cache = view.phase === "cache";
  const consigne = cache
    ? (loup ? "Les chats se cachent. Attends la fin du compte à rebours." : "Va te cacher ! Les loups partent à la fin du compte à rebours.")
    : loup ? "En rouge, les chats, mis à jour toutes les minutes. En violet, les autres loups, en direct."
      : "En jaune, les autres chats, en direct. Les loups ne s'affichent pas.";
  return h`
    <div class="jx-corps cg">
      <div class="cg-entete"><strong class="cg-role">${hand.role ? (loup ? "🐺 Tu es un loup" : "🐱 Tu es un chat") : "Ton rôle arrive…"}</strong><strong class="cg-temps" data-garde></strong></div>
      <div class="cg-alertes">
        ${horsJeu ? h`<p class="cg-alerte">Tu es hors-jeu. Ta position n'est plus envoyée.</p>` : ""}
        ${libre && view.dehors.includes(hand.alias) ? h`<p class="cg-alerte">Tu es hors de la zone ! Au bout de 2 minutes, tu es éliminé.</p>` : ""}
        ${reclame ? h`
          <section class="jx-question"><h2>Un loup dit t'avoir attrapé</h2><p>C'est vrai ?</p></section>
          <div class="cg-deux">
            <button class="btn btn-primary" ${coup({ type: "confirmer" })}>Oui, attrapé</button>
            <button class="btn btn-ghost" ${coup({ type: "contester" })}>Non, je conteste</button>
          </div>` : ""}
        ${ui.hote && view.reclamations.length ? h`
          <section class="cg-arbitrage"><h3>Si le chat ne répond pas, tranche</h3>${view.reclamations.map((a) => h`
            <div><span>${etiquetteChat(view, a)}</span>
              <button class="btn btn-ghost btn-small" ${coup({ type: "trancher", alias: a, valide: true })}>Attrapé</button>
              <button class="btn btn-ghost btn-small" ${coup({ type: "trancher", alias: a, valide: false })}>Annuler</button></div>`)}
          </section>` : ""}
      </div>
      <p>${consigne} <strong>${pluriel(view.vivants.length, "chat")} encore en jeu.</strong></p>
      <div class="cg-carte" data-garde></div>
      <div class="cg-liste" data-garde></div>
      <p class="muted">Garde cet écran ouvert et le téléphone allumé, sinon ta position n'est plus envoyée.</p>
      ${blocRegles(REGLES)}
    </div>
    <div class="jx-pied">
      ${libre && !cache && !reclame ? (ui.choix === "touche"
        ? h`<button class="btn btn-primary btn-block" ${coup({ type: "touche" })}>Oui, on m'a attrapé</button><button class="btn btn-ghost btn-small" data-choix="touche">Annuler</button>`
        : h`<button class="btn btn-ghost btn-block" data-choix="touche">Je suis attrapé</button>`) : ""}
      ${!ui.hote ? "" : ui.choix === "arreter"
        ? h`<button class="btn btn-primary btn-block" ${coup({ type: "arreter" })}>Oui, arrêter pour tout le monde</button><button class="btn btn-ghost btn-small" data-choix="arreter">Annuler</button>`
        : h`<button class="btn btn-ghost btn-small" data-choix="arreter">Arrêter la partie</button>`}
    </div>`;
}

function fin(view, me, ui) {
  const b = view.bilan;
  const gagne = !view.aborted && (b.roles[me] === "loup" ? view.gagnant === "loups" : b.vivants.includes(me));
  const [titre, detail] = view.aborted ? ["Partie arrêtée", "Aucun point n'est compté."]
    : view.gagnant === "chats" ? ["Les chats gagnent 🐱", `Il restait ${pluriel(b.vivants.length, "chat")} en jeu.`]
      : ["Les loups gagnent 🐺", "Tous les chats sont hors-jeu."];
  const etat = (uid) => {
    if (b.roles[uid] === "loup") return pluriel(b.captures[uid] || 0, "attrapé");
    return b.vivants.includes(uid) ? "libre" : "hors-jeu";
  };
  return h`
    <div class="jx-corps">
      <section class="jx-question"><h2>${titre}</h2>
        <p>${gagne ? "Bravo, tu as gagné ! " : ""}${detail}</p></section>
      <ol class="jx-tableau">${view.players.map((p) => h`
        <li><span>${b.roles[p.uid] === "loup" ? "🐺" : "🐱"} ${p.pseudo}${p.uid === me ? " (toi)" : ""}</span><strong>${etat(p.uid)}</strong></li>`)}</ol>
    </div>
    <div class="jx-pied">${piedFin(ui.hote)}</div>`;
}

// ----------------------------------------------------------------
//  Suivi GPS, liste et carte (sur chaque téléphone)
// ----------------------------------------------------------------
let suivi = null; // un seul suivi à la fois, pour la partie en cours
const GPS = { enableHighAccuracy: true, maximumAge: 5000, timeout: 8000 };
const GPS_TROP_LONG = 3; // code d'erreur du navigateur : pas de réponse à temps

function demarrerSuivi(racine, me, hand, ui) {
  const s = {
    racine, me, hand, debut: hand.debut, sessionId: ui.sessionId, db: ui.db, envoyer: ui.envoyer, notify: ui.notify,
    view: null, moi: null, equipe: {}, pings: {}, dernierePos: 0, dernierPing: 0,
    dehors: null, dehorsDepuis: 0, elimine: false, efface: false, carte: null, calque: null, cleCarte: "", alerteGps: false, unsubs: []
  };
  const lire = (chemin, champ) => s.unsubs.push(onValue(ref(s.db, `chase/${s.sessionId}/${chemin}`), (snap) => {
    s[champ] = snap.val() || {};
    if (suivi === s) dessiner(s);
  }, (err) => signalerErreur(s, "Positions illisibles : " + err.message)));
  lire(`pos/${hand.role}`, "equipe");
  if (hand.role === "loup") lire("pings", "pings");

  s.minuterie = setInterval(() => tic(s), 1000);
  if (navigator.geolocation) {
    s.watchId = navigator.geolocation.watchPosition((p) => surPosition(s, p), (err) => {
      if (s.moi && err.code === GPS_TROP_LONG) return; // téléphone immobile
      if (!s.alerteGps) s.notify("Position introuvable. Active la localisation et autorise-la pour ce site.", 6000);
      s.alerteGps = true;
    }, GPS);
  } else {
    s.notify("Ce téléphone ne donne pas sa position.", 6000);
  }
  ouvrirCarte(s);
  return s;
}

function arreterSuivi() {
  const s = suivi;
  if (!s) return;
  suivi = null;
  clearInterval(s.minuterie);
  if (s.watchId !== undefined) navigator.geolocation.clearWatch(s.watchId);
  s.unsubs.forEach((u) => u());
  if (s.carte) s.carte.remove();
}

// À la fin de la partie, Firebase refuse les positions juste avant que l'écran change :
// on ne montre l'erreur que si la partie continue.
function signalerErreur(s, texte) {
  setTimeout(() => { if (suivi === s) s.notify(texte, 6000); }, 2000);
}

const estLibre = (s) => s.hand.role === "chat" && s.view.vivants.includes(s.hand.alias);
const envoie = (s) => s.hand.role === "loup" || estLibre(s);

function majSuivi(view) {
  const s = suivi;
  s.view = view;
  if (!envoie(s) && !s.efface) {
    s.efface = true;
    effacerMaPosition(s);
  }
  tic(s);
}

function effacerMaPosition(s) {
  remove(ref(s.db, `chase/${s.sessionId}/pos/${s.hand.role}/${s.me}`)).catch(() => {});
  if (s.hand.role === "chat") remove(ref(s.db, `chase/${s.sessionId}/pings/${s.hand.alias}`)).catch(() => {});
}

function surPosition(s, p) {
  if (suivi !== s) return;
  s.alerteGps = false;
  s.moi = { lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy || 0, t: Date.now() };
  if (envoie(s) && Date.now() - s.dernierePos >= POS_MIN_MS) envoyerPos(s);
  tic(s);
}

// Chaque seconde : temps restant, sortie de zone, signal pour les loups.
function tic(s) {
  if (suivi !== s) return;
  if (s.moi && estLibre(s)) {
    verifierZone(s);
    const dehorsDepuis = s.dehors ? Date.now() - s.dehorsDepuis : 0;
    if (dehorsDepuis > SORTIE_MAX_MS && !s.elimine) {
      s.elimine = true;
      s.envoyer({ type: "eliminer" });
    }
    const intervalle = dehorsDepuis > SORTIE_SIGNAL_MS ? PING_SORTIE_MS : PING_MS;
    if (s.view.phase === "jeu" && Date.now() - s.dernierPing >= intervalle) {
      s.dernierPing = Date.now();
      const envoi = () => { if (suivi === s && estLibre(s)) { envoyerPing(s); envoyerPos(s); } };
      if (Date.now() - s.moi.t < 10000) { envoi(); return dessiner(s); }
      // Position un peu ancienne : on la redemande. Un téléphone immobile ne répond pas toujours : la dernière est
      // alors encore bonne. Si le GPS est coupé, elle garde son heure et les loups la voient vieillir.
      navigator.geolocation.getCurrentPosition((p) => { surPosition(s, p); envoi(); }, (err) => {
        if (err.code === GPS_TROP_LONG) s.moi.t = Date.now();
        envoi();
      }, GPS);
    }
  }
  dessiner(s);
}

const point = (s) => ({ lat: s.moi.lat, lng: s.moi.lng, dehors: Boolean(s.dehors), t: s.moi.t });

function envoyerPos(s) {
  s.dernierePos = Date.now();
  set(ref(s.db, `chase/${s.sessionId}/pos/${s.hand.role}/${s.me}`), { ...point(s), alias: s.hand.alias, nom: s.hand.nom })
    .catch((err) => signalerErreur(s, "Position non envoyée : " + err.message));
}

function envoyerPing(s) {
  set(ref(s.db, `chase/${s.sessionId}/pings/${s.hand.alias}`), s.view.anonyme ? point(s) : { ...point(s), nom: s.hand.nom })
    .catch((err) => signalerErreur(s, "Signal non envoyé : " + err.message));
}

function verifierZone(s) {
  const { zone } = s.hand;
  // On laisse une marge selon la précision du GPS, pour ne pas éliminer un chat à tort.
  const dehors = distance(s.moi, zone) > zone.rayon + Math.min(s.moi.precision, 30);
  if (dehors === s.dehors) return;
  s.dehors = dehors;
  s.dehorsDepuis = Date.now();
  // Au premier passage aussi : après un rechargement, le maître du jeu a peut-être l'ancien état.
  if (dehors !== s.view.dehors.includes(s.hand.alias)) s.envoyer({ type: "zone", dehors });
}

// ----- Calculs et textes -----
function distance(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(x));
}
const metres = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);
function ilYA(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `il y a ${s} s` : `il y a ${Math.floor(s / 60)} min`;
}

// ----- Liste -----
function dessiner(s) {
  if (!s.view) return;
  const temps = s.racine.querySelector(".cg-temps");
  const liste = s.racine.querySelector(".cg-liste");
  if (!temps || !liste) return;
  const reste = Math.max(0, Math.ceil((s.view.fin - Date.now()) / 1000));
  temps.textContent = `${Math.floor(reste / 60)}:${String(reste % 60).padStart(2, "0")}`;

  const v = s.view, loup = s.hand.role === "loup";
  const parNom = (a, b) => a.nom.localeCompare(b.nom, "fr", { numeric: true });
  const equipe = Object.entries(s.equipe)
    .filter(([uid, p]) => uid !== s.me && (loup || v.vivants.includes(p.alias)))
    .map(([uid, p]) => ({ id: uid, nom: p.nom, p, couleur: loup ? "#a855f7" : "#f5b942" })).sort(parNom);
  const chats = Object.entries(s.pings).filter(([alias]) => v.vivants.includes(alias))
    .map(([alias, p]) => ({ id: alias, nom: p.nom || etiquetteChat(v, alias), p, couleur: "#ef4444" })).sort(parNom);

  afficher(liste, h`
    ${loup ? h`<h3>Les chats</h3>${chats.map((x) => ligne(s, x, true))}${chats.length ? "" : h`<p class="muted">Aucun signal pour l'instant.</p>`}` : ""}
    ${loup && !equipe.length ? "" : h`<h3>${loup ? "Les autres loups" : "Les autres chats"}</h3>${equipe.map((x) => ligne(s, x, false))}`}
    ${!loup && !equipe.length ? h`<p class="muted">Aucune position reçue pour l'instant.</p>` : ""}`);
  dessinerCarte(s, [...chats, ...equipe]);
}

function ligne(s, x, attrapable) {
  const age = Date.now() - x.p.t;
  const loin = s.moi ? distance(s.moi, x.p) : Infinity;
  const detail = [x.p.dehors && "hors zone", s.moi && `à ${metres(loin)}`, ilYA(age)].filter(Boolean).join(" · ");
  const attente = s.view.reclamations.includes(x.id);
  const proche = loin <= PROCHE_M && age < PING_VALIDE_MS;
  return h`<div class="cg-ligne" data-cle="${x.id}"><strong>${x.nom}</strong><small>${detail}</small>${!attrapable ? "" : attente
    ? h`<button class="btn btn-ghost btn-small" disabled>On attend sa réponse</button>`
    : h`<button class="btn btn-small ${proche ? "btn-primary" : "btn-ghost"}" ${coup({ type: "attraper", alias: x.id })} ${proche ? "" : h`disabled`}>${proche ? "Attrapé !" : "Trop loin"}</button>`}</div>`;
}

// ----- Carte (Leaflet + OpenStreetMap, chargée seulement pour ce jeu) -----
const LEAFLET = "https://unpkg.com/leaflet@1.9.4/dist/leaflet";
let chargement = null;
function chargerLeaflet() {
  chargement = chargement || new Promise((ok, ko) => {
    const echec = () => { chargement = null; ko(new Error("Carte non chargée")); };
    const css = Object.assign(document.createElement("link"), {
      rel: "stylesheet", href: `${LEAFLET}.css`, crossOrigin: "anonymous", onerror: echec,
      integrity: "sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H"
    });
    const js = Object.assign(document.createElement("script"), {
      src: `${LEAFLET}.js`, crossOrigin: "anonymous", onerror: echec, onload: () => ok(window.L),
      integrity: "sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH"
    });
    document.head.append(css, js);
  });
  return chargement;
}

async function ouvrirCarte(s) {
  try {
    const L = await chargerLeaflet();
    const boite = s.racine.querySelector(".cg-carte");
    if (suivi !== s || !boite) return;
    const { lat, lng, rayon } = s.hand.zone;
    // Dans un bloc à part : l'affichage remet les classes de .cg-carte à chaque mise à jour.
    const fond = document.createElement("div");
    boite.replaceChildren(fond);
    s.carte = L.map(fond).setView([lat, lng], 15);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    }).addTo(s.carte);
    const zone = L.circle([lat, lng], { radius: rayon, color: "#c2410c", weight: 3, fillOpacity: 0.06 }).addTo(s.carte);
    s.carte.fitBounds(zone.getBounds());
    s.calque = L.layerGroup().addTo(s.carte);
    dessiner(s);
  } catch (_) {
    const boite = s.racine.querySelector(".cg-carte");
    if (suivi !== s || !boite) return;
    boite.textContent = "Carte indisponible. La liste ci-dessous reste à jour.";
  }
}

function dessinerCarte(s, points) {
  if (!s.calque) return;
  const tous = s.moi ? [...points, { nom: "Toi", p: s.moi, couleur: "#3b82f6" }] : points;
  const cle = JSON.stringify(tous.map((x) => [x.nom, x.p.lat, x.p.lng]));
  if (cle === s.cleCarte) return;
  s.cleCarte = cle;
  s.calque.clearLayers();
  for (const x of tous) {
    window.L.circleMarker([x.p.lat, x.p.lng], { radius: 9, color: "#111", weight: 2, fillColor: x.couleur, fillOpacity: 1 })
      .bindTooltip(document.createTextNode(x.nom), { permanent: true, direction: "top", offset: [0, -8] }).addTo(s.calque); // texte brut
  }
}
