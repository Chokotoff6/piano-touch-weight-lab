import { describe, expect, it } from "vitest";
import { buildChartData, type RefProfile } from "../src/lib/chart-data";
import { weighingReadiness } from "../src/lib/weighing-readiness";

describe("mesures conservées entre pages", () => {
  it("réutilise les 88 points malgré les métadonnées différentes des pages", () => {
    const profile: RefProfile & { brand: string } = {
      brand: "Piano actuel", wd: Array(88).fill(55), wa: Array(88).fill(25),
      friction: Array(88).fill(15), balance: Array(88).fill(40),
    };
    const first = buildChartData(profile, null, null);
    const second = buildChartData({ ...profile, brand: "Autre libellé" } as typeof profile, null, null);
    expect(second).toBe(first);
    expect(second).toHaveLength(88);
  });
  it("actualise le tracé quand un poids change dans Atelier", () => {
    const profile: RefProfile = { wd: Array(88).fill(55), wa: Array(88).fill(25), friction: Array(88).fill(15), balance: Array(88).fill(40) };
    const first = buildChartData(profile, null, null);
    const next = buildChartData({ ...profile, wd: [56, ...profile.wd.slice(1)] }, null, null);
    expect(next).not.toBe(first);
    expect(next[0]?.wdCur).toBe(56);
    expect(first[0]?.wdCur).toBe(55);
  });
  it("conserve le verdict vert de 2 touches par octave en revenant sur Accueil", () => {
    const rows = Array.from({ length: 88 }, () => ({ wd: "", wa: "" }));
    for (const index of [0, 1, 15, 16, 27, 28, 39, 40, 51, 52, 63, 64, 75, 76]) rows[index] = { wd: "55", wa: "25" };
    expect(weighingReadiness(rows, false).ready).toBe(true);
    rows[76] = { wd: "", wa: "" };
    expect(weighingReadiness(rows, false).ready).toBe(false);
  });
  it("reconnaît la dernière saisie Do/Do# valide avant tout saut automatique", () => {
    const rows = Array.from({ length: 88 }, () => ({ wd: "", wa: "" }));
    for (const index of [3, 4, 15, 16, 27, 28, 39, 40, 51, 52, 63, 64, 75, 76, 87]) rows[index] = { wd: "55", wa: "25" };
    rows[76] = { wd: "55", wa: "" };
    expect(weighingReadiness(rows, true).ready).toBe(false);
    rows[76] = { wd: "55", wa: "25" };
    expect(weighingReadiness(rows, true).ready).toBe(true);
  });
});