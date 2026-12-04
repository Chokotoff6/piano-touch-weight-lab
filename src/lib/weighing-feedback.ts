import { getPreferences } from "@/lib/preferences";

export type WeighingCell = { index: number; field: "wd" | "wa" };
const ACTIVE_KEY = "ptw_active_weighing_cell";
let audio: AudioContext | undefined;

export function rememberWeighingCell(cell: WeighingCell | null) {
  try { window.sessionStorage.setItem(ACTIVE_KEY, JSON.stringify(cell)); } catch { /* offline/private storage */ }
}
export function hasWeighingHandoff() {
  try { return window.sessionStorage.getItem(ACTIVE_KEY) !== null; } catch { return false; }
}
export function readWeighingCell(): WeighingCell | null {
  try {
    const cell = JSON.parse(window.sessionStorage.getItem(ACTIVE_KEY) ?? "null");
    return cell && Number.isInteger(cell.index) && cell.index >= 0 && cell.index < 88 && (cell.field === "wd" || cell.field === "wa") ? cell : null;
  } catch { return null; }
}

/** Call only from a user gesture; browser audio restrictions remain respected. */
export function unlockWeighingAudio() {
  if (typeof window === "undefined") return;
  try {
    const Constructor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Constructor) return;
    audio ??= new Constructor();
    if (audio.state === "suspended") void audio.resume().catch(() => {});
  } catch { /* audio unavailable: weighing still works */ }
}
/** Synthèse de cloche : partiels inharmoniques à décroissance exponentielle, hors ligne. */
function bell(partials: ReadonlyArray<readonly [number, number]>, duration: number, peak: number, delay = 0) {
  if (!audio) return;
  const context = audio;
  const now = context.currentTime + delay;
  partials.forEach(([freq, level]) => {
    const o = context.createOscillator(); const g = context.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(peak * level, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration * (level < 1 ? 0.7 : 1));
    o.connect(g); g.connect(context.destination);
    o.start(now); o.stop(now + duration + 0.02);
    o.onended = () => { o.disconnect(); g.disconnect(); };
  });
}
/** Progression : cristal (2 chiffres) < cloche ronde (touche) < cloche métallique (octave) < carillon (Bilan). */
export function playWeighingSound(kind: "crystal" | "key" | "octave") {
  const prefs = getPreferences();
  if (!(kind === "octave" ? prefs.octaveSound : prefs.keySound) || !audio || audio.state !== "running") return;
  try {
    if (kind === "crystal") bell([[3520, 1], [5280, 0.45], [6480, 0.2]], 0.06, 0.022);
    else if (kind === "key") bell([[2000, 1], [4000, 0.3], [6000, 0.1]], 0.1, 0.035);
    else bell([[1100, 1], [2640, 0.55], [4070, 0.3], [5940, 0.15]], 0.18, 0.055);
  } catch { /* never block input for sound */ }
}
/** Passage au vert du Bilan : petite cloche plus grave. */
export function playReadyChime() {
  const prefs = getPreferences();
  if (!(prefs.keySound || prefs.octaveSound) || !audio || audio.state !== "running") return;
  try {
    // Accord étagé plein (do-mi-sol-do), notes décalées de 45 ms.
    bell([[450, 1], [1080, 0.4]], 0.35, 0.06);
    bell([[567, 1], [1360, 0.35]], 0.33, 0.055, 0.045);
    bell([[675, 1], [1620, 0.3]], 0.31, 0.05, 0.09);
    bell([[900, 1], [1800, 0.25]], 0.35, 0.05, 0.135);
  } catch { /* never block input for sound */ }
}
