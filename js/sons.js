// Bruits et vibrations de la Roulette russe et de La Bombe, fabriqués sans fichier son.
// Les téléphones n'autorisent le son qu'après un appui sur l'écran : on prépare
// donc la sortie audio au premier appui. Si c'est refusé, le jeu marche sans son.
let audio = null;

function preparer() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume().catch(() => {});
  } catch (_) { /* pas de son sur ce téléphone */ }
}
if (typeof document !== "undefined") document.addEventListener("pointerdown", preparer, { capture: true });

export function vibrer(motif) {
  try { navigator.vibrate?.(motif); } catch (_) { /* non supporté */ }
}

export function exploser() {
  vibrer([400, 80, 250, 80, 150]);
  if (audio?.state !== "running") return;
  const duree = 1.4, debut = audio.currentTime;
  const tampon = audio.createBuffer(1, audio.sampleRate * duree, audio.sampleRate);
  const son = tampon.getChannelData(0);
  for (let i = 0; i < son.length; i++) son[i] = (Math.random() * 2 - 1) * (1 - i / son.length) ** 4;
  const source = audio.createBufferSource();
  const filtre = audio.createBiquadFilter();
  filtre.type = "lowpass";
  filtre.frequency.setValueAtTime(2400, debut);
  filtre.frequency.exponentialRampToValueAtTime(90, debut + duree);
  source.buffer = tampon;
  source.connect(filtre).connect(audio.destination);
  source.start();
}

function tic(grave) {
  if (audio?.state !== "running") return;
  const debut = audio.currentTime;
  const note = audio.createOscillator(), volume = audio.createGain();
  note.type = "square";
  note.frequency.value = grave ? 700 : 1000;
  volume.gain.setValueAtTime(0.15, debut);
  volume.gain.exponentialRampToValueAtTime(0.001, debut + 0.05);
  note.connect(volume).connect(audio.destination);
  note.start();
  note.stop(debut + 0.06);
}

// Tic-tac tant que continuer() répond oui. Rythme constant : il ne trahit pas le temps restant.
let minuterie = null;
export function ticTac(continuer) {
  clearInterval(minuterie);
  let n = 0;
  minuterie = setInterval(() => {
    if (!continuer()) return clearInterval(minuterie);
    tic(n++ % 2);
  }, 400);
}
