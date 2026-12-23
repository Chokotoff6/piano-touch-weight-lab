import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { nextDeltaReference, resolveDeltaReference } from "./delta-selection";

describe("Atelier delta reference", () => {
  it("clears delta when none of the three sources is active", () => {
    assert.equal(resolveDeltaReference([], "std"), "none");
  });
  it("does not turn delta on when a comparison source is activated", () => {
    for (const source of ["std", "hist", "cloud"] as const) {
      assert.equal(resolveDeltaReference([source], "none"), "none");
    }
  });
  it("uses the only source directly when delta is already on", () => {
    assert.equal(resolveDeltaReference(["std"], "hist"), "std");
    assert.equal(resolveDeltaReference(["hist"], "hist"), "hist");
  });
  it("preserves the chosen reference among multiple active sources", () => {
    assert.equal(resolveDeltaReference(["std", "hist"], "hist"), "hist");
    assert.equal(resolveDeltaReference(["std", "hist"], "cloud"), "none");
  });
});

describe("Automatic reference on source activation (option B)", () => {
  it("activates the new source from None", () => {
    assert.equal(nextDeltaReference(["std"], [], "none"), "std");
  });
  it("selects the last activated source even with a reference already on", () => {
    assert.equal(nextDeltaReference(["std", "hist"], ["std"], "std"), "hist");
  });
  it("keeps manual None without a new activation", () => {
    assert.equal(nextDeltaReference(["std"], ["std"], "none"), "none");
  });
});
