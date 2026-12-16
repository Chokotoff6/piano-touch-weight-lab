import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { uniformityStats, toleranceTone } from "./metrics";
import type { KeyMeasurement, TargetCurves } from "@/utils/diagnosticEngine";

const target: TargetCurves = { pdStart: 52, pdEnd: 52, prStart: 24, prEnd: 24, peStart: 38, peEnd: 38, frStart: 14, frEnd: 14, tolerance: 2 };
const key = (keyIndex: number, pd: number, pr: number | null): KeyMeasurement => ({ keyIndex, noteName: "La", isBlack: false, pd, pr });
describe("Bilan approved measurement rules", () => {
  it("measures balance-weight dispersion even when downweight is constant", () => {
    assert.equal(uniformityStats([key(1, 52, 24), key(2, 52, 12)], target).dispersion, 3);
  });
  it("has zero dispersion for equal balance weights despite different friction", () => {
    assert.equal(uniformityStats([key(1, 52, 24), key(2, 60, 16)], target).dispersion, 0);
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
