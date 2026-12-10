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
export function uniformityStats(keys: KeyMeasurement[], targets: TargetCurves, first = 1, last = 88) {
  const subset = keys.filter(k => k.keyIndex >= first && k.keyIndex <= last && k.pd !== null && k.pr !== null);
  const residuals = subset.flatMap(k => k.pd === null ? [] : [k.pd - (targets.pdStart + (targets.pdEnd - targets.pdStart) * (k.keyIndex - 1) / 87)]);
  const avg = mean(residuals);
  const dispersion = avg === null ? null : Math.sqrt(residuals.reduce((sum, n) => sum + (n - avg) ** 2, 0) / residuals.length);
  const differences: number[] = [];
  for (const black of subset) {
    if (!black.isBlack || black.pd === null) continue;
    const neighbors = keys.filter(k => !k.isBlack && Math.abs(k.keyIndex - black.keyIndex) === 1 && k.pd !== null);
    if (neighbors.length !== 2) continue;
    const whiteMean = mean(neighbors.flatMap(k => k.pd === null ? [] : [k.pd]));
    if (whiteMean !== null) differences.push(Math.abs(black.pd - whiteMean));
  }
  return { dispersion, balance: mean(differences), peak: differences.length ? Math.max(...differences) : null, count: subset.length };
}
export function deltaTone(value: number | null, tolerance: number) {
  if (value === null) return "muted";
  return Math.abs(value) <= tolerance ? "good" : Math.abs(value) <= 2 * tolerance ? "warn" : "bad";
}
export function gaugePosition(delta: number | null, tolerance: number): number {
  if (delta === null || tolerance <= 0) return 50;
  return Math.max(3, Math.min(97, 50 + delta / (3 * tolerance) * 50));
}
