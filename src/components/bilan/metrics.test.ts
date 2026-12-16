import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { uniformityStats, toleranceTone } from "./metrics";
import type { KeyMeasurement, TargetCurves } from "@/utils/diagnosticEngine";

const target: TargetCurves = { pdStart: 52, pdEnd: 52, prStart: 24, prEnd: 24, peStart: 38, peEnd: 38, frStart: 14, frEnd: 14, tolerance: 2 };
const key = (keyIndex: number, pd: number, pr: number | null): KeyMeasurement => ({ keyIndex, noteName: "La", isBlack: false, pd, pr });
describe("Bilan approved measurement rules", () => {
  it("averages the balance-weight gap to target and the friction gap to its mean", () => {
    // PE 38 et 32 (cible 38) : écart moyen 3 g ; F 14 et 20 (moyenne 17) : écart moyen 3 g.
    const stats = uniformityStats([key(1, 52, 24), key(2, 52, 12)], target);
    assert.equal(stats.peDeviation, 3);
    assert.equal(stats.frictionDeviation, 3);
    assert.equal(stats.meanDeviation, 3);
  });
  it("reveals irregular friction hidden behind equal balance weights", () => {
    // PE 38 et 38 : écart 0 g ; F 14 et 22 (moyenne 18) : écart moyen 4 g.
    const stats = uniformityStats([key(1, 52, 24), key(2, 60, 16)], target);
    assert.equal(stats.peDeviation, 0);
    assert.equal(stats.frictionDeviation, 4);
    assert.equal(stats.meanDeviation, 2);
  });
  it("names the key with the largest single gap", () => {
    const worst = uniformityStats([key(1, 52, 24), key(2, 52, 24), key(3, 64, 24)], target).worst;
    assert.equal(worst?.keyIndex, 3);
  });
  it("excludes incomplete weight pairs", () => {
    assert.equal(uniformityStats([key(1, 52, 24), key(2, 52, null)], target).count, 1);
  });
  it("keeps both tolerance boundaries green and values beyond them red", () => {
    assert.equal(toleranceTone(2, 2), "good");
    assert.equal(toleranceTone(-2, 2), "good");
    assert.equal(toleranceTone(2.1, 2), "bad");
    assert.equal(toleranceTone(-2.1, 2), "bad");
  });
});
