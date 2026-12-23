import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { matchesWeighedKeys, shouldRevealCloud } from "./cloud-profile-filters";
const weights = (count: number, value: number) => Array.from({ length: 88 }, (_, i) => i < count ? value : NaN);
describe("Cloud weighed keys filter", () => {
  it("Peu importe does not restrict the measured-key count", () => {
    assert.equal(matchesWeighedKeys(weights(14, 55), weights(14, 25), 0), true);
    assert.equal(matchesWeighedKeys(weights(15, 55), weights(15, 25), 0), true);
  });
  it("≥44 includes 44 and 88 but not 43 complete pairs", () => {
    assert.equal(matchesWeighedKeys(weights(43, 55), weights(43, 25), 44), false);
    assert.equal(matchesWeighedKeys(weights(44, 55), weights(44, 25), 44), true);
    assert.equal(matchesWeighedKeys(weights(88, 55), weights(88, 25), 44), true);
    assert.equal(matchesWeighedKeys(weights(44, 55), weights(43, 25), 44), false);
  });
  it("88 requires all complete pairs", () => {
    assert.equal(matchesWeighedKeys(weights(87, 55), weights(87, 25), 88), false);
    assert.equal(matchesWeighedKeys(weights(88, 55), weights(88, 25), 88), true);
  });
});

describe("Cloud discovery per piano", () => {
  it("opens once for each serial, not once for the whole device", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    assert.equal(shouldRevealCloud(storage, "123", 4), true);
    assert.equal(shouldRevealCloud(storage, "123", 4), false);
    assert.equal(shouldRevealCloud(storage, "456", 4), true);
  });
  it("zero profiles do not open the panel or consume the first discovery", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    assert.equal(shouldRevealCloud(storage, "123", 0), false);
    assert.equal(values.size, 0);
    assert.equal(shouldRevealCloud(storage, "123", 2), true);
  });
});
