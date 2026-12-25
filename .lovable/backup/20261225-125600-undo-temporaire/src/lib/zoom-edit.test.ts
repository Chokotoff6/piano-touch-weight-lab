import { it } from "node:test";
import { strict as assert } from "node:assert";
import { canUndoZoomEdit, readDraftPair, undoZoomEdit, writeDraftPair } from "./zoom-edit";
import { SECURITY_BACKUP_KEY } from "./kw-file";

it("undo restores successive validated zoom edits and the local backup", () => {
  const storage = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
    dispatchEvent: () => true,
  } });
  try {
    storage.set("ptw_draft_info", JSON.stringify({ serial: "zoom-test" }));
    storage.set("ptw_draft_rows", JSON.stringify([{ wd: "60", wa: "25" }, { wd: "62", wa: "26" }]));
    assert.equal(writeDraftPair(1, "65", "25"), true);
    assert.equal(writeDraftPair(2, "62", "28"), true);
    assert.equal(undoZoomEdit(), true);
    assert.deepEqual(readDraftPair(2), { wd: "62", wa: "26" });
    assert.deepEqual(readDraftPair(1), { wd: "65", wa: "25" });
    assert.equal(undoZoomEdit(), true);
    assert.deepEqual(readDraftPair(1), { wd: "60", wa: "25" });
    assert.deepEqual(JSON.parse(storage.get(SECURITY_BACKUP_KEY)!).rows[0], { wd: "60", wa: "25" });
    assert.equal(canUndoZoomEdit(), false);
    assert.equal(writeDraftPair(1, "60", "25"), true);
    assert.equal(canUndoZoomEdit(), false);
    assert.equal(writeDraftPair(1, "66", "25"), true);
    storage.set("ptw_draft_info", JSON.stringify({ serial: "another-piano" }));
    assert.equal(undoZoomEdit(), false);
    assert.deepEqual(readDraftPair(1), { wd: "66", wa: "25" });
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});