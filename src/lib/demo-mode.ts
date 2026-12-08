// Mode démonstration : jeu de données fictif (piano + 88 pesées cohérentes)
// écrit dans les mêmes clés locales que la page Saisie, afin que Résultats et
// Comparer affichent immédiatement des graphiques.
import {
  buildCurrentPiano,
  saveCurrentPiano,
  loadPianoProfileById,
  DEMO_PIANO_BUFFER_UUID,
  CURRENT_PIANO_KEY,
  normalizeTypePiano,
  normalizeWho,
} from "@/lib/current-piano";
import { normalizeMaintenanceCode, normalizeUsageCode, normalizeWhoCode } from "@/lib/field-codes";
import { setCompareUnlocked, setGateReady, setResultsVisited } from "@/lib/topbar-store";
import { getLang } from "@/data/translations";
import { resetConsent } from "@/lib/cloud-gate";

const DRAFT_ROWS_KEY = "ptw_draft_rows";
const DRAFT_INFO_KEY = "ptw_draft_info";
export const DEMO_MODE_KEY = "ptw_demo_mode";
/** Interrupteur bistable : "0" = Mode démo sur ON (sinon OFF par défaut). */
export const DEMO_OFF_KEY = "ptw_demo_off";
/** Évènement interne : synchronise instantanément tous les affichages du Mode Démo. */
export const DEMO_MODE_CHANGED_EVENT = "ptw-demo-mode-changed";
/** Verrou à vie : la bannière d'aide de la page Saisie ne s'affiche qu'une fois. */
export const DEMO_BANNER_FOREVER_KEY = "ptw_demo_banner_v2_dismissed";
export const DEMO_BANNER_V2_KEY = DEMO_BANNER_FOREVER_KEY;

/** Vrai si l'interrupteur « Mode démo » est sur OFF (état par défaut au landing). */
export function isDemoOff(): boolean {
  if (!isBrowser()) return true;
  try {
    return window.sessionStorage.getItem(DEMO_OFF_KEY) !== "0";
  } catch {
    return true;
  }
}

/** Positionne l'interrupteur bistable. */
export function setDemoOff(off: boolean) {
  if (!isBrowser()) return;
  try {
    window.sessionStorage.setItem(DEMO_OFF_KEY, off ? "1" : "0");
  } catch {
    /* stockage indisponible */
  }
  window.dispatchEvent(new CustomEvent(DEMO_MODE_CHANGED_EVENT));
}

function isBrowser() {
  return typeof window !== "undefined";
}

/** Actif tant que l'interrupteur n'est pas sur OFF. */
export function isDemoActive(): boolean {
  if (!isBrowser()) return false;
  return !isDemoOff();
}


/** Évènement émis quand le jeu de démonstration est (re)chargé. */
export const DEMO_LOADED_EVENT = "ptw-demo-loaded";

/** Remarques de la fiche de démonstration, traduites selon la langue active. */
export const DEMO_REMARKS_FR = "Profil piano de démo.";
export const DEMO_REMARKS_EN = "Demo piano profile.";

export function demoRemarksText(lang?: "fr" | "en"): string {
  const current = lang ?? getLang();
  return current === "en" ? DEMO_REMARKS_EN : DEMO_REMARKS_FR;
}

/** Vrai si le texte correspond aux remarques de la fiche de démonstration. */
export function isDemoRemarks(value: string | null | undefined): boolean {
  const v = (value ?? "").trim();
  return v === DEMO_REMARKS_FR || v === DEMO_REMARKS_EN;
}

type DemoRows = Array<{ wd: string; wa: string }>;

/** Écrit le jeu de démonstration (fiche + pesées) dans le stockage local. */
function applyDemoData(info: Record<string, string>, rows: DemoRows) {
  try {
    window.localStorage.setItem(DEMO_MODE_KEY, "1");
    window.localStorage.setItem(DRAFT_ROWS_KEY, JSON.stringify(rows));
    window.localStorage.setItem(DRAFT_INFO_KEY, JSON.stringify(info));
  } catch {
    /* stockage indisponible */
  }
  try {
    saveCurrentPiano(
      buildCurrentPiano({
        brand: info["marque"] ?? "",
        model: info["modele"] ?? "",
        serial_number: info["sn_num"] ?? "",
        type_piano: info["type_piano"] ?? "",
        manufacture_year: Number(info["fabrication"]) || null,
        climate_zone: info["climate_zone"] || "Standard",
        maintenance_type: info["entretien"] ?? "",
        usage_level: info["usage_level"] ?? "",
        city: info["ville"] ?? "",
        country: info["pays"] ?? "",
        remarks: info["remarques"] ?? "",
        who: normalizeWhoCode(info["profil_saisie"]),
        mesureDateRaw: info["measurement_date"] ?? "",
        wd: rows.map((r) => r.wd),
        wa: rows.map((r) => r.wa),
      }),
    );
  } catch {
    /* construction indisponible */
  }
  try {
    // Aucun déblocage à l'aveugle : Résultats s'ouvre après la cascade,
    // Comparer après une visite réelle de la page Résultats.
    setGateReady(false);
    setResultsVisited(false);
    setCompareUnlocked(false);
  } catch {
    /* store indisponible */
  }
  try {
    window.dispatchEvent(new CustomEvent(DEMO_LOADED_EVENT));
  } catch {
    /* évènement indisponible */
  }
}

/** Mémorise que la fiche de démo a bien été lue en base pour cette session. */
const DEMO_SYNCED_KEY = "ptw_demo_synced";

/** Animation cascade des 88 touches : une seule fois par session. */
const DEMO_CASCADE_SEEN_KEY = "ptw_demo_cascade_seen";
/** Intervalle strict entre deux touches (88 × 85,25 ms ≈ 7,5 s). */
// Cadence doublée : 88 touches × 42,625 ms ≈ 3,75 s (moitié de l'ancien rythme).
export const DEMO_CASCADE_INTERVAL_MS = 42.625;

/** Vrai si la cascade d'entrée des 88 touches a déjà été jouée cette session. */
export function hasSeenDemoCascade(): boolean {
  if (!isBrowser()) return true;
  try {
    return window.sessionStorage.getItem(DEMO_CASCADE_SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

/** Marque la cascade comme jouée (jusqu'au prochain réarmement du Mode Démo). */
export function markDemoCascadeSeen() {
  if (!isBrowser()) return;
  try {
    window.sessionStorage.setItem(DEMO_CASCADE_SEEN_KEY, "1");
  } catch {
    /* stockage indisponible */
  }
}

/**
 * Réarme l'animation : appelé à chaque bascule de l'interrupteur Mode Démo
 * (OFF et ON) pour que le scan des 88 touches se rejoue à la prochaine
 * entrée sur la page Mesures une fois le Mode Démo réactivé.
 */
export function resetDemoCascadeSeen() {
  if (!isBrowser()) return;
  try {
    window.sessionStorage.removeItem(DEMO_CASCADE_SEEN_KEY);
  } catch {
    /* stockage indisponible */
  }
}

/**
 * Charge le VRAI piano de démonstration depuis la base (ligne tampon
 * `00000000-0000-0000-0000-000000000001`). Aucune donnée locale de secours :
 * si la base est injoignable, l'erreur réseau est propagée.
 */

/** Fiche démo embarquée (copie de la ligne tampon Cloud) : ouverture immédiate, hors ligne. */
const EMBEDDED_DEMO_PROFILE = {
  brand: "YAMAHA", model: "U3", serial_number: "6524444", type_piano: "Upright",
  measurement_date: "2026-09-17", manufacture_year: 2021, climate_zone: "1",
  maintenance_type: "Standard maintenance only", usage_level: "Medium",
  city: "Paris", country: "France", remarks: "", who: "",
  wa_values: [54,62,58,54,62,62,62,62,62,61,57,62,57,62,57,55,62,57,61,62,57,62,57,55,59,62,57,61,57,55,59,62,57,61,57,55,59,62,57,55,59,62,57,61,57,55,59,62,57,61,57,55,59,62,57,61,57,55,59,62,57,61,57,55,59,62,57,61,57,55,59,62,57,61,57,55,59,62,57,61,57,55,59,62,57,61,57,55],
  wd_values: [25,25,23,22,22,24,24,26,28,24,22,22,22,22,22,22,24,22,22,24,22,22,22,22,24,24,22,22,22,22,24,24,22,22,22,22,24,24,22,22,24,24,22,22,22,22,24,24,22,22,22,22,24,24,22,22,22,22,24,24,22,22,22,22,24,24,22,22,22,22,24,24,22,22,22,22,24,24,22,22,22,22,24,24,22,22,22,22],
  friction_values: [15,19,18,16,20,19,19,18,17,18,17,20,18,20,18,17,19,18,20,19,18,20,18,17,18,19,18,20,18,17,18,19,18,20,18,17,18,19,18,17,18,19,18,20,18,17,18,19,18,20,18,17,18,19,18,20,18,17,18,19,18,20,18,17,18,19,18,20,18,17,18,19,18,20,18,17,18,19,18,20,18,17,18,19,18,20,18,17],
  balance_values: [39,43,41,38,42,43,43,44,45,42,40,42,39,42,39,39,43,39,41,43,39,42,39,39,42,43,39,41,39,39,42,43,39,41,39,39,42,43,39,39,42,43,39,41,39,39,42,43,39,41,39,39,42,43,39,41,39,39,42,43,39,41,39,39,42,43,39,41,39,39,42,43,39,41,39,39,42,43,39,41,39,39,42,43,39,41,39,39],
} as unknown as NonNullable<Awaited<ReturnType<typeof loadPianoProfileById>>>;

export async function enableDemoModeAsync() {
  if (!isBrowser()) return;
  // Copie locale de la fiche démo : ouverture immédiate dès le 2e lancement,
  // la base rafraîchit la copie en arrière-plan.
  const CACHE_KEY = "ptw_demo_profile_cache";
  let cached: Awaited<ReturnType<typeof loadPianoProfileById>> = null;
  try { const raw = window.localStorage.getItem(CACHE_KEY); if (raw) cached = JSON.parse(raw); } catch { /* indisponible */ }
  const fetchAndStore = async () => {
    const fresh = await loadPianoProfileById(DEMO_PIANO_BUFFER_UUID, false);
    if (fresh) { try { window.localStorage.setItem(CACHE_KEY, JSON.stringify(fresh)); } catch { /* plein */ } }
    return fresh;
  };
  const profile = cached ?? EMBEDDED_DEMO_PROFILE;
  void fetchAndStore().catch(() => { /* hors ligne : copie embarquée conservée */ });
  if (!profile) throw new Error("Fiche de démonstration introuvable en base.");
  try {
    window.sessionStorage.setItem(DEMO_SYNCED_KEY, "1");
  } catch {
    /* stockage indisponible */
  }
  const info: Record<string, string> = {
    marque: profile.brand ?? "",
    modele: profile.model ?? "",
    type_piano: normalizeTypePiano(profile.type_piano),
    sn_num: profile.serial_number ?? "",
    fabrication: profile.manufacture_year ? String(profile.manufacture_year) : "",
    measurement_date: profile.measurement_date ?? "",
    pays: profile.country ?? "",
    ville: profile.city ?? "",
    climate_zone: profile.climate_zone ?? "",
    entretien: normalizeMaintenanceCode(profile.maintenance_type),
    usage_level: normalizeUsageCode(profile.usage_level),
    profil_saisie: normalizeWho(profile.who),
    remarques: demoRemarksText(),
  };
  const wdValues = Array.isArray(profile.wa_values) ? profile.wa_values : [];
  // Convention unique : wd = Poids descendant (lourd), wa = Poids remontant
  // (léger). La base est normalisée, aucune réorientation au chargement.
  const pairs = wdValues.map((wd, i) => ({ wd, wa: profile.wd_values?.[i] }));
  const rows: DemoRows = pairs.map(({ wd, wa }) => ({
    wd: Number.isFinite(wd) ? String(wd) : "",
    wa: Number.isFinite(wa) ? String(wa) : "",
  }));
  applyDemoData(info, rows);
}

/** Retire toutes les données de démonstration. */
export function disableDemoMode() {
  if (!isBrowser()) return;
  window.dispatchEvent(new CustomEvent("ptw-demo-clearing"));
  try {
    window.localStorage.setItem(DEMO_MODE_KEY, "0");
    window.localStorage.removeItem(DRAFT_ROWS_KEY);
    window.localStorage.removeItem(DRAFT_INFO_KEY);
    window.localStorage.removeItem(CURRENT_PIANO_KEY);
    window.localStorage.removeItem("ptw_security_backup");
    window.sessionStorage.removeItem("ptw_kw_document");
    window.sessionStorage.setItem("ptw_active_weighing_cell", "null");
    window.sessionStorage.setItem("ptw_weighing_mode", "0");
    window.sessionStorage.removeItem(DEMO_SYNCED_KEY);
  } catch {
    /* stockage indisponible */
  }
  try {
    setGateReady(false);
    setResultsVisited(false);
    setCompareUnlocked(false);
  } catch {
    /* store indisponible */
  }
  try {
    // Même évènement qu'au chargement : les pages abonnées (Saisie, Résultats,
    // Comparer) rebasculent à chaud sur la fiche réelle.
    window.dispatchEvent(new CustomEvent(DEMO_LOADED_EVENT));
  } catch {
    /* évènement indisponible */
  }
}

/**
 * Le mode démo est actif par défaut tant que l'interrupteur n'est pas sur OFF.
 */
export function ensureDemoDefault() {
  if (!isBrowser()) return;
  try {
    if (isDemoOff()) return;
    const synced = window.sessionStorage.getItem(DEMO_SYNCED_KEY) === "1";
    if (!synced || window.localStorage.getItem(DEMO_MODE_KEY) !== "1") {
      void enableDemoModeAsync().catch((e) => console.error("Mode démo : lecture Cloud impossible", e));
    }
  } catch {
    /* stockage indisponible */
  }
}

/**
 * Bascule l'interrupteur bistable.
 * - ON → OFF : purge des données de démo, accord d'enregistrement remis à
 *   « non accepté » (tous les champs Info Piano redeviennent modifiables) ;
 * - OFF → ON : rechargement du jeu de démonstration.
 * Retourne le nouvel état (true = Mode démo actif).
 */
export function toggleDemoMode(): boolean {
  if (!isBrowser()) return false;
  const nextActive = isDemoOff();
  setDemoOff(!nextActive);
  // Réarmement systématique de l'animation cascade, quel que soit le sens
  // de la bascule : OFF la remet à zéro, ON la rend prête à rejouer.
  resetDemoCascadeSeen();
  if (nextActive) {
    try {
      window.sessionStorage.removeItem(DEMO_SYNCED_KEY);
      // Première activation du Mode Démo : la bannière d'aide de la page
      // Saisie a rempli son rôle, elle est verrouillée pour toujours.
      window.localStorage.setItem(DEMO_BANNER_FOREVER_KEY, "true");
      // Animation machine à écrire du formulaire au prochain affichage de Saisie.
      window.sessionStorage.setItem("ptw_demo_typewriter_pending", "1");
      window.sessionStorage.setItem("ptw_weighing_mode", "0");
    } catch {
      /* stockage indisponible */
    }
    void enableDemoModeAsync().catch((e) => console.error("Mode démo : lecture Cloud impossible", e));
  } else {
    try {
      window.sessionStorage.removeItem("ptw_demo_typewriter_pending");
      window.sessionStorage.setItem("ptw_weighing_mode", "0");
    } catch {
      /* stockage indisponible */
    }
    disableDemoMode();
    window.dispatchEvent(new CustomEvent("ptw-demo-off"));
    try {
      resetConsent();
    } catch {
      /* store indisponible */
    }
  }
  return nextActive;
}
