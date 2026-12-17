import type { RefProfile } from "@/lib/chart-data";
import { isBlackKey } from "@/lib/chart-data";
import type { KeyMeasurement, TargetCurves } from "@/utils/diagnosticEngine";
export const REGISTERS = [{ id: "graves", first: 1, last: 28 }, { id: "mediums", first: 29, last: 64 }, { id: "aigus", first: 65, last: 88 }] as const;
export const mean = (values: number[]): number | null => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
export function measurementsFromProfile(profile: RefProfile): KeyMeasurement[] {
  const names = ["La", "La#", "Si", "Do", "Do#", "Ré", "Ré#", "Mi", "Fa", "Fa#", "Sol", "Sol#"];
  return Array.from({ length: 88 }, (_, i) => {
    const pd = profile.wd[i]; const pr = profile.wa[i];
    return { keyIndex: i + 1, noteName: `${names[i % 12] ?? ""}${Math.floor((i + 9) / 12)}`, isBlack: isBlackKey(i + 1), pd: typeof pd === "number" && Number.isFinite(pd) ? pd : null, pr: typeof pr === "number" && Number.isFinite(pr) ? pr : null };
  });
}
export function metricStats(profile: RefProfile, target: RefProfile, metric: keyof RefProfile, first = 1, last = 88) {
  const values: number[] = []; const deltas: number[] = [];
  for (let i = first - 1; i < last; i++) {
    const value = profile[metric][i]; const reference = target[metric][i];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    values.push(value);
    if (typeof reference === "number" && Number.isFinite(reference)) deltas.push(value - reference);
  }
  return { value: mean(values), delta: mean(deltas), count: values.length };
}
/** Seuil de lecture de l'homogénéité, en grammes d'écart moyen absolu. */
export const HOMOGENEITY_LIMIT = 2;
export function uniformityStats(keys: KeyMeasurement[], targets: TargetCurves, first = 1, last = 88) {
  const subset = keys.filter(k => k.keyIndex >= first && k.keyIndex <= last && k.pd !== null && k.pr !== null);
  const rows = subset.map(k => {
    const pd = k.pd as number; const pr = k.pr as number;
    return { key: k, pe: (pd + pr) / 2 - (targets.peStart + (targets.peEnd - targets.peStart) * (k.keyIndex - 1) / 87), friction: (pd - pr) / 2 };
  });
  const frictionMean = mean(rows.map(r => r.friction));
  // Écart moyen absolu : PE par rapport à sa cible, Friction par rapport à la moyenne du piano.
  const peDeviation = mean(rows.map(r => Math.abs(r.pe)));
  const frictionDeviation = frictionMean === null ? null : mean(rows.map(r => Math.abs(r.friction - frictionMean)));
  const meanDeviation = peDeviation === null || frictionDeviation === null ? null : (peDeviation + frictionDeviation) / 2;
  let worst: { keyIndex: number; noteName: string; value: number; kind: "pe" | "friction" } | null = null;
  for (const r of rows) {
    const candidates = [{ value: r.pe, kind: "pe" as const }, { value: r.friction - (frictionMean ?? r.friction), kind: "friction" as const }];
    for (const c of candidates) if (!worst || Math.abs(c.value) > Math.abs(worst.value)) worst = { keyIndex: r.key.keyIndex, noteName: r.key.noteName, value: c.value, kind: c.kind };
  }
  const whiteMean = mean(subset.filter(k => !k.isBlack).map(k => k.pd as number));
  const blackMean = mean(subset.filter(k => k.isBlack).map(k => k.pd as number));
  return { meanDeviation, peDeviation, frictionDeviation, worst, balance: whiteMean === null || blackMean === null ? null : Math.abs(whiteMean - blackMean), whiteMean, blackMean, count: subset.length };
}
export function deltaTone(value: number | null, tolerance: number) {
  if (value === null) return "muted";
  return Math.abs(value) <= tolerance ? "good" : Math.abs(value) <= 2 * tolerance ? "warn" : "bad";
}
export function toleranceTone(value: number | null, tolerance: number) {
  if (value === null || !Number.isFinite(value)) return "muted";
  return Math.abs(value) <= tolerance ? "good" : "bad";
}
export function gaugePosition(delta: number | null, tolerance: number): number {
  if (delta === null || tolerance <= 0) return 50;
  return Math.max(3, Math.min(97, 50 + delta / (3 * tolerance) * 50));
}
