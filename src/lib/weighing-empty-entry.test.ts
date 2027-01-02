import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { canAbandonWeightEntry } from "./weighing-engine";

describe("abandon d’un champ de pesée", () => {
  it("autorise le changement de champ sans saisie", () => {
    assert.equal(canAbandonWeightEntry(""), true);
    assert.equal(canAbandonWeightEntry("  "), true);
  });
  it("préserve les contrôles dès qu’une valeur a été saisie", () => {
    assert.equal(canAbandonWeightEntry("5"), false);
    assert.equal(canAbandonWeightEntry("50"), false);
  });
});
