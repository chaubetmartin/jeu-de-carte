// Vérifie les règles de Mouton Mouton, Codename, Trace, Autoroute, Pyramide, Blind test, Roulette russe et La Bombe.
import mouton from "../js/games/mouton.js";
import nomdecode, { tropProche } from "../js/games/nomdecode.js";
import { trace, autoroute } from "../js/games/trace.js";
import blindtest from "../js/games/blindtest.js";
import pyramide from "../js/games/pyramide.js";
import roulette from "../js/games/roulette.js";
import bombe from "../js/games/bombe.js";
import cachecache from "../js/games/cachecache.js";
import poker, { evaluer, comparer, decouperPots, totalJetons } from "../js/games/poker.js";
import { THEMES } from "../js/contenu/themes.js";
import { normaliser } from "../js/mots.js";
import { MOTS } from "../js/contenu/mots.js";
import { QUESTIONS } from "../js/contenu/questions.js";

const joueurs = (n) => Array.from({ length: n }, (_, i) => ({ uid: "u" + i, pseudo: "J" + i }));
function egal(recu, attendu, quoi = "") {
  const a = JSON.stringify(recu), b = JSON.stringify(attendu);
  if (a !== b) throw new Error(`${quoi} attendu ${b}, reçu ${a}`);
}
// Comme dans l'appli, l'état passe par du texte JSON entre deux coups.
function partie(jeu, n) {
  const p = { st: jeu.create(joueurs(n)) };
  p.jouer = (uid, type, plus = {}) => {
    p.st = JSON.parse(JSON.stringify(p.st));
    const r = jeu.move(p.st, uid, { type, tour: p.st.tour, ...plus });
    if (r.error) throw new Error(r.error);
  };
  p.refuse = (uid, type, plus) => {
    const avant = JSON.stringify(p.st);
    try { p.jouer(uid, type, plus); } catch { return egal(JSON.stringify(p.st), avant, "état modifié"); }
    throw new Error(`« ${type} » aurait dû être refusé ${JSON.stringify(plus || "")}`);
  };
  return p;
}

function chasse(n) {
  const p = partie(cachecache, n);
  cachecache.advance(p.st); // fin de l'avance des chats
  p.loup = Object.keys(p.st.roles).find((u) => p.st.roles[u] === "loup");
  return p;
}

const tests = {
  // ----- Mouton Mouton -----
  "Mouton : majorité et mouton noir"() {
    const p = partie(mouton, 4);
    ["Les Éléphants", "elephant", "l’éléphant !", "lion"].forEach((texte, i) => p.jouer("u" + i, "repondre", { texte }));
    p.jouer("u0", "valider");
    egal(["u0", "u1", "u2", "u3"].map((u) => p.st.scores[u] || 0), [1, 1, 1, 0]);
    egal(p.st.noir, "u3");
  },
  "Mouton : égalité et réponses toutes différentes"() {
    for (const reponses of [["a1", "a1", "b1", "b1"], ["a1", "b1", "c1", "d1"]]) {
      const p = partie(mouton, 4);
      reponses.forEach((texte, i) => p.jouer("u" + i, "repondre", { texte }));
      p.jouer("u0", "valider");
      egal([p.st.scores, p.st.noir], [{}, null]);
    }
  },
  "Mouton : les réponses restent secrètes"() {
    const p = partie(mouton, 3);
    p.jouer("u0", "repondre", { texte: "secretissime" });
    egal(JSON.stringify(mouton.view(p.st)).includes("secretissime"), false);
    egal(JSON.stringify(mouton.hands(p.st).u1).includes("secretissime"), false);
    egal(mouton.hands(p.st).u0.texte, "secretissime");
  },
  "Mouton : regrouper, annuler, réservé au maître"() {
    const p = partie(mouton, 3);
    ["vélo", "bicyclette", "train"].forEach((texte, i) => p.jouer("u" + i, "repondre", { texte }));
    p.refuse("u1", "valider");
    p.jouer("u0", "fusionner", { a: "velo", b: "bicyclette" });
    egal(p.st.groupes.length, 2);
    p.jouer("u0", "separer");
    egal(p.st.groupes.length, 3);
  },
  "Mouton : pas de victoire avec le mouton noir"() {
    const p = partie(mouton, 4);
    p.st.scores = { u0: 7, u1: 7 };
    p.st.noir = "u0";
    for (let i = 0; i < 4; i++) p.jouer("u" + i, "repondre", { texte: "x1" });
    p.jouer("u0", "valider");
    egal([p.st.phase, p.st.gagnants], ["over", ["u1"]]);
  },
  "Mouton : un départ débloque la manche"() {
    const p = partie(mouton, 3);
    p.jouer("u0", "repondre", { texte: "x1" });
    p.jouer("u1", "repondre", { texte: "x1" });
    mouton.playerLeft(p.st, "u2");
    egal(p.st.phase, "revelation");
  },

  // ----- Trace et Autoroute -----
  "Trace : parcours après une erreur"() {
    const p = partie(trace, 2);
    const tirer = (annonce, carte) => { p.st.paquet.push(carte); p.jouer("u0", "annoncer", { annonce }); };
    tirer("rouge", "7H");
    tirer("plus", "JS");
    tirer("moins", "AS"); // raté : l'as recouvre le valet
    egal([p.st.trace, p.st.reussies, trace.view(p.st).repere], [["7H", "AS"], 2, 0]);
    p.refuse("u0", "annoncer", { annonce: "rouge" });
    p.refuse("u1", "annoncer", { annonce: "plus" });
    tirer("plus", "10S");
    tirer("moins", "5S");
    egal(p.st.trace, ["10S", "5S"]);
    tirer("plus", "6S");
    tirer("plus", "8S");
    tirer("plus", "9S");
    egal([p.st.trace, p.st.phase], [["10S", "5S", "6S", "8S", "9S"], "reussi"]);
    p.jouer("u0", "suivant");
    egal([p.st.actif, p.st.trace], ["u1", []]);
  },
  "Trace : couleur fausse, égalité, double appui"() {
    const p = partie(trace, 2);
    p.st.paquet.push("5H", "5S");
    p.jouer("u0", "annoncer", { annonce: "rouge" });
    egal([p.st.trace, p.st.reussies], [["5S"], 0]);
    p.jouer("u0", "annoncer", { annonce: "plus" });
    egal([p.st.trace, p.st.rates.u0], [["5H"], 2]);
    p.jouer("u0", "annoncer", { annonce: "plus", tour: p.st.tour - 1 });
    egal(p.st.rates.u0, 2);
  },
  "Trace : départ, report et fin"() {
    const p = partie(trace, 3);
    p.jouer("u0", "reporter");
    egal(p.st.actif, "u1");
    trace.playerLeft(p.st, "u1");
    egal(p.st.actif, "u2");
    for (const u of ["u2", "u0"]) { p.st.phase = "reussi"; p.jouer(u, "suivant"); }
    egal(p.st.phase, "over");
  },
  "Trace : seul, du début à la fin"() {
    const p = partie(trace, 1);
    ["2H", "3H", "4H", "5H", "6H"].forEach((carte, i) => {
      p.st.paquet.push(carte);
      p.jouer("u0", "annoncer", { annonce: i ? "plus" : "rouge" });
    });
    egal(trace.view(p.st).suivant, null);
    p.jouer("u0", "suivant");
    egal([p.st.phase, p.st.finis], ["over", ["u0"]]);
  },
  "Autoroute : 10 cases"() {
    const p = partie(autoroute, 2);
    ["2H", "3H", "4H", "5H", "6H", "7H", "8H", "9H", "10H", "JH"].forEach((carte, i) => {
      egal(p.st.phase, "play");
      p.st.paquet.push(carte);
      p.jouer("u0", "annoncer", { annonce: i ? "plus" : "rouge" });
    });
    egal(p.st.phase, "reussi");
  },

  // ----- Codename -----
  "Codename : 9, 8, 7 et 1 cartes, couleurs secrètes"() {
    const p = code();
    const compte = (role) => p.st.cartes.filter((c) => c.role === role).length;
    egal([compte(p.st.equipe), compte("neutre"), compte("noire"), new Set(p.st.cartes.map((c) => c.mot)).size], [9, 7, 1, 25]);
    egal(nomdecode.view(p.st).cartes.some((c) => c.role), false);
    const mains = nomdecode.hands(p.st);
    egal([mains.u0.roles.length, mains.u1, mains.u2.roles.length, mains.u3], [25, null, 25, null]);
  },
  "Codename : pas de supplément sans retard"() {
    const p = code(), e = p.st.equipe;
    p.indice(2);
    p.reveler(e);
    egal(p.st.equipe, e);
    p.reveler(e);
    egal([p.st.equipe !== e, p.st.retard], [true, { rouge: 0, bleu: 0 }]);
  },
  "Codename : une carte supplémentaire avec du retard"() {
    const p = code(), e = p.st.equipe;
    p.indice(3);
    p.refuse(p.agent(), "finir");
    p.reveler(e);
    p.jouer(p.agent(), "finir");
    egal(p.st.retard[e], 2);
    p.indice(1); p.reveler(p.st.equipe); // l'adversaire joue
    p.indice(1);
    p.reveler(e);
    egal(p.st.equipe, e);
    p.reveler(e);
    egal([p.st.equipe !== e, p.st.retard[e]], [true, 1]);
  },
  "Codename : une erreur termine le tour et crée du retard"() {
    const p = code(), e = p.st.equipe;
    p.indice(2);
    p.refuse(p.capitaine(), "reveler", { carte: 0 });
    p.reveler("neutre");
    egal([p.st.equipe !== e, p.st.retard[e]], [true, 2]);
  },
  "Codename : carte noire et victoire"() {
    let p = code(), e = p.st.equipe;
    p.indice(1);
    p.reveler("noire");
    egal([p.st.phase, p.st.gagnant !== e], ["over", true]);
    p = code(); e = p.st.equipe;
    p.indice(9);
    for (let i = 0; i < 9; i++) p.reveler(e);
    egal([p.st.phase, p.st.gagnant], ["over", e]);
  },
  "Codename : refus par le capitaine adverse"() {
    const p = code();
    const adverse = p.st.capitaines[p.st.equipe === "rouge" ? "bleu" : "rouge"];
    p.indice(2);
    p.refuse(p.capitaine(), "refuser");
    p.refuse(p.agent(), "refuser");
    p.jouer(adverse, "refuser");
    egal([p.st.indice, p.st.historique], [null, []]);
    p.indice(2);
    p.reveler(p.st.equipe);
    p.refuse(adverse, "refuser");
  },
  "Codename : indices interdits et permis"() {
    const p = code();
    p.st.cartes.forEach((c) => (c.mot = "Xylophone"));
    ["Dé", "Pomme", "Glace", "Sous-marin", "Feuille", "Téléphone", "Mine"].forEach((m, i) => (p.st.cartes[i].mot = m));
    p.st.cartes[1].revele = true; // un mot révélé reste sur la table
    for (const mot of ["pommes", "deux mots", "", "dés", "pommeau", "glacier", "marin", "phone", "portefeuille", "SNCF", "tgv", "S.O.S", "R2D2", "PLAGE", "!"])
      p.refuse(p.capitaine(), "indice", { mot, nombre: 1 });
    for (const nombre of [0, 10, -1, "", 1.5]) p.refuse(p.capitaine(), "indice", { mot: "zigzag", nombre });
    for (const mot of ["dédale", "lumineux", "arc-en-ciel", "Été", "aujourd'hui"]) {
      p.jouer(p.capitaine(), "indice", { mot, nombre: "1" });
      p.st.indice = null;
    }
    egal(tropProche("plage", "Pluie"), false);
  },
  "Codename : départs et nouvelle partie"() {
    const p = code();
    const equipes = p.st.equipes;
    egal(nomdecode.again(p.st, p.st.players).equipes, equipes);
    nomdecode.playerLeft(p.st, "u1");
    egal([p.st.phase, p.st.gagnant], ["over", null]);
  },

  // ----- La Pyramide -----
  "Pyramide : les quatre prédictions"() {
    const p = pyra();
    // Manche 1 : u0 juste, donne à u2. u1 et u2 ratent.
    p.predire("rouge", "8H");
    egal([p.st.file[0], p.st.mise], ["u0", 1]);
    p.refuse("u0", "donner", { cible: "u0" });
    p.jouer("u0", "donner", { cible: "u2" });
    p.refuse("u0", "predire", { annonce: "rouge" });
    p.predire("rouge", "8S");
    p.predire("noir", "8D");
    egal([p.st.donnes, p.st.pris, p.st.manche], [{ u0: 1 }, { u2: 2, u1: 1 }, 2]);
    // Manche 2 : égal est juste, plus et moins ratent sur une égalité.
    p.predire("egal", "8C");
    p.jouer("u0", "donner", { cible: "u1" });
    p.predire("plus", "8C");
    p.predire("plus", "AS"); // l'as est le plus fort
    p.jouer("u2", "donner", { cible: "u1" });
    egal(p.st.pris, { u2: 2, u1: 7 });
    // Manche 3 : u0 a deux 8, rien n'est « entre ». Une borne compte en dehors.
    p.predire("entre", "8S");
    p.predire("dehors", "8H");
    p.jouer("u1", "donner", { cible: "u0" });
    p.predire("entre", "KS");
    p.jouer("u2", "donner", { cible: "u0" });
    egal(p.st.pris.u0, 9);
    // Manche 4 : couleur exacte.
    p.predire("S", "2C");
    p.predire("H", "2H");
    p.jouer("u1", "donner", { cible: "u2" });
    p.predire("D", "2H");
    egal([p.st.phase, p.st.pris], ["memo", { u2: 10, u1: 7, u0: 13 }]);
  },
  "Pyramide : cartes cachées même pour leur propriétaire"() {
    const p = pyra().jusqua("pyramide");
    const v = pyramide.view(p.st);
    egal([Object.values(v.cartes).flat().some(Boolean), v.pyramide.length, v.bluffs], [false, 1, null]);
  },
  "Pyramide : mises par rangée"() {
    for (const [format, attendu] of [["classique", "1,1,1,1,1,2,2,2,2,3,3,3,4,4,5"], ["express", "1,1,1,2,2,3"]]) {
      const p = pyra(3, format).jusqua("pyramide");
      const mises = [];
      for (;;) {
        const avant = p.st.pris.u1 || 0;
        p.annonce("u0", "u1");
        p.jouer("u1", "accepter", { id: p.st.annonceId });
        mises.push(p.st.pris.u1 - avant);
        p.jouer("u0", "retourner");
        if (p.st.phase !== "pyramide") break;
      }
      egal([mises.join(), p.st.phase], [attendu, "devinettes"]);
    }
  },
  "Pyramide : accepter un bluff, contester un vrai, démasquer"() {
    const p = pyra().jusqua("pyramide");
    p.st.pyramide[0] = "9S";
    p.st.cartes = { u0: ["9H", "2S", "9C", "4S"], u1: ["3H", "3S", "3D", "3C"], u2: ["KH", "KS", "KD", "KC"] };
    p.st.pris = {}; p.st.donnes = {};
    p.annonce("u1", "u2"); // bluff
    p.refuse("u1", "annoncer", { cible: "u0" }); // une annonce à la fois
    p.refuse("u0", "retourner");
    p.refuse("u0", "accepter", { id: p.st.annonceId });
    p.jouer("u2", "accepter", { id: p.st.annonceId });
    egal([p.st.pris, p.st.donnes, p.st.bluffs], [{ u2: 1 }, { u1: 1 }, { u1: 1 }]);

    p.annonce("u0", "u2"); // vrai, contesté : u2 prend le double
    let id = p.st.annonceId;
    p.refuse("u0", "annoncer", { cible: "u1" });
    p.jouer("u2", "contester", { id });
    p.jouer("u0", "montrer", { id, carte: 0 });
    egal([p.st.pris.u2, p.st.donnes.u0, pyramide.view(p.st).cartes.u0], [3, 2, ["9H", null, null, null]]);

    p.annonce("u0", "u2"); // la même carte ne sert pas deux fois, une mauvaise carte fait perdre
    id = p.st.annonceId;
    p.jouer("u2", "contester", { id });
    p.refuse("u0", "montrer", { id, carte: 0 });
    p.jouer("u0", "montrer", { id, carte: 1 });
    egal([p.st.pris.u0, p.st.donnes.u2], [2, 2]);

    p.annonce("u1", "u0"); // bluff assumé
    id = p.st.annonceId;
    p.jouer("u0", "contester", { id });
    p.jouer("u1", "renoncer", { id });
    egal([p.st.pris.u1, p.st.bluffs], [2, { u1: 1 }]);

    p.jouer("u0", "retourner"); // les cartes montrées se recachent
    egal(pyramide.view(p.st).cartes.u0, [null, null, null, null]);
  },
  "Pyramide : plusieurs annonces en même temps"() {
    const p = pyra().jusqua("pyramide");
    p.annonce("u0", "u2");
    p.annonce("u1", "u2");
    p.annonce("u2", "u0");
    egal(p.st.annonces.length, 3);
    pyramide.playerLeft(p.st, "u2");
    egal(p.st.annonces.length, 0);
  },
  "Pyramide : devinettes et bilan"() {
    const p = pyra().jusqua("devinettes");
    p.st.cartes.u0 = ["9H", "2S", "JC", "4S"];
    p.st.pris = {}; p.st.donnes = {};
    const deviner = (u, c) => p.jouer(u, "deviner", { valeur: c.slice(0, -1), couleur: c.slice(-1) });
    deviner("u0", "9H"); // exact : donne 1
    p.jouer("u0", "donner", { cible: "u1" });
    deviner("u0", "2H"); // valeur seule : rien
    deviner("u0", "QC"); // couleur seule : raté, prend 3
    p.refuse("u1", "deviner", { valeur: "2", couleur: "S" });
    deviner("u0", "4S");
    p.jouer("u0", "donner", { cible: "u1" });
    egal([p.st.donnes, p.st.pris, p.st.file[0], p.st.numero], [{ u0: 5 }, { u1: 5, u0: 3 }, "u1", 0]);
    for (let i = 0; i < 40 && p.st.phase !== "over"; i++) p.jouer("u0", "remplacer");
    const v = pyramide.view(p.st);
    egal([v.phase, Object.values(v.cartes).flat().every(Boolean)], ["over", true]);
  },
  "Pyramide : départs, double appui et grandes tables"() {
    const p = pyra();
    pyramide.playerLeft(p.st, "u1");
    egal(p.st.file, ["u0", "u2"]);
    const vieux = p.st.tour;
    p.predire("rouge", "2S");
    p.jouer("u0", "predire", { annonce: "rouge", tour: vieux });
    egal(p.st.cartes.u0.length, 1);
    pyramide.playerLeft(p.st, "u2"); // plus qu'un joueur
    egal(p.st.phase, "over");
    const grand = pyra(12).jusqua("over");
    egal(Object.values(grand.st.cartes).every((c) => c.length === 4 && c.every(Boolean)), true);
    const toutes = [...pyra(9).jusqua("over").st.pyramide];
    egal(new Set(toutes).size, 15);
  },

  // ----- Blind test -----
  "Blind test : buzz, jugement et points"() {
    const p = blind();
    const [a, b, c] = p.autres();
    p.refuse(a, "lancer");
    const vieux = p.st.tour;
    p.jouer(p.st.dj, "lancer");
    p.jouer(a, "buzzer", { tour: vieux }); // appui en retard, ignoré
    egal(p.st.buzz, null);
    p.refuse(p.st.dj, "buzzer");
    const tour = p.st.tour;
    p.jouer(a, "buzzer");
    p.jouer(b, "buzzer", { tour }); // arrivé juste après : trop tard
    egal(p.st.buzz, a);
    p.refuse(a, "juger", { verdict: "deux" });
    p.jouer(p.st.dj, "juger", { verdict: "faux" });
    p.refuse(a, "buzzer"); // bloqué
    p.jouer(b, "buzzer");
    p.jouer(p.st.dj, "juger", { verdict: "titre" });
    egal([p.st.phase, p.st.scores], ["ecoute", { [b]: 1 }]);
    p.jouer(c, "buzzer");
    p.refuse(p.st.dj, "juger", { verdict: "deux" }); // le titre est déjà trouvé
    p.jouer(p.st.dj, "juger", { verdict: "artiste" });
    egal([p.st.phase, p.st.scores], ["bilan", { [b]: 1, [c]: 1 }]);
  },
  "Blind test : tout le monde bloqué termine le morceau"() {
    const p = blind();
    p.jouer(p.st.dj, "lancer");
    for (const u of p.autres()) { p.jouer(u, "buzzer"); p.jouer(p.st.dj, "juger", { verdict: "faux" }); }
    egal([p.st.phase, p.st.scores], ["bilan", {}]);
  },
  "Blind test : chacun est DJ autant de fois"() {
    const p = blind(4, 2), djs = {};
    while (p.st.phase !== "over") {
      const dj = p.st.dj;
      djs[dj] = (djs[dj] || 0) + 1;
      p.jouer(dj, "lancer");
      p.jouer(dj, "abandonner");
      p.jouer(dj, "suivant");
    }
    egal([djs.u0, djs.u1, djs.u2, djs.u3, p.st.morceau], [2, 2, 2, 2, 8]);
  },
  "Blind test : départs et DJ absent"() {
    let p = blind();
    const dj = p.st.dj;
    blindtest.playerLeft(p.st, dj);
    egal([p.st.dj !== dj, p.st.phase, p.st.morceau, p.st.total, p.st.file.includes(dj)], [true, "pret", 1, 3, false]);
    p.jouer(p.st.dj, "lancer");
    const [a] = p.autres();
    p.jouer(a, "buzzer");
    blindtest.playerLeft(p.st, a); // celui qui avait buzzé s'en va
    egal([p.st.phase, p.st.buzz], ["ecoute", null]);
    p = blind();
    const premier = p.st.dj;
    p.refuse("u1", "changer_dj");
    p.jouer("u0", "changer_dj");
    egal([p.st.dj !== premier, p.st.morceau], [true, 2]);
  },

  // ----- Roulette russe -----
  "Roulette : compte des tirs, explosion et recharge"() {
    for (let essai = 0; essai < 200; essai++) {
      const p = partie(roulette, 3);
      const passages = [];
      while (p.st.phase !== "boum") {
        const actif = p.st.file[0];
        egal(p.st.tirs, passages.length, "tirs");
        passages.push(actif);
        p.jouer(actif, "tourner");
        egal(p.st.phase, "tourne");
        roulette.advance(p.st);
      }
      egal([p.st.perdant, p.st.tirs], [passages.at(-1), passages.length]); // le tir fatal compte
      passages.forEach((u, i) => i >= 3 && egal(u, passages[i - 3], "ordre"));
      const perdant = p.st.perdant;
      p.refuse(["u1", "u2"].find((u) => u !== perdant), "recharger");
      p.jouer(perdant, "recharger");
      egal([p.st.phase, p.st.tirs, p.st.file[0], p.st.file.length], ["pret", 0, perdant, 3]);
    }
  },
  "Roulette : 1 risque sur 6"() {
    let boums = 0;
    const n = 6000;
    for (let i = 0; i < n; i++) {
      const st = roulette.create(joueurs(2));
      roulette.move(st, st.file[0], { type: "tourner", tour: st.tour });
      roulette.advance(st);
      if (st.phase === "boum") boums++;
    }
    if (Math.abs(boums / n - 1 / 6) > 0.025) throw new Error(`${boums} explosions sur ${n}`);
  },
  "Roulette : tour, double appui et départs"() {
    const p = partie(roulette, 3);
    const [a, b, c] = p.st.file;
    const pasSonTour = [b, c].find((u) => u !== "u0");
    p.refuse(pasSonTour, "tourner");
    const tour = p.st.tour;
    p.jouer(a, "tourner");
    p.jouer(a, "tourner", { tour }); // double appui ignoré
    egal(p.st.phase, "tourne");
    roulette.playerLeft(p.st, a); // il s'enfuit pendant la rotation
    egal([p.st.phase, p.st.file], ["pret", [b, c]]);
    roulette.advance(p.st); // la minuterie finit quand même
    egal([p.st.phase, p.st.perdant], ["pret", null]);
    Object.assign(p.st, { phase: "boum", perdant: b });
    const q = { st: JSON.parse(JSON.stringify(p.st)) };
    q.st.players.push({ uid: "u9", pseudo: "J9" });
    q.st.file.push("u9");
    roulette.playerLeft(q.st, b); // le perdant s'enfuit
    egal([q.st.phase, q.st.tirs, q.st.file], ["pret", 0, ["u9", c].sort((x, y) => q.st.players.findIndex((j) => j.uid === x) - q.st.players.findIndex((j) => j.uid === y))]);
    roulette.playerLeft(p.st, b);
    egal(p.st.phase, "over");
  },

  // ----- La Bombe -----
  "Bombe : la mèche, l'envoi et l'explosion"() {
    for (let essai = 0; essai < 100; essai++) {
      const p = bomb();
      egal(p.st.resumeAt - Date.now() > 14000 && p.st.resumeAt - Date.now() <= 45000, true, "durée");
      egal(JSON.stringify(bombe.view(p.st)).includes(String(p.st.resumeAt)), false, "temps secret");
      const a = p.st.porteur, tour = p.st.tour;
      p.jouer(["u0", "u1", "u2", "u3"].find((u) => u !== a), "passer"); // il n'a pas la bombe : sans effet
      egal(p.st.porteur, a);
      p.jouer(a, "passer");
      const b = p.st.porteur;
      p.jouer(a, "passer", { tour }); // double appui
      egal([a !== b, p.st.porteur], [true, b]);
      p.jouer(b, "passer");
      egal(p.st.porteur !== a && p.st.porteur !== b, true, "pas de renvoi immédiat");
      const c = p.st.porteur;
      p.sonner();
      egal(p.st.phase, "gel");
      p.sonner();
      egal([p.st.phase, p.st.perdant, bombe.view(p.st).mise], ["boum", c, 1]);
    }
  },
  "Bombe : un envoi parti juste avant la fin compte encore"() {
    const p = bomb(), a = p.st.porteur;
    p.sonner();
    p.jouer(a, "passer");
    egal([p.st.phase, p.st.porteur !== a, p.st.resumeAt > Date.now() + 2000], ["jeu", true, true]);
    for (let i = 0; i < 10; i++) { p.sonner(); p.jouer(p.st.porteur, "passer"); }
    egal(p.st.resumeAt - Date.now() <= 600, true, "rallonge de plus en plus courte");
  },
  "Bombe : contester et voter"() {
    for (const [votes, refuse] of [[[false], true], [[true, true], false], [[true, false], true]]) {
      const p = bomb(4), de = p.st.porteur;
      p.jouer(de, "passer");
      const vers = p.st.porteur, reste = p.st.resumeAt - Date.now();
      const votants = p.st.players.map((x) => x.uid).filter((u) => u !== de);
      p.refuse(de, "contester");
      p.jouer(votants[0], "contester");
      egal(p.st.phase, "vote");
      p.refuse(de, "voter", { valide: true });
      votes.forEach((valide, i) => p.jouer(votants[i + 1], "voter", { valide }));
      egal([p.st.phase, p.st.porteur], ["jeu", refuse ? de : vers], JSON.stringify(votes));
      egal(Math.abs(p.st.resumeAt - Date.now() - reste) < 200, true, "la mèche reprend où elle en était");
      const tour = p.st.tour;
      p.jouer(votants[0], "contester"); // une seule contestation par réponse
      egal([p.st.phase, p.st.tour], ["jeu", tour]);
    }
    const p = bomb(4), de = p.st.porteur;
    p.jouer(de, "passer");
    p.jouer(p.st.porteur, "contester");
    p.sonner(); // personne d'autre ne vote : la contestation l'emporte
    egal([p.st.phase, p.st.porteur], ["jeu", de]);
  },
  "Bombe : mise, perdant et thèmes"() {
    const p = bomb(), mises = [], themes = new Set();
    for (let i = 0; i < 7; i++) {
      themes.add(p.st.theme);
      p.sonner(); p.sonner();
      mises.push(bombe.view(p.st).mise);
      const perdant = p.st.perdant;
      p.jouer(perdant, "suivant");
      egal([p.st.phase, p.st.porteur, p.st.theme], ["pret", perdant, null]);
      p.jouer(perdant, "allumer");
    }
    egal([mises, themes.size], [[1, 1, 1, 2, 2, 2, 3], 7]);
  },
  "Bombe : départs"() {
    let p = bomb(4);
    const a = p.st.porteur;
    bombe.playerLeft(p.st, a); p.publier();
    egal([p.st.phase, p.st.porteur !== a, p.st.resumeAt > Date.now()], ["jeu", true, true]);
    const b = p.st.porteur;
    p.jouer(b, "passer");
    p.jouer(p.st.porteur, "contester");
    bombe.playerLeft(p.st, b); p.publier(); // celui dont on juge la réponse s'en va
    egal([p.st.phase, p.st.envoi, p.st.players.some((x) => x.uid === p.st.porteur)], ["jeu", null, true]);
    bombe.playerLeft(p.st, p.st.porteur);
    egal([p.st.phase, p.st.resumeAt], ["over", null]);
  },

  "Contenu : pas de doublon"() {
    egal(new Set(THEMES.map(normaliser)).size, THEMES.length);
    egal(new Set(MOTS.map(normaliser)).size, MOTS.length);
    egal(new Set(QUESTIONS).size, QUESTIONS.length);
    egal(MOTS.length > 200 && QUESTIONS.length > 80, true);
  }
};

// Partie à 4 déjà lancée : u0 et u2 capitaines, u1 et u3 joueurs.
function code() {
  const p = partie(nomdecode, 4);
  [["rouge", true], ["rouge", false], ["bleu", true], ["bleu", false]].forEach(([equipe, capitaine], i) =>
    p.jouer("u" + i, "choisir", { equipe, capitaine }));
  p.jouer("u0", "commencer");
  p.capitaine = () => p.st.capitaines[p.st.equipe];
  p.agent = () => (p.st.equipe === "rouge" ? "u1" : "u3");
  p.indice = (nombre) => p.jouer(p.capitaine(), "indice", { mot: "zigzag", nombre });
  p.reveler = (role) => p.jouer(p.agent(), "reveler", { carte: p.st.cartes.findIndex((c) => c.role === role && !c.revele) });
  return p;
}

// Partie de Pyramide après le réglage.
function pyra(n = 3, format = "classique") {
  const p = partie(pyramide, n);
  p.refuse("u1", "regler", { format });
  p.jouer("u0", "regler", { format, unite: "gorgees" });
  p.predire = (annonce, carte) => { p.st.paquet.push(carte); p.jouer(p.st.file[0], "predire", { annonce }); };
  p.annonce = (de, cible) => p.jouer(de, "annoncer", { cible });
  p.jusqua = (phase) => {
    while (p.st.phase !== phase) p.jouer("u0", p.st.phase === "memo" || p.st.phase === "pyramide" ? "retourner" : "remplacer");
    return p;
  };
  return p;
}

// Blind test après le réglage.
function blind(n = 4, passages = 1) {
  const p = partie(blindtest, n);
  p.refuse("u1", "regler", { passages });
  p.jouer("u0", "regler", { passages: String(passages) });
  p.autres = () => p.st.players.map((x) => x.uid).filter((u) => u !== p.st.dj);
  return p;
}

// La Bombe, mèche allumée. publier() et sonner() imitent la minuterie de table.js.
function bomb(n = 4) {
  const p = partie(bombe, n), jouer = p.jouer;
  p.publier = () => { if (p.st.wait) { p.st.resumeAt = Date.now() + p.st.wait; p.st.wait = null; } };
  p.jouer = (...args) => { jouer(...args); p.publier(); };
  p.sonner = () => { p.st.resumeAt = null; bombe.advance(p.st); p.publier(); };
  p.refuse("u1", "regler", { unite: "gorgees" });
  p.jouer("u0", "regler", { unite: "gorgees" });
  p.jouer("u0", "allumer");
  return p;
}


// ----- Poker -----
Object.assign(tests, {
  "Poker : combinaisons et départages"() {
    const E = (m) => evaluer(m.split(" "));
    egal(E("AS KS QS JS 10S 2H 3D").nom, "Quinte flush royale");
    egal(E("KS KH KD 2C 2H 9D 9C").nom, "Full aux rois par les 9");
    egal(E("AS 2D 3H 4C 5S 9D KC").nom, "Quinte hauteur 5");
    egal(E("AS AH 8D 8C 5H 5D KC").nom, "Double paire as et 8");
    egal(comparer(E("AS AH KD 7C 5H 3D 2C").score, E("AS AD QD 7C 5H 3D 2C").score) > 0, true, "kicker");
  },
  "Poker : pots secondaires"() {
    egal(decouperPots({ a: 100, b: 300, c: 300, d: 50 }, ["a", "b", "c"]),
      [{ montant: 350, eligibles: ["a", "b", "c"] }, { montant: 400, eligibles: ["b", "c"] }]);
  },
  "Poker : les jetons ne se créent jamais"() {
    for (let g = 0; g < 40; g++) {
      const n = 2 + (g % 7);
      let st = poker.create(joueurs(n));
      for (let it = 0; it < 4000 && st.phase !== "over"; it++) {
        st = JSON.parse(JSON.stringify(st));
        const pot = st.phase === "pause" && st.apres === "main" ? 0 : Object.values(st.total).reduce((a, b) => a + b, 0);
        egal(Object.values(st.stacks).reduce((a, b) => a + b, 0) + pot, n * 1000, "total");
        for (const u in st.stacks) egal(totalJetons(st.jetons[u]), st.stacks[u], "détail");
        if (st.phase === "pause") { poker.advance(st); continue; }
        const u = st.actif, r = Math.random(), aSuivre = st.miseMax - (st.mise[u] || 0);
        const m = r < 0.15 ? "coucher" : r < 0.6 ? (aSuivre ? "suivre" : "parler") : r < 0.95 ? "relancer" : "tapis";
        let res = poker.move(st, u, { type: m, montant: st.miseMax + st.relanceMin, tour: st.tour });
        if (res.error) res = poker.move(st, u, { type: "tapis", tour: st.tour });
        if (res.error) throw new Error(res.error);
      }
    }
  },
  "Poker : échange à valeur égale, jamais plus"() {
    const p = partie(poker, 2);
    p.jouer("u0", "echanger", { valeur: 500, sens: "casser" });
    egal(p.st.jetons.u0[500], 0);
    egal(totalJetons(p.st.jetons.u0), p.st.stacks.u0);
    p.refuse("u0", "echanger", { valeur: 1, sens: "casser" });
    p.refuse("u1", "echanger", { valeur: 500, sens: "grouper" });
  },
  "Poker : chacun ne reçoit que ses cartes"() {
    const p = partie(poker, 3);
    const mains = poker.hands(p.st);
    egal(Object.values(mains).every((m) => m.length === 2), true);
    egal(JSON.stringify(poker.view(p.st)).includes(mains.u1[0] + '"'), false, "cartes visibles");
  },
  // ----- Chats et loups -----
  "Chats et loups : réglages, avance et fin au temps"() {
    const st = cachecache.create(joueurs(5), { taille: "grande", duree: "15", avance: "2", loups: "9", anonyme: "oui", centre: { lat: 48, lng: 2 } });
    egal([st.vivants.length, st.zone.rayon, st.anonyme, st.phase, st.wait], [2, 1000, true, "cache", 120000]);
    cachecache.advance(st);
    egal([st.phase, st.wait], ["jeu", 15 * 60000]);
    cachecache.advance(st);
    egal([st.phase, st.gagnant, st.wait], ["over", "chats", null]);
  },
  "Chats et loups : attraper, contester, confirmer"() {
    const p = chasse(4);
    const [a, b, c] = p.st.vivants;
    p.refuse(a, "attraper", { alias: p.st.alias[b] });
    p.jouer(p.loup, "attraper", { alias: p.st.alias[a] });
    p.refuse(b, "confirmer");
    p.jouer(a, "contester");
    egal(p.st.vivants.length, 3);
    p.jouer(p.loup, "attraper", { alias: p.st.alias[a] });
    p.jouer(a, "confirmer");
    p.jouer(b, "touche");
    p.jouer(c, "eliminer");
    egal([p.st.phase, p.st.gagnant, p.st.captures], ["over", "loups", { [p.loup]: 1 }]);
  },
  "Chats et loups : rien de secret dans l'écran commun"() {
    const p = chasse(4);
    const vue = JSON.stringify(cachecache.view(p.st));
    egal([/lat|lng|zone/.test(vue), vue.includes("roles"), cachecache.view(p.st).bilan], [false, false, null]);
    egal(Object.keys(cachecache.hands(p.st)[p.loup]).includes("roles"), false);
  },
  "Chats et loups : une partie arrêtée ne rapporte rien"() {
    const p = chasse(3);
    p.refuse("u1", "arreter");
    p.jouer("u0", "arreter");
    egal([p.st.gagnant, cachecache.view(p.st).aborted], [null, true]);
  }
});

const lignes = Object.entries(tests).map(([nom, test]) => {
  try { test(); return `✓ ${nom}`; } catch (e) { return `✗ ${nom} : ${e.message}`; }
});
const rates = lignes.filter((l) => l.startsWith("✗")).length;
document.getElementById("resultat").textContent =
  [`${lignes.length - rates} tests réussis sur ${lignes.length}`, "", ...lignes].join("\n");
