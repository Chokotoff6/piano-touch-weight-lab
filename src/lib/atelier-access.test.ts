import { it } from "node:test";
import { strict as assert } from "node:assert";
import { canOpenAtelier } from "./atelier-access";

it("opens Atelier without sharing in demo exactly when Bilan is ready", () => {
  assert.equal(canOpenAtelier(true, true, false), true);
  assert.equal(canOpenAtelier(true, false, false), false);
  assert.equal(canOpenAtelier(true, false, true), false);
});

it("keeps piano consent required outside demo", () => {
  assert.equal(canOpenAtelier(false, true, false), false);
  assert.equal(canOpenAtelier(false, true, true), true);
});