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
/** Touche : petite cloche cristalline. Octave : petite cloche métallique. */
export function playWeighingSound(kind: "key" | "octave") {
  const prefs = getPreferences();
  if (!(kind === "key" ? prefs.keySound : prefs.octaveSound) || !audio || audio.state !== "running") return;
  try {
    if (kind === "key") bell([[2200, 1], [4400, 0.35], [6600, 0.12]], 0.09, 0.03);
    else bell([[950, 1], [2280, 0.55], [3520, 0.3], [5130, 0.15]], 0.18, 0.05);
  } catch { /* never block input for sound */ }
}
/** Passage au vert du Bilan : petite cloche plus grave. */
export function playReadyChime() {
  const prefs = getPreferences();
  if (!(prefs.keySound || prefs.octaveSound) || !audio || audio.state !== "running") return;
  try {
    bell([[470, 1], [1128, 0.5], [1739, 0.25], [2585, 0.12]], 0.38, 0.07);
  } catch { /* never block input for sound */ }
}
