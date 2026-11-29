import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { resolveDeltaReference } from "./delta-selection";

describe("Atelier delta reference", () => {
  it("clears delta when none of the three sources is active", () => {
    assert.equal(resolveDeltaReference([], "std"), "none");
  });
  it("automatically selects the only active source", () => {
    for (const source of ["std", "hist", "cloud"] as const) {
      assert.equal(resolveDeltaReference([source], "none"), source);
    }
  });
  it("preserves the chosen reference among multiple active sources", () => {
    assert.equal(resolveDeltaReference(["std", "hist"], "hist"), "hist");
    assert.equal(resolveDeltaReference(["std", "hist"], "cloud"), "none");
  });
});
