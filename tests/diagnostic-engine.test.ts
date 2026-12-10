import { describe, expect, it } from "vitest";
import { computeStaticTouchIndex, runStaticDiagnostic, type KeyMeasurement, type TargetCurves } from "../src/utils/diagnosticEngine";
const target: TargetCurves = { pdStart: 55, pdEnd: 55, prStart: 25, prEnd: 25, frStart: 15, frEnd: 15, peStart: 40, peEnd: 40, tolerance: 3 };
const keys = (pd: number, pr: number): KeyMeasurement[] => Array.from({ length: 88 }, (_, i) => ({ keyIndex: i + 1, noteName: `Key${i + 1}`, isBlack: false, pd, pr }));
describe("supplied static diagnostic", () => {
  it("adds a direct upweight shortfall to the downweight deviation", () => { expect(computeStaticTouchIndex(keys(55, 23), target).global.scoreDelta).toBe(2); });
  it("uses the 14.5 g mean friction rule", () => { expect(runStaticDiagnostic(keys(55, 26), target, "droit").some(p => p.id === "regle-or-friction")).toBe(false); expect(runStaticDiagnostic(keys(55, 25), target, "droit").some(p => p.id === "regle-or-friction")).toBe(true); });
  it("marks the grand damper drop below 1.5 g as a regulation signature", () => { const result = runStaticDiagnostic(keys(55, 28), target, "queue"); expect(result.some(p => p.id === "coupure-etouffoirs")).toBe(true); expect(result.find(p => p.id === "verdict-design-vs-regulation")?.severity).toBe("A_REPRENDRE"); });
  it("does not emit findings for missing measurements", () => { expect(runStaticDiagnostic([], target, "droit")).toEqual([]); });
});
