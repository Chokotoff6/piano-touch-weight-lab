// Édition directe d'une pesée depuis le mode zoom (Option A).
// Écrit dans le brouillon local (ptw_draft_rows) et la boîte noire, puis
// prévient les pages ouvertes de relire leurs données.
import { SECURITY_BACKUP_KEY } from "@/lib/kw-file";
import { WEIGHT_RANGES } from "@/lib/weighing-engine";

export const DRAFT_EDITED_EVENT = "ptw-draft-edited";
// Plages issues du moteur de pesée partagé.
export const PD_RANGE = WEIGHT_RANGES.wd;
export const PR_RANGE = WEIGHT_RANGES.wa;

type DraftRow = { wd: string; wa: string } & Record<string, unknown>;
type ZoomChange = { note: number; wd: string; wa: string; afterRows: string; info: string | null };
const zoomChanges: ZoomChange[] = [];

export function canUndoZoomEdit(): boolean {
  const last = zoomChanges[zoomChanges.length - 1];
  if (!last) return false;
  try {
    if (window.localStorage.getItem("ptw_draft_rows") === last.afterRows && window.localStorage.getItem("ptw_draft_info") === last.info) return true;
    zoomChanges.length = 0;
    return false;
  } catch {
    return false;
  }
}

export function undoZoomEdit(): boolean {
  if (!canUndoZoomEdit()) return false;
  const last = zoomChanges.pop();
  if (!last) return false;
  if (persistDraftPair(last.note, last.wd, last.wa, false)) return true;
  zoomChanges.push(last);
  return false;
}

export function readDraftPair(note: number): { wd: string; wa: string } | null {
  try {
    const rows = JSON.parse(window.localStorage.getItem("ptw_draft_rows") ?? "null") as DraftRow[] | null;
    const row = Array.isArray(rows) ? rows[note - 1] : null;
    return row ? { wd: String(row.wd ?? ""), wa: String(row.wa ?? "") } : null;
  } catch {
    return null;
  }
}

/** Retourne un message d'erreur (FR/EN) ou null si la paire est valide. */
export function validatePair(wd: number, wa: number, en: boolean): string | null {
  if (!Number.isFinite(wd) || wd < PD_RANGE[0] || wd > PD_RANGE[1]) return en ? "Downweight must be 30–90 g" : "Poids descendant : 30–90 g";
  if (!Number.isFinite(wa) || wa < PR_RANGE[0] || wa > PR_RANGE[1]) return en ? "Upweight must be 10–40 g" : "Poids remontant : 10–40 g";
  if (wd <= wa) return en ? "Downweight must exceed upweight" : "Le poids descendant doit dépasser le poids remontant";
  return null;
}

export function writeDraftPair(note: number, wd: string, wa: string): boolean {
  return persistDraftPair(note, wd, wa, true);
}

function persistDraftPair(note: number, wd: string, wa: string, record: boolean): boolean {
  try {
    const rows = JSON.parse(window.localStorage.getItem("ptw_draft_rows") ?? "null") as DraftRow[] | null;
    if (!Array.isArray(rows) || !rows[note - 1]) return false;
    const before = rows[note - 1]!;
    if (record) canUndoZoomEdit();
    rows[note - 1] = { ...rows[note - 1], wd, wa };
    window.localStorage.setItem("ptw_draft_rows", JSON.stringify(rows));
    const prev = JSON.parse(window.localStorage.getItem(SECURITY_BACKUP_KEY) ?? "null") as { info?: unknown } | null;
    let info: unknown = prev?.info ?? {};
    try { info = JSON.parse(window.localStorage.getItem("ptw_draft_info") ?? "null") ?? info; } catch { /* garde */ }
    window.localStorage.setItem(SECURITY_BACKUP_KEY, JSON.stringify({ info, rows, savedToFile: false, at: Date.now() }));
    const recorded = record && (before.wd !== wd || before.wa !== wa);
    if (recorded) zoomChanges.push({ note, wd: before.wd, wa: before.wa, afterRows: JSON.stringify(rows), info: window.localStorage.getItem("ptw_draft_info") });
    window.dispatchEvent(new CustomEvent(DRAFT_EDITED_EVENT, { detail: { note, recorded } }));
    return true;
  } catch {
    return false;
  }
}
