// Vérifie les règles de Mouton Mouton, Nom de Code, Trace et Autoroute.
import mouton from "../js/games/mouton.js";
import nomdecode, { tropProche } from "../js/games/nomdecode.js";
import { trace, autoroute } from "../js/games/trace.js";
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
  "Autoroute : 10 cases"() {
    const p = partie(autoroute, 2);
    ["2H", "3H", "4H", "5H", "6H", "7H", "8H", "9H", "10H", "JH"].forEach((carte, i) => {
      egal(p.st.phase, "play");
      p.st.paquet.push(carte);
      p.jouer("u0", "annoncer", { annonce: i ? "plus" : "rouge" });
    });
    egal(p.st.phase, "reussi");
  },

  // ----- Nom de Code -----
  "Nom de Code : 9, 8, 7 et 1 cartes, couleurs secrètes"() {
    const p = code();
    const compte = (role) => p.st.cartes.filter((c) => c.role === role).length;
    egal([compte(p.st.equipe), compte("neutre"), compte("noire"), new Set(p.st.cartes.map((c) => c.mot)).size], [9, 7, 1, 25]);
    egal(nomdecode.view(p.st).cartes.some((c) => c.role), false);
    const mains = nomdecode.hands(p.st);
    egal([mains.u0.roles.length, mains.u1, mains.u2.roles.length, mains.u3], [25, null, 25, null]);
  },
  "Nom de Code : pas de supplément sans retard"() {
    const p = code(), e = p.st.equipe;
    p.indice(2);
    p.reveler(e);
    egal(p.st.equipe, e);
    p.reveler(e);
    egal([p.st.equipe !== e, p.st.retard], [true, { rouge: 0, bleu: 0 }]);
  },
  "Nom de Code : une carte supplémentaire avec du retard"() {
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
  "Nom de Code : une erreur termine le tour et crée du retard"() {
    const p = code(), e = p.st.equipe;
    p.indice(2);
    p.refuse(p.capitaine(), "reveler", { carte: 0 });
    p.reveler("neutre");
    egal([p.st.equipe !== e, p.st.retard[e]], [true, 2]);
  },
  "Nom de Code : carte noire et victoire"() {
    let p = code(), e = p.st.equipe;
    p.indice(1);
    p.reveler("noire");
    egal([p.st.phase, p.st.gagnant !== e], ["over", true]);
    p = code(); e = p.st.equipe;
    p.indice(9);
    for (let i = 0; i < 9; i++) p.reveler(e);
    egal([p.st.phase, p.st.gagnant], ["over", e]);
  },
  "Nom de Code : refus par le capitaine adverse"() {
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
  "Nom de Code : indices interdits et permis"() {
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
  "Nom de Code : départs et nouvelle partie"() {
    const p = code();
    const equipes = p.st.equipes;
    egal(nomdecode.again(p.st, p.st.players).equipes, equipes);
    nomdecode.playerLeft(p.st, "u1");
    egal([p.st.phase, p.st.gagnant], ["over", null]);
  },

  "Contenu : pas de doublon"() {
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

const lignes = Object.entries(tests).map(([nom, test]) => {
  try { test(); return `✓ ${nom}`; } catch (e) { return `✗ ${nom} : ${e.message}`; }
});
const rates = lignes.filter((l) => l.startsWith("✗")).length;
document.getElementById("resultat").textContent =
  [`${lignes.length - rates} tests réussis sur ${lignes.length}`, "", ...lignes].join("\n");
