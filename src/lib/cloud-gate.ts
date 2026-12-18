// Aiguilleur central des écritures cloud.
// Centralise : comptage des touches éditées et décision finale (blocked / needsConsent /
// silentUpsert / skip). Aucune écriture n'est faite ici : ce module décide.
import { isCsvOrigin, isHoneypotTripped } from "@/lib/anti-bot";
import { setCloudProfileSaved, setCompareUnlocked } from "@/lib/topbar-store";

const LAST_SYNC_AT_KEY = "ptw_last_cloud_sync_at";
const SYNCED_ROWS_KEY = "ptw_last_synced_rows";

export type GateRow = { wd: string; wa: string };

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* stockage indisponible */
  }
}

/** Temps écoulé depuis la dernière écriture cloud réussie (ms). */
export function msSinceLastSync(now: number = Date.now()): number {
  const raw = read(LAST_SYNC_AT_KEY);
  const last = Number(raw);
  if (!raw || !Number.isFinite(last)) return Number.POSITIVE_INFINITY;
  return Math.max(0, now - last);
}

/** Mémorise une écriture cloud réussie et l'état des 88 touches envoyées. */
export function markCloudSync(rows: GateRow[]) {
  if (typeof window === "undefined") return;
  write(LAST_SYNC_AT_KEY, String(Date.now()));
  try {
    write(SYNCED_ROWS_KEY, JSON.stringify(rows.map((r) => ({ wd: r.wd, wa: r.wa }))));
  } catch {
    /* stockage indisponible */
  }
}

/** Nombre de touches dont le poids a changé depuis le dernier envoi cloud. */
export function countModifiedKeys(rows: GateRow[]): number {
  let previous: GateRow[] | null = null;
  try {
    const raw = read(SYNCED_ROWS_KEY);
    const parsed = raw ? (JSON.parse(raw) as GateRow[]) : null;
    if (Array.isArray(parsed)) previous = parsed;
  } catch {
    previous = null;
  }
  if (!previous || previous.length !== rows.length) return rows.length;
  return rows.reduce((count, row, index) => {
    const before = previous?.[index];
    if (!before) return count + 1;
    const changed =
      String(row.wd ?? "").trim() !== String(before.wd ?? "").trim() ||
      String(row.wa ?? "").trim() !== String(before.wa ?? "").trim();
    return count + (changed ? 1 : 0);
  }, 0);
}

export type GateDecision =
  | { kind: "blocked"; reason: "honeypot" }
  | { kind: "needsConsent" }
  | { kind: "silentUpsert"; modifiedKeys: number }
  | { kind: "skip" };

export type GateInput = {
  /** Valeur du champ leurre (honeypot). */
  honeypot?: string | null;
  /** Accord déjà donné pour ce piano (mémoire locale). */
  accepted: boolean;
  /** Les 88 lignes de pesée à l'écran. */
  rows: GateRow[];
};

/**
 * Le consentement précède l’envoi ; seul le champ leurre bloque une écriture.
 * Aucun délai de saisie ne conditionne l’accès aux pages locales.
 */
export function decideCloudAction(input: GateInput): GateDecision {
  const csv = isCsvOrigin();

  // --- Étape 1 : filtre anti-robot absolu -------------------------------------
  if (isHoneypotTripped(input.honeypot)) return { kind: "blocked", reason: "honeypot" };

  // --- Étape 2 : aiguillage ----------------------------------------------------
  if (!input.accepted) return { kind: "needsConsent" };

  const modifiedKeys = countModifiedKeys(input.rows);
  if (modifiedKeys === 0 && !csv) return { kind: "skip" };
  return { kind: "silentUpsert", modifiedKeys };
}

/** Remet l'accord local à « non accepté » et reverrouille l'interface. */
export function resetConsent() {
  try {
    window.localStorage.removeItem(SYNCED_ROWS_KEY);
  } catch {
    /* stockage indisponible */
  }
  setCompareUnlocked(false);
  setCloudProfileSaved(false);
}
