import { it } from "node:test";
import { strict as assert } from "node:assert";
import { nextCurveSelection } from "./curve-switch-state";

it("returns to the preceding mode when active TOUS is clicked again", () => {
  for (const previous of ["wd", "wa", "fric", "bal", "combined"]) {
    assert.equal(nextCurveSelection("all", previous, previous), "all");
    assert.equal(nextCurveSelection("all", "all", previous), previous);
  }
  assert.equal(nextCurveSelection("fric", "all", "combined"), "fric");
});