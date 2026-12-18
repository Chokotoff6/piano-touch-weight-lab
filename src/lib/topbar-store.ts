import { useSyncExternalStore } from "react";

export type TopbarAlert = { anchor: "save" | "compare" | "export" | "import"; message: string } | null;


type TopbarState = {
  exportReady: boolean;
  measuresReady: boolean;
  serialFilled: boolean;
  isExporting: boolean;
  /** Avancement de l'export PDF, de 0 à 1 (ligne de progression verte). */
  exportProgress: number;
  isDirty: boolean;
  hasSaved: boolean;
  alert: TopbarAlert;
  /** Seuil minimal de pesée franchi sur la page Saisie (débloque "Résultats"). */
  gateReady: boolean;
  gateMessage?: string;
  /** Consentement RGPD validé sur la page Résultats (débloque "Comparer"). */
  compareUnlocked: boolean;
  /** Profil définitivement enregistré dans la base via « J'accepte » (verrouille l'identité). */
  cloudProfileSaved: boolean;
  /** La page Résultats a été visitée au moins une fois. */
  resultsVisited: boolean;
  /** Page Saisie en vue clavier (true) ou formulaire initial (false). */
  weighingMode: boolean;
  /** Au moins une source de comparaison active sur la page Comparer. */
  comparisonActive: boolean;
  /** Écriture cloud en cours (désactive temporairement l'onglet Saisie). */
  cloudSaving?: boolean;
};

const GATE_KEY = "ptw_gate_ready";
const UNLOCK_KEY = "ptw_compare_unlocked";
const CONSENT_PIANO_KEY = "ptw_consent_piano";

/** Identity only: editing weights never invalidates the instrument agreement. */
function consentPianoIdentity(): string {
  try {
    const info = JSON.parse(window.localStorage.getItem("ptw_draft_info") || "{}") as Record<string, string>;
    return JSON.stringify([info["marque"] ?? "", info["modele"] ?? "", `${info["sn_prefix"] ?? ""}${info["sn_num"] ?? ""}${info["sn_suffix"] ?? ""}`]);
  } catch { return ""; }
}

export function hasPianoConsent(): boolean {
  try { return window.localStorage.getItem(UNLOCK_KEY) === "1" && window.localStorage.getItem(CONSENT_PIANO_KEY) === consentPianoIdentity(); } catch { return false; }
}
const PROFILE_SAVED_KEY = "ptw_cloud_profile_saved";
const VISITED_KEY = "ptw_results_visited";

let state: TopbarState = {
  exportReady: false,
  measuresReady: false,
  serialFilled: false,
  isExporting: false,
  exportProgress: 0,
  isDirty: false,
  hasSaved: false,
  alert: null,
  gateReady: false,
  compareUnlocked: false,
  cloudProfileSaved: false,
  resultsVisited: false,
  weighingMode: false,
  comparisonActive: false,
};
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function setTopbarState(next: Partial<TopbarState>) {
  // Aucune valeur changée : aucun redessin de l'en-tête ni des pages abonnées.
  const keys = Object.keys(next) as (keyof TopbarState)[];
  if (keys.every((k) => Object.is(state[k], next[k]))) return;
  state = { ...state, ...next };
  emit();
}

/** Restaure les jalons du parcours depuis le stockage local (appel client). */
export function initJourneyFlags() {
  if (typeof window === "undefined") return;
  try {
    setTopbarState({
      gateReady: window.localStorage.getItem(GATE_KEY) === "1",
      compareUnlocked: hasPianoConsent(),
      cloudProfileSaved: window.localStorage.getItem(PROFILE_SAVED_KEY) === "1",
      resultsVisited: window.localStorage.getItem(VISITED_KEY) === "1",
    });
  } catch {
    /* stockage indisponible */
  }
}

/** Mémorise la visite de la page Résultats (débloque le bouton Comparer). */
export function setResultsVisited(visited: boolean) {
  try {
    window.localStorage.setItem(VISITED_KEY, visited ? "1" : "0");
  } catch {
    /* stockage indisponible */
  }
  setTopbarState({ resultsVisited: visited });
}

export function setGateReady(ready: boolean) {
  try {
    window.localStorage.setItem(GATE_KEY, ready ? "1" : "0");
  } catch {
    /* stockage indisponible */
  }
  setTopbarState({ gateReady: ready });
}

export function setCompareUnlocked(unlocked: boolean) {
  try {
    window.localStorage.setItem(UNLOCK_KEY, unlocked ? "1" : "0");
    if (unlocked) window.localStorage.setItem(CONSENT_PIANO_KEY, consentPianoIdentity());
    else window.localStorage.removeItem(CONSENT_PIANO_KEY);
  } catch {
    /* stockage indisponible */
  }
  setTopbarState({ compareUnlocked: unlocked });
}

/** Marque le profil comme définitivement enregistré (verrouille l'identité en Saisie). */
export function setCloudProfileSaved(saved: boolean) {
  try {
    window.localStorage.setItem(PROFILE_SAVED_KEY, saved ? "1" : "0");
  } catch {
    /* stockage indisponible */
  }
  setTopbarState({ cloudProfileSaved: saved });
}

let alertTimer: ReturnType<typeof setTimeout> | null = null;

export function showTopbarAlert(anchor: "save" | "compare" | "export" | "import", message: string) {
  if (alertTimer) clearTimeout(alertTimer);
  setTopbarState({ alert: { anchor, message } });
  alertTimer = setTimeout(() => {
    setTopbarState({ alert: null });
    alertTimer = null;
  }, 8000);
}

export function clearTopbarAlert() {
  if (alertTimer) clearTimeout(alertTimer);
  alertTimer = null;
  setTopbarState({ alert: null });
}

/** Avancement de l'export PDF (0 → 1), lu par la ligne verte du bandeau. */
export function setExportProgress(value: number) {
  setTopbarState({ exportProgress: Math.max(0, Math.min(1, value)) });
}

export function getTopbarState() {
  return state;
}

export function useTopbarState() {
  return useSyncExternalStore(
    (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    () => state,
    () => state,
  );
}

/** Abonnement à une seule valeur : la page ne se redessine que si cette valeur change. */
export function useTopbarValue<T>(select: (s: TopbarState) => T): T {
  return useSyncExternalStore(
    (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    () => select(state),
    () => select(state),
  );
}
