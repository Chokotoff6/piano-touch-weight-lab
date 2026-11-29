import { CompactKeypad } from "@/components/weighing/CompactKeypad";
import { TabletWeighingPage } from "@/routes/saisie-tablette";
import { useWeighingView } from "@/lib/weighing-view";
import { useSharedControl } from "@/lib/weighing-controls";
import { CycleLabel } from "@/components/CycleLabel";
import { DRAFT_EDITED_EVENT } from "@/lib/zoom-edit";
import { getPreferences } from "@/lib/preferences";
import { keypadEntry, keypadErase, WEIGHT_RANGES, isOutOfRange, isPedalValue as isPedalEntry, cleanWeightEntry, entryVerdict, rangeMessage, PEDAL_MESSAGE_FR, PEDAL_MESSAGE_EN, COHERENCE_MESSAGE, INCOMPLETE_MESSAGE_FR, isWeighingKeyVisible, nextWeighingKey, markActiveWeightInput } from "@/lib/weighing-engine";
import { weighingReadiness, weighingLockMessage } from "@/lib/weighing-readiness";
import { rememberWeighingCell, readWeighingCell, hasWeighingHandoff, unlockWeighingAudio, playWeighingSound, playReadyChime } from "@/lib/weighing-feedback";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { memo, startTransition, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Redo2, RefreshCw, Undo2 } from "lucide-react";
import {
  hasAnyMeasurement,
  OCTAVE_RANGES,
  saisieGate,
  lockedResultsMessage,
} from "@/lib/required-keys";
import { SmartCombobox, type SmartComboboxHandle } from "@/components/SmartCombobox";
import { InfoDot } from "@/components/InfoDot";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { modelsFor, modelGroupsFor, inferTypeFromModel, addModel, canonicalizeModel } from "@/data/pianoModels";
import { HistoryPointDialog } from "@/components/HistoryPointDialog";
import {
  BRAND_SUGGESTIONS,
  FREQUENT_COUNTRIES,
  SUGGESTED_COUNTRIES,
  type ClimateZone,
} from "@/lib/piano-constants";
import { fallbackZone, resolveClimateZone } from "@/lib/climate";
import {
  datePiano,
  factoryProfile,
  isSerialFormatValid,
  SERIAL_FORMAT_ERROR,
  parseSerialNumber,
} from "@/lib/serial-dating";
import { HONEYPOT_NAME, markCsvOrigin, markSubmission, passesBotChecks } from "@/lib/anti-bot";
import { buildCsv, buildExportFilename, downloadCsv, formatLocalDateTime } from "@/lib/export-csv";
import { parseDiagnosticCsv } from "@/lib/import-csv";
import { getLang, useLang } from "@/data/translations";
import { buildReportPdf, captureReportPages, rawPdfMirror } from "@/lib/pdf-report";
import { generateBlankFormPdf, generateBlankKeyboardPdf } from "@/lib/pdf-blank-form";
import { generateHistoryPdf } from "@/lib/pdf-history";
import { AutoDismissAlert } from "@/components/AutoDismissAlert";

import {
  PdfComparisonChart,
  PdfInfoTable,
  type ChartPoint,
  type PdfInfo,
} from "@/components/PdfReportBlocks";
import { ComparisonChart } from "@/routes/comparer";
import { buildChartData, type RefProfile } from "@/lib/chart-data";

import { buildCurrentPiano, cleanStringOrNull, toCloudTypePiano, normalizeTypePiano, loadCurrentPiano, saveCurrentPiano, saveCurrentPianoToCloud, upsertCurrentPianoBuffer, findHistoryProfileId, CURRENT_PIANO_KEY } from "@/lib/current-piano";

/**
 * Nettoie une chaîne textuelle pour l'injection SQL PostgREST.
 * Retourne strictement `null` si la valeur est absente, vide, composée d'espaces
 * ou égale au mot sentinelle "EMPTY" (insensible à la casse).
 */
function clean(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).normalize("NFC").trim();
  if (!s || s.toUpperCase() === "EMPTY") return null;
  return s;
}

const INVALID_CSV_MESSAGE =
  "⚠️ Fichier non valide. Veuillez importer un fichier CSV généré par l'application Piano Touch Analyzer.";
import { getFingerprint } from "@/lib/fingerprint";
import { enqueuePendingCloudSync } from "@/lib/cloud-sync-queue";
import {
  getOwnDiagnostics,
  type DiagnosticPayload,
  type DiagnosticHistoryRow,
} from "@/lib/diagnostics";
import { getTopbarState, setCloudProfileSaved, setCompareUnlocked, setGateReady, setResultsVisited, setTopbarState, showTopbarAlert, useTopbarValue } from "@/lib/topbar-store";
import { decideCloudAction, markCloudSync, msSinceLastSync, resetConsent, startSheetTimer } from "@/lib/cloud-gate";
import {
  DEMO_LOADED_EVENT,
  DEMO_CASCADE_INTERVAL_MS,
  disableDemoMode,
  hasSeenDemoCascade,
  isDemoActive,
  markDemoCascadeSeen,
  resetDemoCascadeSeen,
  demoRemarksText,
  isDemoRemarks,
  setDemoOff,
  enableDemoModeAsync,
  DEMO_BANNER_FOREVER_KEY,
} from "@/lib/demo-mode";
import {
  MAINTENANCE_CODES,
  USAGE_CODES,
  MAINTENANCE_LABELS_EN,
  MAINTENANCE_LABELS_FR,
  USAGE_LABELS_EN,
  USAGE_LABELS_FR,
  normalizeMaintenanceCode,
  normalizeUsageCode,
  WHO_PRO,
} from "@/lib/field-codes";
import { toast } from "sonner";
import { useInterventions, interventionLabel, parseAntecedents, maintenanceFromAntecedents, ANTECEDENTS_KEY } from "@/lib/interventions";
import { AntecedentsDialog, ANTECEDENTS_DATES_KEY, ANTECEDENTS_CUSTOM_KEY, ANTECEDENTS_DETAILS_KEY, parseCustomAntecedents } from "@/components/AntecedentsDialog";
const parseCustomEntries = (raw: string | undefined) => parseCustomAntecedents(raw).length;
import {
  SECURITY_BACKUP_KEY,
  SAME_DAY_KEY_THRESHOLD,
  DAY_MS,
  buildKwDocument,
  countChangedKeys,
  parseKwDocument,
  readSessionKwDocument,
  rememberKwDocument,
  shouldProposeHistoryPoint,
  activePoint,
  writeKwFile,
  type KwDocument,
  pianoPdfName,
  kwSerial,
  differentSerial,
} from "@/lib/kw-file";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

const ALL_COUNTRIES = Array.from(new Set([...FREQUENT_COUNTRIES, ...SUGGESTED_COUNTRIES]));

const BLACK_KEYS = new Set([
  2, 5, 7, 10, 12, 14, 17, 19, 22, 24, 26, 29, 31, 34, 36, 38, 41, 43, 46, 48, 50, 53, 55, 58, 60,
  62, 65, 67, 70, 72, 74, 77, 79, 82, 84, 86,
]);

const NATURAL_KEY_BREAKS = new Set([3, 10, 15, 22, 27, 34, 39, 46, 51, 58, 63, 70, 75, 82, 87]);

const C_KEYS = new Set([4, 16, 28, 40, 52, 64, 76, 88]);

/** Do# de chaque octave : échantillonnage minimal exigé avec les Do. */
const C_SHARP_KEYS = new Set([5, 17, 29, 41, 53, 65, 77]);

/** Index zéro-based des Do et Do# de La0 à Do8 (Do8 n'a pas de Do#). */
const RAPID_INDEXES = [3, 4, 15, 16, 27, 28, 39, 40, 51, 52, 63, 64, 75, 76, 87] as const;
const RAPID_INDEX_SET = new Set<number>(RAPID_INDEXES);

const PEDAL_HIDE_KEY = "ptw_hide_pedal_alert";
/** Profondeur de l'historique Undo / Redo (20 manipulations). */
const UNDO_LIMIT = 20;


type Row = { wd: string; wa: string };

const EMPTY: Row[] = Array.from({ length: 88 }, () => ({ wd: "", wa: "" }));

/**
 * Case de pesée de la Vue Complète : champ HTML standard, comme la Vue Octave.
 * Aucune interception des touches : le navigateur écrit lui-même les chiffres.
 * 1 chiffre : rien d'autre ne se passe. 2 chiffres : validation, sauvegarde, saut.
 */
/** Rendu mémorisé : redessiné seulement si sa signature change (null = toujours). */
const MemoCell = memo(
  function MemoCell({ render }: { render: () => ReactNode; sig: string | null }) {
    return <>{render()}</>;
  },
  (a, b) => a.sig !== null && a.sig === b.sig,
);

type WeightInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onInput"> & {
  value: string;
  inputRef?: ((el: HTMLInputElement | null) => void) | undefined;
  onFirstDigit?: (() => void) | undefined;
  onCommitValue?: ((value: string, advanced?: boolean) => void) | undefined;
  onCommitDraft?: ((value: string) => void) | undefined;
  /** Saut immédiat (comme la Vue Octave) : renvoie true si la case suivante a pris le focus. */
  onAdvance?: ((value: string) => boolean) | undefined;
};
function WeightInput({ value, inputRef, onFirstDigit, onCommitValue, onCommitDraft, onAdvance, onBlur, ...rest }: WeightInputProps) {
  const elRef = useRef<HTMLInputElement | null>(null);
  const pending = useRef<string | null>(null);
  // Valeur externe modifiée (validation, annulation, import) : affichage aligné.
  useEffect(() => {
    pending.current = null;
    const el = elRef.current;
    if (el && el.value !== value) el.value = value;
  }, [value]);
  return (
    <input
      {...rest}
      ref={(el) => {
        elRef.current = el;
        inputRef?.(el);
      }}
      type="text"
      autoComplete="off"
      defaultValue={value}
      onInput={onCommitValue ? (e) => {
        const el = e.currentTarget;
        let digits = el.value.replace(/[^0-9]/g, "");
        // Case déjà pleine sans sélection (iPad) : on garde le chiffre tapé.
        if (digits.length > 2) {
          const typed = ((e.nativeEvent as InputEvent).data ?? "").replace(/[^0-9]/g, "");
          digits = typed ? typed.slice(-1) : digits.slice(-1);
        }
        if (el.value !== digits) el.value = digits;
        if (digits.length === 2) {
          pending.current = null;
          // Le « 55 » est peint d'abord ; la validation et le saut suivent juste après.
          // Saut de case immédiat dans l'événement de frappe, puis enregistrement après affichage.
          const advanced = onAdvance?.(digits) ?? false;
          // Enregistrement en tâche interruptible : la frappe suivante n'attend jamais.
          startTransition(() => onCommitValue(digits, advanced));
        } else if (digits.length === 1) {
          pending.current = digits;
          onFirstDigit?.();
        } else {
          pending.current = null;
          onCommitValue("");
        }
      } : undefined}
      onBlur={(e) => {
        onBlur?.(e);
        const p = pending.current;
        if (p !== null) {
          pending.current = null;
          onCommitDraft?.(p);
        }
      }}
    />
  );
}

const DRAFT_ROWS_KEY = "ptw_draft_rows";
const NO_HISTORY_ROWS: { id: string; label: string }[] = [];
const DRAFT_INFO_KEY = "ptw_draft_info";

const FORM_INCOMPLETE_MESSAGE =
  "⚠️ Complétez d'abord Marque, Type de piano, Modèle, N° de série, Date fabrication et Intensité d'usage.";
const SAVE_UPDATE_MESSAGE =
  "⚠️ Diagnostic synchronisé avec succès dans la base de données de l'application (Cloud)";
const SAVE_NEW_MESSAGE =
  "⚠️ Nouvelle session de suivi chronologique créée avec succès. Cette fiche historique est archivée de manière étanche dans la base de données cloud pour vos futures comparaisons.";
const ORPHAN_MESSAGE = INCOMPLETE_MESSAGE_FR;

function wrapTooltipText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) current = word;
    else if ((current + " " + word).length <= maxChars) current += " " + word;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function SvgTooltip({ x, y, text }: { x: number; y: number; text: string }) {
  const maxChars = 42;
  const lines = wrapTooltipText(text, maxChars);
  const charWidth = 6.4;
  const lineHeight = 16;
  const padX = 10;
  const padY = 8;
  const width = Math.min(maxChars, Math.max(...lines.map((l) => l.length))) * charWidth + padX * 2;
  const height = lines.length * lineHeight + padY * 2;
  // Toujours entièrement visible : recadrage dans la fenêtre (haut, bas, droite).
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const nav = typeof document !== "undefined" ? (document.querySelector("nav")?.getBoundingClientRect().bottom ?? 0) : 0;
  x = Math.max(8, Math.min(x, vw - width - 8));
  y = Math.max(nav + 8, Math.min(y, vh - height - 8));
  return (
    <svg
      role="alert"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{
        position: "fixed",
        left: x,
        top: y,
        zIndex: 99999,
        pointerEvents: "none",
        overflow: "visible",
      }}
    >
      <g>
        <rect
          x="0"
          y="0"
          width={width}
          height={height}
          rx="4"
          fill="#ffffff"
          opacity="1"
          stroke="#d1d5db"
        />
        {lines.map((line, i) => (
          <text
            key={i}
            x={padX}
            y={padY + lineHeight * (i + 1) - 4}
            fill="#000000"
            fontWeight="600"
            fontSize="12"
            fontFamily="ui-sans-serif, system-ui, Arial, sans-serif"
          >
            {line}
          </text>
        ))}
      </g>
    </svg>
  );
}

type SerialRule = { prefix: boolean; suffix: boolean; autoPrefix?: string };

const BRAND_RULES: Record<string, SerialRule> = {
  YAMAHA: { prefix: true, suffix: false, autoPrefix: "J" },
  KAWAI: { prefix: true, suffix: true, autoPrefix: "F" },
  STEINWAY: { prefix: false, suffix: false },
  BECHSTEIN: { prefix: false, suffix: false },
  PLEYEL: { prefix: false, suffix: false },
};

const DEFAULT_RULE: SerialRule = { prefix: true, suffix: true };

// Valeurs stockées : codes anglais normalisés (cf. src/lib/field-codes.ts).
const MAINTENANCE_OPTIONS = MAINTENANCE_CODES;
const USAGE_OPTIONS = USAGE_CODES;

const BLACK_RATIO = 0.66;

// décalages réels des touches noires (en largeur de touche blanche),
// mesurés depuis la séparation entre les deux blanches voisines
const BLACK_OFFSET: Record<number, number> = {
  1: 0, // do#
  3: 0, // ré#
  6: 0, // fa#
  8: 0, // sol#
  10: 0, // la#
};

const pitchClass = (key: number) => (key + 20) % 12;

// ---------------------------------------------------------------------------
// Classes Tailwind partagées (source unique de vérité visuelle)
// ---------------------------------------------------------------------------

/** Cadre encadré avec titre à cheval sur la bordure supérieure. */
const FRAME_CLASS = "relative rounded-md border-2 border-foreground bg-card p-4 pt-5";
const FRAME_TITLE_CLASS = "absolute -top-3.5 left-4 max-w-[calc(100%-2rem)] bg-card px-2 text-lg font-bold text-black";
/** Champ texte standard du formulaire. */
const INPUT_CLASS =
  "mt-1 h-8 w-full rounded border border-foreground/60 bg-white px-2 text-sm font-normal not-italic text-foreground outline-none focus:border-ring focus:ring-1 focus:ring-ring placeholder:text-sm placeholder:font-normal placeholder:text-muted-foreground placeholder:italic disabled:bg-muted/50 disabled:text-muted-foreground";
/** Label principal du cadre « Informations piano ». */
const FIELD_LABEL_CLASS = "text-lg font-semibold text-black";
/** Sous-label secondaire (numéro de série éclaté). */
const SUB_LABEL_CLASS = "text-sm font-normal italic text-black";
/** Colonne d'étiquettes à gauche des claviers. */
const SIDE_LABEL_CLASS = "min-w-[120px] w-32 text-right";

// ---------------------------------------------------------------------------
// Petits composants internes
// ---------------------------------------------------------------------------

/** Cadre borduré dont le titre chevauche la bordure supérieure (effet fieldset/legend). */
function Frame({
  title,
  className = "",
  innerRef,
  children,
}: {
  title: ReactNode;
  className?: string;
  innerRef?: (node: HTMLElement | null) => void;
  children: ReactNode;
}) {
  return (
    <section className={`${FRAME_CLASS} ${className}`} ref={innerRef}>
      <h2 className={FRAME_TITLE_CLASS}>{title}</h2>
      {children}
    </section>
  );
}

/** Invitation facultative aux antécédents avant KeyWeight (infobulle + message Pesée). */
const antecedentsInvite = (en: boolean) =>
  en
    ? "Complete in a few clicks the service history of this piano prior to KeyWeight (will be included in the technical log PDF) - Optional"
    : "Complétez en quelques clics l'historique d'interventions sur ce piano avant KeyWeight (sera inclus dans carnet technique PDF) - Optionnel";

/** Style unifié calqué sur l'infobulle « Erreur mécanique ». */
const UNIFIED_TOOLTIP_CLASS =
  "z-[99999] max-w-[min(18rem,calc(100vw-2rem))] whitespace-normal break-words rounded border border-gray-300 !bg-white px-2.5 py-2 text-left text-xs font-semibold leading-4 !text-black shadow-md";

/** Style des dialogues calqué sur la confirmation du bouton Reset. */
const RESET_STYLE_BOX =
  "w-[min(42rem,calc(100vw-2rem))] max-w-none !rounded-md !border !border-gray-300 !bg-white p-6 !text-gray-950 !shadow-lg";
const RESET_STYLE_BTN =
  "mt-0 h-auto whitespace-normal rounded border border-gray-950/40 !bg-white px-3 py-1.5 text-sm font-bold !text-gray-950 shadow-none hover:!bg-gray-100";

/** Survol accessible même si le contrôle intérieur est désactivé. */
function LockedIdentityTooltip({ id, locked, active, seen, onOpenChange, children }: {
  id: string; locked: boolean; active: string | null; seen: boolean;
  onOpenChange: (id: string, open: boolean) => void; children: ReactNode;
}) {
  const en = useLang() === "en";
  if (!locked) return <>{children}</>;
  void active; void seen; void onOpenChange; void id;
  return <Tooltip>
    <TooltipTrigger asChild><span className="block">{children}</span></TooltipTrigger>
    <TooltipContent side="top" className={UNIFIED_TOOLTIP_CLASS}>
      {en
        ? "Fields locked for this piano. Use the 'Reset' button to change instrument."
        : "Champs verrouillés pour ce piano. Utilisez le bouton « Reset » pour changer d'instrument."}
    </TooltipContent>
  </Tooltip>;
}

/** Modèle bloqué tant que le type de piano n'est pas choisi. */
function TypeFirstTooltip({ active, en, children }: { active: boolean; en: boolean; children: ReactNode }) {
  // Structure stable (jamais démontée) : le combobox Modèle survit au choix du type.
  return <Tooltip {...(active ? {} : { open: false })}>
    <TooltipTrigger asChild><span className="block">{children}</span></TooltipTrigger>
    <TooltipContent side="top" className={UNIFIED_TOOLTIP_CLASS}>
      {en ? "Select piano type first" : "Sélectionner d'abord le type de piano"}
    </TooltipContent>
  </Tooltip>;
}

// ---------------------------------------------------------------------------
// Grille clavier : calcul des colonnes alignées sur le pixel physique
// ---------------------------------------------------------------------------

function useSnappedGrid(from: number, to: number) {
  return useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const keys = Array.from({ length: to - from + 1 }, (_, i) => from + i);
      const snap = () => {
        const parent = node.parentElement;
        if (!parent) return;
        // Encombrement de la colonne d'étiquettes gauche, mesuré précisément
        // pour chaque section (le premier enfant du conteneur peut être le bloc
        // Annuler/Rétablir, dont la largeur ne représente pas les étiquettes).
        const labelsEl = parent.querySelector<HTMLElement>(".technical-labels");
        const labelsWidth = labelsEl ? labelsEl.getBoundingClientRect().width : 0;
        const avail = parent.getBoundingClientRect().width - labelsWidth;
        const dpr = window.devicePixelRatio || 1;
        const px = (n: number) => Math.round(n * dpr) / dpr;
        const whites = keys.filter((k) => !BLACK_KEYS.has(k)).length;
        // largeur blanche visible identique pour toutes les touches
        const v = Math.floor((avail * dpr) / whites) / dpr;
        const b = (2 * Math.round((v * BLACK_RATIO * dpr) / 2)) / dpr;

        // bornes visibles des blanches + centres décalés des noires
        let whiteIdx = 0;
        const meta = keys.map((k) => {
          if (BLACK_KEYS.has(k)) {
            const boundary = px(whiteIdx * v);
            const center = boundary + (BLACK_OFFSET[pitchClass(k)] ?? 0) * v;
            const start = px(center - b / 2);
            return { black: true, boundary, start, end: start + b };
          }

          const i = whiteIdx++;
          return { black: false, boundary: 0, start: px(i * v), end: px((i + 1) * v) };
        });

        // colonnes : les blanches absorbent la place prise par les noires
        const cols = meta.map((m, i) => {
          if (m.black) return { start: m.start, end: m.end };
          const prev = meta[i - 1];
          const next = meta[i + 1];
          return {
            start: prev?.black ? prev.end : m.start,
            end: next?.black ? next.start : m.end,
          };
        });

        // bord droit de la dernière touche blanche visible
        const lastWhiteIdx = meta.reduce((last, m, i) => (m.black ? last : i), -1);
        const lastCol = cols[lastWhiteIdx >= 0 ? lastWhiteIdx : cols.length - 1];
        const resultRight = lastCol?.end ?? cols[cols.length - 1]!.end;

        const template = cols.map((c) => `${c.end - c.start}px`).join(" ");
        node.style.gridTemplateColumns = template;
        node.style.setProperty("--black-col", `${b}px`);
        node.style.setProperty("--white-col", `${v}px`);
        node.style.setProperty("--hairline", `${1 / dpr}px`);
        node.style.setProperty("--result-right", `${px(resultRight)}px`);

        const applyVars = (container: HTMLElement) => {
          Array.from(container.children).forEach((child, i) => {
            const el = child as HTMLElement;
            const m = meta[i];
            const c = cols[i];
            if (!m || !c) return;
            if (m.black) {
              el.style.setProperty("--line-x", `${px(m.boundary - c.start)}px`);
              el.style.removeProperty("--shift");
              el.style.removeProperty("--wstart");
            } else {
              el.style.setProperty(
                "--shift",
                `${px((m.start + m.end) / 2 - (c.start + c.end) / 2)}px`,
              );
              const ws = px(m.start - c.start);
              el.style.setProperty("--wstart", `${ws}px`);
              el.style.setProperty("--sep", ws < 0 ? "0px" : "var(--hairline, 1px)");
              el.style.removeProperty("--line-x");
            }
          });
        };

        node
          .closest("section")
          ?.querySelectorAll<HTMLElement>(".result-grid")
          .forEach((g) => {
            g.style.gridTemplateColumns = template;
            g.style.setProperty("--hairline", `${1 / dpr}px`);
            g.style.setProperty("--white-col", `${v}px`);
            g.style.setProperty("--black-col", `${b}px`);
            g.style.setProperty("--result-right", `${px(resultRight)}px`);
            applyVars(g);
          });

        applyVars(node);
      };
      snap();
      const ro = new ResizeObserver(snap);
      ro.observe(node.parentElement ?? node);
    },
    [from, to],
  );
}

// ---------------------------------------------------------------------------
// Route
// ---------------------------------------------------------------------------

export const Route = createFileRoute("/saisie")({
  head: () => ({
    meta: [
      { title: "Saisie des mesures — KeyWeight" },
      {
        name: "description",
        content:
          "Saisie des poids descendant (PD) et remontant (PR) des 88 touches, avec calcul automatique de la friction et de la balance.",
      },
      { property: "og:title", content: "Pesée — KeyWeight" },
      {
        property: "og:description",
        content: "Consignez Wd et Wa sur 88 touches et obtenez friction et balance instantanément.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { demo?: string } =>
    typeof search["demo"] === "string" ? { demo: search["demo"] } : {},
  component: Index,
});

// ---------------------------------------------------------------------------
// Page Saisie
// ---------------------------------------------------------------------------

function Index() {
  const [rows, setRows] = useState<Row[]>(EMPTY);
  // Calculs d'affichage (moyennes, alertes, résumé, graphiques) en basse priorité :
  // jamais dans le fil synchrone de la frappe.
  const deferredRows = useDeferredValue(rows);
  const [info, setInfo] = useState<Record<string, string>>({});
  const [isDirty, setIsDirty] = useState(false);
  const isDirtyRef = useRef(false);
  useEffect(() => { isDirtyRef.current = isDirty; }, [isDirty]);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [blockMessage, setBlockMessage] = useState<string | null>(null);
  const [blockAnchor, setBlockAnchor] = useState<{ x: number; y: number; text?: string } | null>(null);
  const blockAnchorTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Ancre le message FF de fourchette sous la case fautive (persistant). */
  const [rangeAnchor, setRangeAnchor] = useState<{ x: number; y: number; field: "wd" | "wa" } | null>(null);
  const rangeTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Clés dont le message FF est déjà consommé : interdiction de réapparition. */
  const rangeDismissed = useRef<Set<string>>(new Set());
  const rangeKeyRef = useRef<string | null>(null);
  const coherenceDismissed = useRef<Set<number>>(new Set());
  /** Mode pesée : formulaire masqué, bandeau résumé affiché. */
  // Atterrissage prioritaire : ?demo=true force le formulaire avant tout rendu.
  if (typeof window !== "undefined") {
    try {
      if (new URLSearchParams(window.location.search).get("demo") === "true") {
        window.sessionStorage.setItem("ptw_weighing_mode", "0");
      }
    } catch {
      /* stockage indisponible */
    }
  }
  const [weighingMode, setWeighingMode] = useState(false);
  const { octaveView: octaveChoice, chooseOctave } = useWeighingView();
  const [coarsePointer, setCoarsePointer] = useState(false);
  useEffect(() => { setCoarsePointer(!!window.matchMedia?.("(pointer: coarse)").matches); }, []);
  // Écran tactile : Vue Octave ET Vue Complète passent par le moteur tactile autonome (saisie-tablette).
  const octaveView = octaveChoice || coarsePointer;
  const compactPad = weighingMode && !octaveView && coarsePointer;
  const selectionCleared = useRef(false);
  const [padOpen, setPadOpen] = useState(false);
  const padReplace = useRef(true);
  const octaveViewRef = useRef(octaveView);
  const reloadDraftRef = useRef<(() => void) | null>(null);
  /** Filtrage visuel cyclique des touches affichées à l'écran. */
  const [viewFilter, setViewFilter] = useSharedControl<"all" | "white" | "black">("ptw_ctrl_view_filter", "all", octaveView);
  const [alertsOn, setAlertsOn] = useSharedControl("ptw_ctrl_alerts", false, octaveView);
  // Alertes de régulation (identiques à la Vue Octave) : PD s'écartant de la
  // moyenne de ses voisines de plus que la tolérance des Préférences.
  const alertKeys = useMemo(() => {
    const out = new Set<number>();
    if (!alertsOn) return out;
    const tol = getPreferences().corridorG;
    if (!(tol > 0)) return out;
    const v = deferredRows.map((r) => (r.wd.trim() ? Number(r.wd) : NaN));
    v.forEach((x, i) => {
      if (!Number.isFinite(x)) return;
      const nb = [v[i - 2], v[i - 1], v[i + 1], v[i + 2]].filter((y): y is number => y !== undefined && Number.isFinite(y));
      if (nb.length >= 2 && Math.abs(x - nb.reduce((p, q) => p + q, 0) / nb.length) > tol) out.add(i);
    });
    return out;
  }, [alertsOn, deferredRows]);
  // Filtre « Poids » : Descendants (wd seul), Remontants (wa seul) ou Tous.
  const [weightFilter, setWeightFilter] = useSharedControl<"all" | "wd" | "wa">("ptw_ctrl_weight_filter", "all", octaveView);
  // Le Mode Rapide survit aux navigations : il est relu depuis le stockage
  // local au montage (sinon un retour depuis Résultats le réinitialisait).
  const [rapidMode, setRapidMode] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem("ptw_rapid_mode") === "1";
    } catch {
      return false;
    }
  });

  // Bulle d'aide « Ajustez mode saisie → » : à l'arrivée en mode pesée sur un
  // piano vierge, 5 s, clignote une fois à 1 s, s'éteint au moindre clic/frappe.
  const [showModeTip, setShowModeTip] = useState(false);
  useEffect(() => {
    if (!weighingMode) { setShowModeTip(false); return; }
    const start = window.setTimeout(() => {
      if (hasAnyMeasurement(rowsRef.current)) return;
      setShowModeTip(true);
    }, 200);
    const end = window.setTimeout(() => setShowModeTip(false), 5200);
    const off = () => setShowModeTip(false);
    document.addEventListener("pointerdown", off, true);
    document.addEventListener("keydown", off, true);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(end);
      document.removeEventListener("pointerdown", off, true);
      document.removeEventListener("keydown", off, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weighingMode]);

  // Persistance du Mode Rapide : tant qu'il reste actif, les graphiques des
  // pages de diagnostic s'ouvrent par défaut en rendu « Réel » (échelle 88
  // notes, interpolation linéaire entre les points mesurés).
  // Retour de la Vue Octave : le mode Libre / Do-Do# choisi là-bas est relu.
  useEffect(() => {
    if (octaveView) return;
    try { setRapidMode(window.localStorage.getItem("ptw_rapid_mode") === "1"); } catch { /* indisponible */ }
  }, [octaveView]);
  useEffect(() => {
    try {
      window.localStorage.setItem("ptw_rapid_mode", rapidMode ? "1" : "0");
    } catch {
      /* stockage indisponible */
    }
  }, [rapidMode]);
  /** Synchronise la vue (formulaire / clavier) avec la barre du haut. */
  useEffect(() => {
    setTopbarState({ weighingMode });
  }, [weighingMode]);
  useEffect(() => () => setTopbarState({ weighingMode: false }), []);

  /** Retour depuis Résultats / Comparer : on rouvre directement l'écran clavier.
      Exception : arrivée depuis l'accueil avec ?demo=true → atterrissage
      impératif sur le formulaire (jamais sur le clavier). */
  useLayoutEffect(() => {
    try {
      const fromHomeDemo =
        demoParam === "true" || new URLSearchParams(window.location.search).get("demo") === "true";
      if (fromHomeDemo) {
        window.sessionStorage.setItem("ptw_weighing_mode", "0");
        setWeighingMode(false);
        weighingModeRef.current = false;
        return;
      }
      if (window.sessionStorage.getItem("ptw_weighing_mode") === "1") setWeighingMode(true);
    } catch {
      /* stockage indisponible */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    try {
      window.sessionStorage.setItem("ptw_weighing_mode", weighingMode ? "1" : "0");
    } catch {
      /* stockage indisponible */
    }
  }, [weighingMode]);
  const weighingBtnRef = useRef<HTMLButtonElement | null>(null);
  const [coherenceIndex, setCoherenceIndex] = useState<number | null>(null);
  const [coherenceAnchor, setCoherenceAnchor] = useState<{ x: number; y: number } | null>(null);
  const remarquesRef = useRef<HTMLTextAreaElement | null>(null);
  const modelComboRef = useRef<SmartComboboxHandle | null>(null);
  const [lockedHintSeen, setLockedHintSeen] = useState(false);
  const [lockedHintActive, setLockedHintActive] = useState<string | null>(null);
  const blockTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const coherenceTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** Miroir des erreurs : permet de verrouiller le curseur dans une case fautive. */
  const errorsRef = useRef<Record<string, string>>({});
  errorsRef.current = errors;
  /** Miroir des binômes incomplets (une seule case remplie sur la touche). */
  const orphanRef = useRef<number[]>([]);
  /** Binômes déclarés incomplets À LA SORTIE de la touche (cadre rouge). */
  const [incompletePairs, setIncompletePairs] = useState<number[]>([]);
  const incompleteRef = useRef<number[]>([]);
  incompleteRef.current = incompletePairs;
  /** Binôme actuellement verrouillé : interdiction absolue d'en sortir. */
  const lockedPairRef = useRef<number | null>(null);


  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  /** Miroir toujours à jour des 88 touches (évite les closures périmées). */
  const rowsRef = useRef<Row[]>(EMPTY);
  /** Anti-rebond : vrai tant qu'un déplacement de focus n'est pas stabilisé. */
  const navLock = useRef(false);
  const skipBlurCommit = useRef<string | null>(null);
  /** Son de saut joué à l'arrivée réelle du focus sur la case visée. */
  const pendingKeySound = useRef<string | null>(null);
  /** Miroir du mode pesée, lisible depuis les setTimeout. */
  const weighingModeRef = useRef(false);
  const snRef = useRef<Record<string, HTMLInputElement | null>>({});
  const fabricationTouched = useRef(false);
  const [climateZone, setClimateZone] = useState<ClimateZone | null>(null);
  const [honeypot, setHoneypot] = useState("");
  const topbarState = { cloudProfileSaved: useTopbarValue((t) => t.cloudProfileSaved) };
  // Protection d'ADN : identité figée uniquement après enregistrement définitif au cloud via « J'accepte ».
  const identityLocked = topbarState.cloudProfileSaved && Boolean(String(info["marque"] ?? "").trim());
  useEffect(() => {
    if (!identityLocked) {
      setLockedHintSeen(false);
      setLockedHintActive(null);
    }
  }, [identityLocked]);
  const onLockedHintChange = (id: string, open: boolean) => {
    if (open) {
      if (!lockedHintSeen) setLockedHintActive(id);
    } else if (lockedHintActive === id) {
      setLockedHintActive(null);
      setLockedHintSeen(true);
    }
  };
  // Chronomètre d'ouverture de fiche (base du contrôle anti-robot temporel).
  useEffect(() => {
    startSheetTimer();
  }, []);
  const [currentDbId, setCurrentDbId] = useState<string | null>(null);
  const [askUpdate, setAskUpdate] = useState(false);
  // Export demandé en attente de la décision cloud (modale INSERT/UPSERT).
  const pendingExport = useRef<"csv" | "pdf" | null>(null);
  // Navigation "Comparer" en attente de la décision cloud (modale INSERT/UPSERT).
  const pendingCompare = useRef(false);
  // Numéro de série effectivement enregistré : sert au CRITÈRE 1 (série inconnue → INSERT).
  const savedSerialRef = useRef<string>("");
  // Le consentement RGPD est confiné à la page Résultats (/resultats) : aucune
  // case à cocher ni alerte de partage n'existe sur la page Saisie.
  // Photographie des 88 touches et du jour du dernier envoi cloud (seuil des 5 touches).
  const savedRowsRef = useRef<Row[]>([]);
  const savedDateRef = useRef<string>("");
  const CLOUD_SESSION_STATE_KEY = "ptw_cloud_session_state";

  const [isExporting, setIsExporting] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInfoRef = useRef<HTMLDivElement | null>(null);
  const pdfChartRef = useRef<HTMLDivElement | null>(null);
  // Conteneur des 4 cadres web (mode N/B séparé) capturés tels quels pour les pages 2 et 3.
  const pdfFramesRef = useRef<HTMLDivElement | null>(null);

  const moyennesRef = useRef<HTMLElement | null>(null);
  // Bloc PDF monté uniquement pendant l'export : évite le recalcul des graphiques cachés à chaque frappe (iPad Air 2).
  const [pdfMounted, setPdfMounted] = useState(false);
  const mesuresRef = useRef<HTMLElement | null>(null);
  const pdfMesuresRef = useRef<HTMLElement | null>(null);

  const navigate = useNavigate();
  const lang = useLang();
  const en = lang === "en";

  const gridRef1 = useSnappedGrid(1, 44);
  const gridRef2 = useSnappedGrid(45, 88);
  const pdfGridRef1 = useSnappedGrid(1, 44);
  const pdfGridRef2 = useSnappedGrid(45, 88);
  /** Alerte pédale de sustain (PD > 60) et son option « ne plus afficher ». */
  const [pedalAlert, setPedalAlertState] = useState(false);
  const [pedalAnchor, setPedalAnchor] = useState<{ x: number; y: number } | null>(null);
  const pedalTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Ferme l'alerte sustain (sans saut de case) et annule son minuteur. */
  const setPedalAlert = (v: boolean) => {
    if (!v) {
      if (pedalTimeout.current) clearTimeout(pedalTimeout.current);
      pedalTimeout.current = null;
      setPedalAnchor(null);
    }
    setPedalAlertState(v);
  };
  const [undoStack, setUndoStack] = useState<Row[][]>([]);
  const [redoStack, setRedoStack] = useState<Row[][]>([]);
  /** Ancrages de calage des boutons Undo/Redo dans le bloc de touches 45-88. */
  const sheet2Ref = useRef<HTMLDivElement | null>(null);
  const key45Ref = useRef<HTMLDivElement | null>(null);
  const wdLabel2Ref = useRef<HTMLDivElement | null>(null);
  const undoGroupRef = useRef<HTMLDivElement | null>(null);
  const [undoPos, setUndoPos] = useState<{ left: number; top: number } | null>(null);

  const pedalCount = useRef(0);
  const pedalOrigin = useRef<{ index: number; field: "wd" | "wa" } | null>(null);

  const [hidePedalAlert, setHidePedalAlert] = useState(false);
  /** Valeur mémorisée avant effacement automatique au clic dans une case. */
  const prevWeight = useRef<Record<string, string>>({});

  // --- Persistance locale (filet de sécurité) -------------------------------

  const draftLoaded = useRef(false);

  // --- Animation cascade Mode Démo (rejouée à chaque réactivation) -------
  const cascadeTimer = useRef<number | null>(null);
  const cascadeTarget = useRef<Row[] | null>(null);
  const cascadeIndex = useRef(0);
  const cascadeStarted = useRef(false);

  const stopCascadeTimer = () => {
    if (cascadeTimer.current !== null) {
      window.clearInterval(cascadeTimer.current);
      cascadeTimer.current = null;
    }
  };

  /**
   * Démarre le remplissage animé des 88 touches (Mode Démo uniquement,
   * première visite de la session). Renvoie true si la cascade a démarré —
   * l'appelant ne doit alors PAS appliquer les lignes directement.
   */
  const maybeStartCascade = (fullRows: Row[]): boolean => {
    if (cascadeStarted.current) return false;
    // La cascade ne se joue que lorsque le clavier est réellement à l'écran.
    if (!weighingModeRef.current) return false;
    if (!isDemoActive() || hasSeenDemoCascade()) return false;
    if (!Array.isArray(fullRows) || fullRows.length !== 88) return false;
    if (!fullRows.some((r) => r.wd || r.wa)) return false;
    // Animations OFF : remplissage des 88 touches en une seule mise à jour.
    if (!getPreferences().animations) {
      cascadeStarted.current = true;
      setRows(fullRows.map((r) => ({ ...r })));
      markDemoCascadeSeen();
      return true;
    }
    cascadeStarted.current = true;
    cascadeTarget.current = fullRows;
    cascadeIndex.current = 0;
    setRows(EMPTY.map((r) => ({ ...r })));
    // Cadence basée sur le temps écoulé : même si le navigateur ralentit les
    // minuteurs d'un onglet inactif, la durée totale reste de 15 secondes.
    const startedAt = performance.now();
    cascadeTimer.current = window.setInterval(() => {
      const target = cascadeTarget.current;
      if (!target) {
        stopCascadeTimer();
        return;
      }
      const due = Math.min(
        88,
        Math.floor((performance.now() - startedAt) / DEMO_CASCADE_INTERVAL_MS),
      );
      if (due > cascadeIndex.current) {
        const from = cascadeIndex.current;
        cascadeIndex.current = due;
        setRows((prev) =>
          prev.map((r, idx) => (idx >= from && idx < due ? { ...target[idx]! } : r)),
        );
      }
      if (due >= 88) {
        stopCascadeTimer();
        cascadeTarget.current = null;
        markDemoCascadeSeen();
      }
    }, DEMO_CASCADE_INTERVAL_MS);
    return true;
  };

  /**
   * Frappe utilisateur pendant la cascade : on termine instantanément en
   * remplissant les touches restantes sans écraser ce qui est déjà saisi.
   */
  const finishCascadeEarly = () => {
    const target = cascadeTarget.current;
    if (!target) return;
    stopCascadeTimer();
    setRows((prev) => prev.map((r, i) => (r.wd || r.wa ? r : { ...target[i]! })));
    cascadeTarget.current = null;
    markDemoCascadeSeen();
  };

  // --- Régénération démo accélérée pour le Mode Rapide -------------------
  const rapidDemoTimer = useRef<number | null>(null);
  const normalDemoDelay = useRef<number | null>(null);
  // Le brouillon est vidé puis ne contient que les Do/Do# en mode rapide :
  // conserver à part les 88 pesées pour le retour en mode normal.
  const fullDemoRows = useRef<Row[] | null>(null);
  const stopRapidDemoTimer = () => {
    if (rapidDemoTimer.current !== null) {
      window.clearInterval(rapidDemoTimer.current);
      rapidDemoTimer.current = null;
    }
  };
  const stopNormalDemoDelay = () => {
    if (normalDemoDelay.current !== null) {
      window.clearTimeout(normalDemoDelay.current);
      normalDemoDelay.current = null;
    }
  };
  const getFullDemoRows = (): Row[] => {
    if (cascadeTarget.current?.length === 88) return cascadeTarget.current;
    if (fullDemoRows.current?.length === 88) return fullDemoRows.current;
    // current_piano conserve la fiche démo complète même si le brouillon
    // visible a déjà été réduit aux 15 touches du Mode Rapide.
    const saved = loadCurrentPiano();
    if (saved?.wa_values?.length === 88 && saved.wd_values?.length === 88) {
      return saved.wa_values.map((wd, i) => ({
        wd: Number.isFinite(wd) ? String(wd) : "",
        wa: Number.isFinite(saved.wd_values[i]) ? String(saved.wd_values[i]) : "",
      }));
    }
    try {
      const raw = window.localStorage.getItem(DRAFT_ROWS_KEY);
      const parsed = raw ? (JSON.parse(raw) as Row[]) : null;
      if (Array.isArray(parsed) && parsed.length === 88) return parsed;
    } catch {
      /* stockage indisponible */
    }
    return rowsRef.current;
  };

  /**
   * Bascule en Mode Rapide pendant le Mode Démo : coupe l'animation des 88
   * touches, vide le clavier et réinjecte uniquement les Do/Do#.
   */
  const restartDemoForRapid = () => {
    stopCascadeTimer();
    stopRapidDemoTimer();
    stopNormalDemoDelay();
    const source = getFullDemoRows();
    const target = source.map((r) => ({ wd: r?.wd ?? "", wa: r?.wa ?? "" }));
    fullDemoRows.current = target;
    cascadeTarget.current = null;
    cascadeStarted.current = true;
    markDemoCascadeSeen();
    setRows(EMPTY.map((r) => ({ ...r })));
    let step = 0;
    rapidDemoTimer.current = window.setInterval(() => {
      const idx = RAPID_INDEXES[step];
      if (idx === undefined) {
        stopRapidDemoTimer();
        return;
      }
      step += 1;
      setRows((prev) => prev.map((r, i) => (i === idx ? { ...target[i]! } : r)));
    }, 60);
  };

  /**
   * Retour au Mode Normal pendant le Mode Démo : clavier vidé, puis cascade
   * mauve complète rejouée sur l'intégralité des 88 touches.
   */
  const restartDemoForNormal = () => {
    stopCascadeTimer();
    stopRapidDemoTimer();
    stopNormalDemoDelay();
    const source = getFullDemoRows();
    const target = source.map((r) => ({ wd: r?.wd ?? "", wa: r?.wa ?? "" }));
    cascadeTarget.current = null;
    cascadeStarted.current = false;
    resetDemoCascadeSeen();
    setRows(EMPTY.map((r) => ({ ...r })));
    // Laisse React retirer la classe « invisible » des 76 touches avant la cascade.
    normalDemoDelay.current = window.setTimeout(() => {
      normalDemoDelay.current = null;
      if (!isDemoActive()) return;
      if (!maybeStartCascade(target)) setRows(target);
    }, 50);
  };

  // Nettoyage des minuteurs à la sortie de la page.
  useEffect(
    () => () => {
      stopCascadeTimer();
      stopRapidDemoTimer();
      stopNormalDemoDelay();
    },
    [],
  );

  // --- Couleur mauve et animation machine à écrire (Mode Démo) ------------
  const [demoInk, setDemoInk] = useState(() => isDemoActive());
  const [showResumeModal, setShowResumeModal] = useState(false);
  /** Vrai uniquement tant que le formulaire affiche les valeurs écrites par l'animation. */
  const [demoTyped, setDemoTyped] = useState(false);
  /** Encre mauve restaurée au retour sur la page alors que le Mode Démo est resté ON. */
  const [demoPersistedInk, setDemoPersistedInk] = useState(false);
  const [, setShowDemoAuto] = useState(false);
  const demoAutoTarget = useRef<Record<string, string> | null>(null);
  const demoTargetRef = useRef<Record<string, string> | null>(null);
  const typewriterTimer = useRef<number | null>(null);
  const typewriterDelayTimer = useRef<number | null>(null);
  const stopTypewriter = () => {
    if (typewriterDelayTimer.current !== null) {
      window.clearTimeout(typewriterDelayTimer.current);
      typewriterDelayTimer.current = null;
    }
    if (typewriterTimer.current !== null) {
      window.clearInterval(typewriterTimer.current);
      typewriterTimer.current = null;
    }
  };

  /**
   * Réarmement central des verrous de la machine à écrire démo :
   * autorise un nouveau démarrage et purge le temporisateur en attente.
   * Point d'entrée unique — toute bascule de flux (accueil ?demo=true,
   * interrupteur Mode Démo, retour mesures → formulaire) repasse ici.
   */
  const resetTypewriterSecurity = () => {
    initialTypewriterStartedRef.current = false;
    if (typewriterDelayTimer.current !== null) {
      window.clearTimeout(typewriterDelayTimer.current);
      typewriterDelayTimer.current = null;
    }
  };

  // Géolocalisation « Just-In-Time » : plus aucun fetch au montage.
  // La capture IP + zone climatique s'exécute exclusivement au clic
  // d'enregistrement, dans syncAndFinish(), via fetchGeoAndClimate().

  // Lancement automatique du Mode Démo via /saisie?demo=true (lien de l'accueil).
  const { demo: demoParam } = Route.useSearch();
  useEffect(() => {
    resetTypewriterSecurity();
    const fromUrl =
      demoParam === "true" ||
      new URLSearchParams(window.location.search).get("demo") === "true";
    if (!fromUrl) return;
    try {
      window.localStorage.removeItem(DRAFT_INFO_KEY);
    } catch {
      /* stockage indisponible */
    }
    setInfo({});
    setWeighingMode(false);
    setDemoOff(false);
    resetDemoCascadeSeen();
    setDemoInk(true);
    try {
      window.sessionStorage.removeItem("ptw_demo_synced");
      window.localStorage.setItem(DEMO_BANNER_FOREVER_KEY, "true");
      window.sessionStorage.setItem("ptw_demo_typewriter_pending", "1");
      window.sessionStorage.setItem("ptw_weighing_mode", "0");
    } catch {
      /* stockage indisponible */
    }
    window.history.replaceState({}, "", "/saisie");
    void enableDemoModeAsync().catch((e) => console.error("Mode démo : lecture Cloud impossible", e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    setDemoInk(isDemoActive());
    const sync = () => {
      const active = isDemoActive();
      setDemoInk(active);
      // Réarmement : chaque bascule ON/OFF permet de rejouer la cascade.
      cascadeStarted.current = false;
      if (!active) {
        // Reset OFF : formulaire et clavier vierges, encre noire standard.
        stopTypewriter();
        initialTypewriterStartedRef.current = false;
        setShowDemoAuto(false);
        demoAutoTarget.current = null;
        stopCascadeTimer();
        stopRapidDemoTimer();
        stopNormalDemoDelay();
        fullDemoRows.current = null;
        demoTargetRef.current = null;
        setDemoTyped(false);
        setDemoPersistedInk(false);
        setInfo({});
        setRows(EMPTY.map((r) => ({ ...r })));
        setWeighingMode(false);
      }
    };
    window.addEventListener(DEMO_LOADED_EVENT, sync);
    return () => {
      window.removeEventListener(DEMO_LOADED_EVENT, sync);
      stopTypewriter();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const DEMO_TYPE_DURATION_MS = 3000;
  const DEMO_BLANK_PAUSE_MS = 250;

  /**
   * Déverse la fiche démo (lue en base) dans le formulaire en exactement 3 s :
   * lettre par lettre pour les champs texte, apparition successive pour les listes.
   */
  const animateDemoForm = (target: Record<string, string>) => {
    stopTypewriter();
    const TEXT_KEYS = new Set(["marque", "modele", "sn_num", "fabrication", "country", "city", "remarques"]);
    const order = [
      "marque", "modele", "type_piano", "sn_num", "fabrication", "measurement_date",
      "country", "city", "climate_zone", "entretien", "usage_level", "remarques",
    ];
    const keys = [...order.filter((k) => k in target), ...Object.keys(target).filter((k) => !order.includes(k))];
    const steps: Array<[string, string]> = [];
    for (const k of keys) {
      const v = target[k] ?? "";
      if (TEXT_KEYS.has(k) && v.length > 1) {
        for (let i = 1; i <= v.length; i++) steps.push([k, v.slice(0, i)]);
      } else {
        steps.push([k, v]);
      }
    }
    demoTargetRef.current = target;
    setDemoTyped(true);
    if (steps.length === 0 || !getPreferences().animations) {
      setInfo(target);
      return;
    }
    const interval = Math.max(1, DEMO_TYPE_DURATION_MS / steps.length);
    let i = 0;
    typewriterTimer.current = window.setInterval(() => {
      const step = steps[i++];
      if (!step) {
        stopTypewriter();
        setInfo(target);
        return;
      }
      const [k, v] = step;
      setInfo((p) => ({ ...p, [k]: v }));
    }, interval);
  };

  /** Formulaire vierge, puis écriture mauve. `blankPauseMs` neutralise la
   * pause à vide au premier chargement (sas de stabilisation déjà payé). */
  const runDemoSequence = (target: Record<string, string>, blankPauseMs: number = DEMO_BLANK_PAUSE_MS) => {
    stopTypewriter();
    setShowDemoAuto(false);
    demoAutoTarget.current = null;
    demoTargetRef.current = null;
    setDemoTyped(false);
    setDemoPersistedInk(false);
    setInfo({});
    typewriterDelayTimer.current = window.setTimeout(() => {
      typewriterDelayTimer.current = null;
      if (!isDemoActive() || weighingModeRef.current) return;
      animateDemoForm(target);
    }, blankPauseMs);
  };

  const TYPEWRITER_PENDING_KEY = "ptw_demo_typewriter_pending";
  const initialTypewriterStartedRef = useRef(false);
  const consumeTypewriter = (target: Record<string, string>): boolean => {
    if (initialTypewriterStartedRef.current) return false;
    try {
      if (window.sessionStorage.getItem(TYPEWRITER_PENDING_KEY) !== "1") return false;
      if (!isDemoActive() || weighingModeRef.current) return false;
    } catch {
      return false;
    }
    initialTypewriterStartedRef.current = true;
    if (typewriterDelayTimer.current !== null) window.clearTimeout(typewriterDelayTimer.current);
    // Sas de 800 ms ; le jeton n'est consommé qu'au démarrage réel de l'écriture.
    typewriterDelayTimer.current = window.setTimeout(() => {
      typewriterDelayTimer.current = null;
      try {
        window.sessionStorage.removeItem(TYPEWRITER_PENDING_KEY);
      } catch {
        /* stockage indisponible */
      }
      if (isDemoActive() && !weighingModeRef.current) runDemoSequence(target, 0);
    }, getPreferences().animations ? 800 : 0);
    return true;
  };

  // En Mode Démo, l'encre mauve est conservée y compris pour le texte saisi
  // ou modifié manuellement par l'utilisateur (aucune bascule en noir).

  // Retour sur la page (ex. clic logo KW) alors que le Mode Démo est resté ON :
  // le texte pré-rempli doit rester mauve foncé sans rejouer l'animation.
  const demoInkRestored = useRef(false);
  useEffect(() => {
    if (demoInkRestored.current || demoTyped) return;
    if (!isDemoActive()) return;
    if (typewriterTimer.current !== null || typewriterDelayTimer.current !== null) return;
    try {
      if (window.sessionStorage.getItem(TYPEWRITER_PENDING_KEY) === "1") return;
    } catch {
      /* stockage indisponible : on restaure quand même l'encre mauve. */
    }
    if (Object.keys(info).length === 0) return;
    demoInkRestored.current = true;
    setDemoInk(true);
    setDemoPersistedInk(true);
  }, [info, demoTyped]);

  // Passage au clavier : 1 seconde de clavier vierge, puis cascade des 88 touches.
  useEffect(() => {
    if (!weighingMode) return;
    if (!isDemoActive() || hasSeenDemoCascade() || cascadeStarted.current) return;
    const target = rowsRef.current.map((r) => ({ ...r }));
    if (target.length !== 88 || !target.some((r) => r.wd || r.wa)) return;
    weighingModeRef.current = true;
    setRows(EMPTY.map((r) => ({ ...r })));
    const t = window.setTimeout(() => {
      if (!maybeStartCascade(target)) setRows(target);
    }, 500);
    return () => {
      window.clearTimeout(t);
      if (!cascadeStarted.current) setRows(target);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weighingMode]);

  useEffect(() => {
    // Aucune purge automatique : le profil en cours persiste jusqu'au Reset explicite.
    try {
      window.sessionStorage.removeItem("ptw_demo_synced");
    } catch {
      /* stockage indisponible */
    }
    // Secours : relit la boîte noire si le brouillon principal manque.
    let backup: { info?: Record<string, string>; rows?: Row[] } | null = null;
    try {
      backup = JSON.parse(window.localStorage.getItem(SECURITY_BACKUP_KEY) ?? "null");
    } catch {
      backup = null;
    }
    // Hydratation au démarrage : le brouillon local prime, sinon current_piano.
    const saved = loadCurrentPiano();
    try {
      const raw = window.localStorage.getItem(DRAFT_ROWS_KEY);
      let parsed = raw ? (JSON.parse(raw) as Row[]) : null;
      if (!(Array.isArray(parsed) && parsed.length === 88) && Array.isArray(backup?.rows) && backup!.rows!.length === 88) {
        parsed = backup!.rows!;
      }
      if (Array.isArray(parsed) && parsed.length === 88 && parsed.some((r) => r.wd || r.wa)) {
        if (!maybeStartCascade(parsed)) setRows(parsed);
      } else if (saved && Array.isArray(saved.wa_values) && saved.wa_values.length === 88) {
        setRows(
          saved.wa_values.map((wd, i) => ({
            wd: Number.isFinite(wd) ? String(wd) : "",
            wa: Number.isFinite(saved.wd_values?.[i]) ? String(saved.wd_values[i]) : "",
          })),
        );
      }
    } catch {
      /* stockage indisponible */
    }
    try {
      const rawInfo = window.localStorage.getItem(DRAFT_INFO_KEY);
      const legacyInfo = rawInfo
        ? (JSON.parse(rawInfo) as Record<string, string>)
        : backup?.info && String(backup.info["marque"] ?? "").trim()
          ? backup.info
          : null;

      // Nettoyage rétrocompatible : anciens brouillons en ville/pays -> city/country.
      const draftInfo = legacyInfo
        ? (() : Record<string, string> => {
            const { ville, pays, profil_saisie, ...rest } = legacyInfo;
            return {
              ...rest,
              city: cleanStringOrNull(legacyInfo["city"] ?? ville) ?? "",
              country: cleanStringOrNull(legacyInfo["country"] ?? pays) ?? "",
            };
          })()
        : null;

      // Reconstruction des champs depuis la fiche canonique (CurrentPiano, clés anglaises).
      const savedInfo = saved
        ? {
            marque: saved.brand ?? "",
            modele: saved.model ?? "",
            type_piano: normalizeTypePiano(saved.type_piano),
            sn_num: saved.serial_number ?? "",
            fabrication: saved.manufacture_year ? String(saved.manufacture_year) : "",
            date_pesee: saved.measurement_date ?? "",
            country: saved.country ?? "",
            city: saved.city ?? "",
            climate_zone: saved.climate_zone ?? "",
            entretien: normalizeMaintenanceCode(saved.maintenance_type),
            usage_level: normalizeUsageCode(saved.usage_level),
            remarques: saved.remarks ?? "",
          }
        : null;

      // FUSION ÉTANCHE :
      // 1. Le brouillon artisan (draftInfo) garde la priorité sur les critères
      //    matériels (marque, modele, sn_num, type_piano, fabrication, entretien,
      //    usage_level).
      // 2. Un champ vide dans draftInfo est complété par savedInfo (repli).
      // 3. La géoloc scellée (city/country/climate_zone) et la date viennent de saved
      //    AVANT que identityLocked ne fige le formulaire.
      let mergedInfo: Record<string, string> | null = null;
      if (isDemoActive() && savedInfo) {
        mergedInfo = savedInfo;
      } else if (draftInfo && savedInfo) {
        mergedInfo = {
          ...savedInfo,
          ...draftInfo,
          city: draftInfo["city"]?.trim() ? draftInfo["city"] : (savedInfo.city ?? ""),
          country: draftInfo["country"]?.trim()
            ? draftInfo["country"]
            : (savedInfo.country ?? ""),
          climate_zone: draftInfo["climate_zone"]?.trim()
            ? draftInfo["climate_zone"]
            : (savedInfo.climate_zone ?? ""),
          fabrication: draftInfo["fabrication"]?.trim()
            ? draftInfo["fabrication"]
            : (savedInfo.fabrication ?? ""),
          date_pesee: savedInfo.date_pesee || draftInfo["date_pesee"] || "",
        };
      } else {
        mergedInfo = draftInfo ?? savedInfo;
      }

      // Date de mesure : le buffer global fait autorité, même si le brouillon
      // antérieur contient une date vide ou obsolète.
      if (mergedInfo) {
        delete mergedInfo["profil_saisie"];
        let bufferDate = "";
        try {
          const state = window.sessionStorage.getItem(CLOUD_SESSION_STATE_KEY);
          bufferDate = state ? (JSON.parse(state) as { date?: string }).date ?? "" : "";
        } catch { /* stockage indisponible */ }
        mergedInfo["date_pesee"] = saved?.measurement_date || bufferDate || mergedInfo["date_pesee"] || "";
      }
      if (mergedInfo?.["fabrication"]) fabricationTouched.current = true;

      const pendingTypewriter =
        mergedInfo && typeof mergedInfo === "object" && Object.keys(mergedInfo).length > 0
          ? consumeTypewriter(mergedInfo)
          : false;

      if (!pendingTypewriter && mergedInfo) {
        setInfo(mergedInfo);
        if (isDemoActive()) {
          demoTargetRef.current = { ...mergedInfo };
          demoInkRestored.current = true;
          setDemoInk(true);
          setDemoTyped(true);
          setDemoPersistedInk(true);
        }
      }
    } catch {
      /* stockage indisponible */
    }
    // Le consentement n'est jamais restauré. Seul l'état technique de l'envoi
    // du numéro courant est conservé pour appliquer le seuil lors d'un retour depuis Comparer.
    try {
      const rawCloudState = window.sessionStorage.getItem(CLOUD_SESSION_STATE_KEY);
      const cloudState = rawCloudState
        ? (JSON.parse(rawCloudState) as { id?: string; serial?: string; date?: string; rows?: Row[] })
        : null;
      if (cloudState?.id && cloudState.serial) {
        setCurrentDbId(cloudState.id);
        savedSerialRef.current = cloudState.serial;
        savedDateRef.current = cloudState.date ?? "";
        savedRowsRef.current = Array.isArray(cloudState.rows) ? cloudState.rows : [];
      }
    } catch {
      /* stockage indisponible */
    }
    try {
      const rowsRaw = window.localStorage.getItem(DRAFT_ROWS_KEY);
      const infoRaw = window.localStorage.getItem(DRAFT_INFO_KEY);
      const rowsP = rowsRaw ? (JSON.parse(rowsRaw) as Row[]) : null;
      const infoP = infoRaw ? (JSON.parse(infoRaw) as Record<string, string>) : null;
      const hasExistingPiano =
        (Array.isArray(rowsP) && rowsP.some((r) => r.wd || r.wa)) ||
        (!!infoP && Object.values(infoP).some((v) => typeof v === "string" && v.trim() !== "")) ||
        !!(saved && (saved.brand || saved.model || saved.serial_number || saved.wa_values?.some((v) => Number.isFinite(v))));
      const isExplicitDemoParam =
        demoParam === "true" || new URLSearchParams(window.location.search).get("demo") === "true";
      const alreadyResumed = window.sessionStorage.getItem("ptw_session_resumed") === "1";
      if (hasExistingPiano && !isExplicitDemoParam && !alreadyResumed) setShowResumeModal(true);
      else window.sessionStorage.setItem("ptw_session_resumed", "1");
    } catch {
      /* stockage indisponible */
    }
    draftLoaded.current = true;
  }, []);

  // Le Mode démo lit sa fiche en base : dès qu'elle arrive, l'écran se recale.
  useEffect(() => {
    const onDemoLoaded = () => {
      // Garde anti-cut : si le minuteur initial est déjà armé, on met
      // seulement à jour les cibles, sans stopper ni réécrire le formulaire.
      if (initialTypewriterStartedRef.current) {
        try {
          const raw = window.localStorage.getItem(DRAFT_INFO_KEY);
          const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : null;
          if (parsed && typeof parsed === "object" && Object.keys(parsed).length > 0) {
            demoAutoTarget.current = parsed;
            demoTargetRef.current = parsed;
          }
        } catch {
          /* stockage indisponible */
        }
        return;
      }
      try {
        const rawInfo = window.localStorage.getItem(DRAFT_INFO_KEY);
        const parsedInfo = rawInfo ? (JSON.parse(rawInfo) as Record<string, string>) : null;
        if (parsedInfo && typeof parsedInfo === "object" && Object.keys(parsedInfo).length > 0) {
          // Filet de sécurité : les libellés hérités de la base sont ramenés
          // aux codes anglais attendus par les listes déroulantes.
          const nextInfo = {
            ...parsedInfo,
            entretien: normalizeMaintenanceCode(parsedInfo["entretien"]),
            usage_level: normalizeUsageCode(parsedInfo["usage_level"]),
          };
          consumeTypewriter(nextInfo);
        }
        const rawRows = window.localStorage.getItem(DRAFT_ROWS_KEY);
        const parsedRows = rawRows ? (JSON.parse(rawRows) as Row[]) : null;
        if (Array.isArray(parsedRows) && parsedRows.length === 88) {
          // Si la cascade est déjà en cours, on ne l'écrase pas avec la fiche
          // arrivée du réseau : l'animation se termine avec ses propres données.
          if (cascadeTimer.current === null && !maybeStartCascade(parsedRows)) {
            setRows(parsedRows);
          }
        }
      } catch {
        /* stockage indisponible */
      }
    };
    window.addEventListener(DEMO_LOADED_EVENT, onDemoLoaded);
    return () => window.removeEventListener(DEMO_LOADED_EVENT, onDemoLoaded);
  }, []);

  // Maintien des miroirs réactifs (rows / mode pesée) pour les lectures différées.
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  useEffect(() => {
    weighingModeRef.current = weighingMode;
  }, [weighingMode]);

  // Garde anti-écrasement : jamais de brouillon vide par-dessus un brouillon valide.
  useEffect(() => {
    const reload = () => {
      // Vue Octave active : la page bureau dort ; resynchronisation unique au retour.
      if (octaveViewRef.current && weighingModeRef.current) return;
      try {
        const draft = JSON.parse(window.localStorage.getItem(DRAFT_ROWS_KEY) ?? "null") as Row[] | null;
        const identity = JSON.parse(window.localStorage.getItem(DRAFT_INFO_KEY) ?? "null") as Record<string, string> | null;
        // Basse priorité : la vue bureau se resynchronise sans bloquer la frappe en vue Octave.
        startTransition(() => {
          if (Array.isArray(draft) && draft.length === 88) { rowsRef.current = draft; setRows(draft); }
          if (identity) setInfo(identity);
          setRapidMode(window.localStorage.getItem("ptw_rapid_mode") === "1");
        });
      } catch { /* local storage unavailable */ }
    };
    reloadDraftRef.current = reload;
    window.addEventListener(DRAFT_EDITED_EVENT, reload);
    return () => window.removeEventListener(DRAFT_EDITED_EVENT, reload);
  }, []);
  useEffect(() => {
    octaveViewRef.current = octaveView;
    if (!octaveView) reloadDraftRef.current?.();
  }, [octaveView]);
  useEffect(() => {
    if (!draftLoaded.current) return;
    try {
      if (!rows.some((r) => r.wd || r.wa)) {
        const prev = JSON.parse(window.localStorage.getItem(DRAFT_ROWS_KEY) ?? "null") as Row[] | null;
        if (Array.isArray(prev) && prev.some((r) => r?.wd || r?.wa)) return;
      }
      window.localStorage.setItem(DRAFT_ROWS_KEY, JSON.stringify(rows));
    } catch {
      /* stockage indisponible */
    }
  }, [rows]);

  // Miroir continu des métadonnées : chaque frappe est persistée immédiatement.
  useEffect(() => {
    if (!draftLoaded.current) return;
    try {
      if (!Object.values(info).some((v) => String(v ?? "").trim())) {
        const prev = JSON.parse(window.localStorage.getItem(DRAFT_INFO_KEY) ?? "null") as Record<string, string> | null;
        if (prev && Object.values(prev).some((v) => String(v ?? "").trim())) return;
      }
      window.localStorage.setItem(DRAFT_INFO_KEY, JSON.stringify(info));
    } catch {
      /* stockage indisponible */
    }
  }, [info]);

  // Boîte noire : état complet persisté à chaque frappe, marqué « non enregistré dans un fichier ».
  useEffect(() => {
    if (!draftLoaded.current) return;
    if (!rows.some((r) => r.wd || r.wa) && !Object.values(info).some((v) => String(v ?? "").trim())) return;
    // Écriture en tâche de fond : hors du fil synchrone de la frappe.
    window.setTimeout(() => {
    try {
      const prev = JSON.parse(window.localStorage.getItem(SECURITY_BACKUP_KEY) ?? "null") as
        | { info: Record<string, string>; rows: Row[]; savedToFile?: boolean }
        | null;
      const same = prev && JSON.stringify(prev.rows) === JSON.stringify(rows) && JSON.stringify(prev.info) === JSON.stringify(info);
      window.localStorage.setItem(
        SECURITY_BACKUP_KEY,
        JSON.stringify({ info, rows, savedToFile: same ? !!prev?.savedToFile : false, at: Date.now() }),
      );
    } catch {
      /* stockage indisponible */
    }
    }, 0);
  }, [rows, info]);

  // --- États dérivés ---------------------------------------------------------

  const rule = BRAND_RULES[(info["marque"] ?? "").trim().toUpperCase()] ?? DEFAULT_RULE;

  const canEnterWeights = useMemo(
    () =>
      Boolean(
        info["marque"]?.trim() &&
          info["modele"]?.trim() &&
          info["sn_num"]?.trim() &&
          info["type_piano"] &&
          info["fabrication"]?.trim() &&
          info["usage_level"]
      ),
    [info],
  );

  const requiredSheetFieldsComplete = useMemo(
    () =>
      Boolean(
        info["marque"]?.trim() &&
          info["modele"]?.trim() &&
          info["sn_num"]?.trim() &&
          info["type_piano"] &&
          info["fabrication"]?.trim() &&
          info["usage_level"]
      ),
    [info],
  );

  /** Liste dynamique des champs obligatoires encore vides de la fiche piano. */
  const missingSheetFields = useMemo(() => {
    const checks: Array<[string, string]> = [
      ["marque", en ? "Brand" : "Marque"],
      ["modele", en ? "Model" : "Modèle"],
      ["sn_num", en ? "Serial number" : "N° de série"],
      ["type_piano", en ? "Type" : "Type"],
      ["fabrication", en ? "Manufacturing date" : "Date fabrication"],
      ["usage_level", en ? "Usage intensity" : "Intensité d'usage"],
    ];
    return checks.filter(([key]) => !String(info[key] ?? "").trim()).map(([, label]) => label);
  }, [info, en]);


  const exportReady = useMemo(
    () => Boolean(info["marque"]?.trim() && info["sn_num"]?.trim() && requiredSheetFieldsComplete),
    [info, requiredSheetFieldsComplete],
  );


  const serialFormatValid = useMemo(
    () =>
      isSerialFormatValid(
        info["marque"] ?? "",
        info["sn_prefix"] ?? "",
        info["sn_num"] ?? "",
        info["sn_suffix"] ?? "",
      ),
    [info],
  );

  const profile = useMemo(
    () =>
      factoryProfile(
        info["marque"] ?? "",
        info["sn_prefix"] ?? "",
        climateZone,
        info["type_piano"],
        info["sn_num"] ?? "",
      ),
    [info, climateZone],
  );

  const octaveGaps = useMemo(() => OCTAVE_RANGES.filter(([start, end]) =>
    rows.slice(start - 1, end).filter((row) => row.wd.trim() !== "" && row.wa.trim() !== "").length < 2,
  ), [rows]);

  /** Touches "orphelines" : Wd rempli sans Wa, ou l'inverse. */
  const orphanKeys = useMemo(
    () =>
      rows
        .map((r, i) => ({ r, i }))
        .filter(({ r }) => (r.wd.trim() !== "") !== (r.wa.trim() !== ""))
        .map(({ i }) => i),
    [rows],
  );
  orphanRef.current = orphanKeys;

  /** Une touche est en anomalie : erreur mécanique, hors fourchette ou binôme
   *  déclaré incomplet À LA SORTIE de la touche (jamais pendant la frappe). */
  const pairHasMechanicalError = (index: number) => {
    // Les champs affichés sont prioritaires : leur commit React peut être différé.
    const row = rowsRef.current[index];
    const wd = parseWeight(inputs.current[`${index}-wd`]?.value ?? row?.wd ?? "");
    const wa = parseWeight(inputs.current[`${index}-wa`]?.value ?? row?.wa ?? "");
    return wd !== null && wa !== null && wa >= wd;
  };
  const pairHasError = (index: number) =>
    pairHasMechanicalError(index) ||
    !!errorsRef.current[`${index}-wd`] ||
    !!errorsRef.current[`${index}-wa`] ||
    incompleteRef.current.includes(index);

  /** Case fautive du binôme sur laquelle le curseur doit rester capturé. */
  const pairErrorField = (index: number): "wd" | "wa" => {
    if (pairHasMechanicalError(index)) return "wa";
    if (errorsRef.current[`${index}-wd`]) return "wd";
    if (errorsRef.current[`${index}-wa`]) return "wa";
    const row = rowsRef.current?.[index];
    if (row && row.wd.trim() === "") return "wd";
    return "wa";
  };




  const readiness = useMemo(() => weighingReadiness(rows, rapidMode), [rows, rapidMode]);
  const keyboardValid = readiness.ready;

  /** Les réglages personnalisés et les modifications importantes exigent des remarques. */
  const antecedentItems = useInterventions();
  // Témoin passif dans l'onglet : seulement en arrière-plan et s'il reste des mesures non enregistrées.
  const baseTitleRef = useRef("");
  useEffect(() => {
    const base = "KeyWeight";
    const apply = () => {
      const away = document.hidden || !document.hasFocus();
      if (away && isDirty) document.title = en ? `${base} (unsaved measurements)` : `${base} (mesures non sauvées)`;
      else if (document.title.startsWith(`${base} (`)) document.title = baseTitleRef.current || base;
    };
    if (!document.title.startsWith(`${base} (`)) baseTitleRef.current = document.title;
    document.addEventListener("visibilitychange", apply);
    window.addEventListener("blur", apply);
    window.addEventListener("focus", apply);
    return () => {
      document.removeEventListener("visibilitychange", apply);
      window.removeEventListener("blur", apply);
      window.removeEventListener("focus", apply);
    };
  }, [isDirty, en]);
  const antecedentIds = parseAntecedents(info[ANTECEDENTS_KEY]).filter((id) => id !== "initial");
  /** Au moins une étiquette d'usine ou une ligne libre renseignée. */
  const hasAntecedents = antecedentIds.length > 0 || parseCustomEntries(info[ANTECEDENTS_CUSTOM_KEY]) > 0;
  /** Invitation déjà vue (modale ouverte ou message affiché) : ne plus la répéter. */
  const antecedentsInvitedRef = useRef(false);
  const [antecedentsOpen, setAntecedentsOpen] = useState(false);
  // Remarques désormais libres : les antécédents détaillés sont portés par les étiquettes.
  const remarquesRequired = false;
  const remarquesInvalid = false;
  /** Année de fabrication : borne haute issue de l'horloge locale, sans réseau. */
  const [yearError, setYearError] = useState(false);
  const validateYear = (raw: string) => {
    const n = Number(String(raw).trim());
    const ok = /^\d{4}$/.test(String(raw).trim()) && n >= 1700 && n <= new Date().getFullYear();
    setYearError(!ok);
    return ok;
  };
  const resultsReady = keyboardValid && requiredSheetFieldsComplete && !remarquesInvalid;

  /** Diagnostic de blocage du Bilan, par priorité : paire incomplète, erreur mécanique,
   *  valeur hors plage, remarques requises, puis seuil minimal de pesée. */
  const lockReason = (): string => {
    if (!requiredSheetFieldsComplete) return en ? "Complete the piano information first." : "Complétez d’abord les informations du piano.";
    return weighingLockMessage(readiness.issue, rapidMode, en);
  };

  /**
   * Téléporte le curseur dans la première case PD accessible (La0 ou Do1).
   * SÉCURITÉ ABSOLUE : la lecture se fait sur rowsRef (données réellement
   * chargées) et le focus est INTERDIT si la moindre touche est déjà saisie —
   * le curseur ne se place que sur un piano intégralement vierge.
   */
  const focusFirstWeight = useCallback(() => {
    setTimeout(() => {
      const current = rowsRef.current;
      if (selectionCleared.current || (octaveView && weighingModeRef.current) || hasWeighingHandoff()) return;
      if (hasAnyMeasurement(current)) return; // profil chargé ou en cours : on ne touche à rien
       const first = rapidMode ? RAPID_INDEXES[0] : 0;
       if ((current[first]?.wd ?? "").trim() !== "") return;
       inputs.current[`${first}-wd`]?.focus({ preventScroll: true });
       inputs.current[`${first}-wd`]?.select();
    }, 100);
    // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [rapidMode, octaveView]);

  /**
   * Au chargement de la page en mode pesée, le curseur se place sur le PD du La 0,
   * uniquement après la fin de l'hydratation (setTimeout 150 ms) et uniquement
   * si le piano chargé est intégralement vierge.
   */
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!draftLoaded.current) return; // hydratation non terminée : interdit
      if (!weighingModeRef.current) return;
      focusFirstWeight();
    }, 150);
    try {
      if (window.sessionStorage.getItem(PEDAL_HIDE_KEY) === "1") setHidePedalAlert(true);
    } catch {
      /* stockage indisponible */
    }
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Message « Complétez : ... » affiché uniquement au clic sur le bouton. */
  const [missingFlash, setMissingFlash] = useState(false);
  const missingFlashTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);



  /** Validation consciente de la fiche : alerte si incomplète, sinon mode pesée. */
  const onValidateWeighing = useCallback(() => {
    if (!requiredSheetFieldsComplete) {
      setMissingFlash(true);
      if (missingFlashTimeout.current) clearTimeout(missingFlashTimeout.current);
      missingFlashTimeout.current = setTimeout(() => {
        setMissingFlash(false);
        missingFlashTimeout.current = null;
      }, 5000);
      return;

    }
    if (remarquesInvalid) {
      if (blockAnchorTimeout.current) clearTimeout(blockAnchorTimeout.current);
      const r = weighingBtnRef.current?.getBoundingClientRect();
      setBlockAnchor(
        r ? { x: Math.max(8, r.left - 340), y: Math.max(8, r.top - 12), text: "⚠️ Veuillez préciser la nature des modifications importantes dans le champ Remarques avant de valider." } : { x: window.innerWidth / 2 - 144, y: 120, text: "⚠️ Veuillez préciser la nature des modifications importantes dans le champ Remarques avant de valider." },
      );
      blockAnchorTimeout.current = setTimeout(() => {
        setBlockAnchor(null);
        blockAnchorTimeout.current = null;
      }, 5000);
      return;
    }
    setWeighingMode(true);
    focusFirstWeight();
  }, [requiredSheetFieldsComplete, remarquesInvalid, focusFirstWeight, hasAntecedents, en]);

  /** Confirmation de réinitialisation en cartouche jaune ("rows" = mesures, "info" = fiche). */
  const [confirmReset, setConfirmReset] = useState<null | "rows" | "info">(null);

  // --- Fichier physique .kw : handle conservé, document chargé, dialogue de point d'historique ---
  const kwHandleRef = useRef<Awaited<ReturnType<typeof writeKwFile>> | null>(null);
  const kwDocRef = useRef<KwDocument | null>(null);
  const [importedProfile, setImportedProfile] = useState(false);
  const [kwActive, setKwActive] = useState(false);
  /** Pesées telles qu'importées : affichées en gris tant qu'elles ne sont pas retouchées. */
  const [importBaseline, setImportBaseline] = useState<{ wd: string; wa: string }[] | null>(null);
  const [activePointName, setActivePointName] = useState("");
  useEffect(() => {
    kwDocRef.current = readSessionKwDocument();
    setKwActive(Boolean(kwDocRef.current));
    setActivePointName(activePoint(kwDocRef.current)?.name ?? "");
  }, []);
  const [kwPointAsk, setKwPointAsk] = useState<null | "first" | "propose" | "name">(null);
  /** Navigation à reprendre après le dialogue de point d'historique. */
  const kwNavAfterRef = useRef<"/resultats" | "/comparer" | null>(null);
  const kwNavOnCancelRef = useRef(false);
  const finishKwAsk = (go: boolean) => {
    const to = kwNavAfterRef.current;
    kwNavAfterRef.current = null;
    setKwPointAsk(null);
    if (go && to) void navigate({ to });
  };

  const performKwSave = async (newPointName: string | null) => {
    const doc = buildKwDocument(info, rows, kwDocRef.current, newPointName);
    const prevHandle = kwHandleRef.current === "cancelled" ? null : kwHandleRef.current;
    const res = await writeKwFile(doc, prevHandle);
    if (res === "cancelled") return;
    kwHandleRef.current = res;
    kwDocRef.current = doc;
    setKwActive(Boolean(kwDocRef.current));
    rememberKwDocument(doc);
    setActivePointName(activePoint(doc)?.name ?? "");
    try {
      window.localStorage.setItem(SECURITY_BACKUP_KEY, JSON.stringify({ info, rows, savedToFile: true, at: Date.now() }));
    } catch {
      /* stockage indisponible */
    }
  };

  /** Vrai si des pesées existent sans avoir été enregistrées dans un fichier .kw. */
  const kwUnsaved = () => {
    const hasData = rows.some((r) => (r.wd ?? "") !== "" || (r.wa ?? "") !== "");
    if (!hasData) return false;
    const doc = kwDocRef.current;
    return !doc || countChangedKeys(doc.rows, rows) > 0;
  };
  const kwUnsavedWarning = (en: boolean) => kwUnsaved() ? (
    <span className="font-bold !text-red-700">{en ? "Measurements not saved to a .kw file. " : "Mesures non enregistrées dans un fichier .kw. "}</span>
  ) : null;

  const onSaveKw = () => {
    const doc = kwDocRef.current;
    if (!doc) {
      setKwPointAsk("first");
      return;
    }
    if (shouldProposeHistoryPoint(doc, rows)) {
      setKwPointAsk("propose");
      return;
    }
    void performKwSave(null);
  };

  /** Réinitialise uniquement la fiche d'informations (les pesées restent intactes). */
  const resetInfo = () => {
    kwDocRef.current = null;
    setKwActive(Boolean(kwDocRef.current));
    kwHandleRef.current = null;
    rememberKwDocument(null);
    setActivePointName("");
    try {
      window.localStorage.removeItem(DRAFT_INFO_KEY);
      window.localStorage.removeItem(CURRENT_PIANO_KEY);
      setCloudProfileSaved(false);
      window.sessionStorage.setItem("ptw_weighing_mode", "0");
    } catch {
      /* stockage indisponible */
    }
    setInfo({});
    setClimateZone(null);
    setCurrentDbId(null);
    setErrors({});
    fabricationTouched.current = false;
    // Verrou de sécurité : le bouton « Mesures clavier » redevient neutre et inactif.
    setWeighingMode(false);
    setGateReady(false);
    setTopbarState({ measuresReady: false, exportReady: false });
    // Reset complet : l'accord cloud repart à « non accepté » pour le prochain piano.
    resetConsent();
    markCsvOrigin(false);
    markDirty();
  };

  /** RESET TOTAL — règle absolue : désactivation du Mode Démo, purge complète
      des stockages et des états, retour immédiat sur la fiche Info piano,
      entièrement vierge et en noir standard. */
  const handleClearAllData = () => {
    setDemoOff(true);
    disableDemoMode();
    handleFullReset();
    setShowResumeModal(false);
  };
  const handleResumeProject = () => {
    try {
      window.sessionStorage.setItem("ptw_session_resumed", "1");
    } catch {
      /* stockage indisponible */
    }
    setShowResumeModal(false);
  };

  /** En démo, Reset Info vide la fiche sans toucher à l'interrupteur ni aux pesées. */
  const handleUserReset = (section: "info" | "rows") => {
    if (section === "rows") {
      stopCascadeTimer();
      cascadeTarget.current = null;
      cascadeStarted.current = true;
      markDemoCascadeSeen();
      const previousRows = rowsRef.current.map((row) => ({ ...row }));
      const blank = EMPTY.map((row) => ({ ...row }));
      rowsRef.current = blank;
      setRows(blank);
      setUndoStack([]);
      setRedoStack([]);
      setCoherenceIndex(null);
      setCoherenceAnchor(null);
      setRangeAnchor(null);
      setPedalAlert(false);
      setIncompletePairs([]);
      lockedPairRef.current = null;
      rangeDismissed.current.clear();
      coherenceDismissed.current.clear();
      try {
        window.localStorage.setItem(DRAFT_ROWS_KEY, JSON.stringify(blank));
        window.localStorage.setItem(SECURITY_BACKUP_KEY, JSON.stringify({ info, rows: blank, savedToFile: false, at: Date.now() }));
        window.localStorage.removeItem(CURRENT_PIANO_KEY);
      } catch { /* stockage indisponible */ }
      setGateReady(false);
      setResultsVisited(false);
      setCompareUnlocked(false);
      setTopbarState({ measuresReady: false, exportReady: false });
      setConfirmReset(null);
      markDirty();
      focusFirstWeight();
      if (previousRows.some((r) => r.wd || r.wa)) {
        toast(en ? "Weighings erased." : "Pesées effacées.", {
          duration: 8000,
          action: {
            label: en ? "Undo" : "Annuler",
            onClick: () => {
              rowsRef.current = previousRows;
              setRows(previousRows);
              try {
                window.localStorage.setItem(DRAFT_ROWS_KEY, JSON.stringify(previousRows));
                window.localStorage.setItem(SECURITY_BACKUP_KEY, JSON.stringify({ info, rows: previousRows, savedToFile: false, at: Date.now() }));
              } catch { /* stockage indisponible */ }
              markDirty();
            },
          },
        });
      }
      return;
    }
    if (section === "info" && isDemoActive()) {
      resetTypewriterSecurity();
      try {
        window.sessionStorage.removeItem("ptw_demo_typewriter_pending");
      } catch {
        /* stockage indisponible */
      }
      stopTypewriter();
      try {
        const raw = window.localStorage.getItem(DRAFT_INFO_KEY);
        demoAutoTarget.current = demoTargetRef.current ?? (raw ? (JSON.parse(raw) as Record<string, string>) : null);
      } catch {
        demoAutoTarget.current = demoTargetRef.current;
      }
      if (!demoAutoTarget.current || Object.keys(demoAutoTarget.current).length === 0) {
        demoAutoTarget.current = null;
      }
      demoTargetRef.current = null;
      setDemoTyped(false);
      setDemoPersistedInk(false);
      resetInfo();
      setConfirmReset(null);
      setShowDemoAuto(true);
      return;
    }
    resetInfo();
    setConfirmReset(null);
  };

  const handleFullReset = () => {
    kwDocRef.current = null;
    setKwActive(Boolean(kwDocRef.current));
    setImportBaseline(null);
    kwHandleRef.current = null;
    rememberKwDocument(null);
    setShowDemoAuto(false);
    demoAutoTarget.current = null;
    // 1. Mode Démo impérativement OFF.
    stopTypewriter();
    demoTargetRef.current = null;
    setDemoTyped(false);
    setDemoPersistedInk(false);
    setDemoInk(false);
    cascadeStarted.current = false;
    resetDemoCascadeSeen();
    if (isDemoActive()) disableDemoMode();
    // 2. Purge des stockages.
    try {
      window.localStorage.removeItem(DRAFT_INFO_KEY);
      setCloudProfileSaved(false);
      window.localStorage.removeItem(DRAFT_ROWS_KEY);
      window.localStorage.removeItem(CURRENT_PIANO_KEY);
      window.localStorage.removeItem(SECURITY_BACKUP_KEY);
      window.sessionStorage.setItem("ptw_weighing_mode", "0");
      window.sessionStorage.removeItem("ptw_demo_typewriter_pending");
      window.sessionStorage.removeItem("ptw_demo_synced");
    } catch {
      /* stockage indisponible */
    }
    // 3. Formulaire et pesées strictement vierges.
    setInfo({});
    setRows(EMPTY);
    rowsRef.current = EMPTY;
    setClimateZone(null);
    setCurrentDbId(null);
    setErrors({});
    fabricationTouched.current = false;
    setUndoStack([]);
    setRedoStack([]);
    setCoherenceIndex(null);
    setCoherenceAnchor(null);
    setPedalAlert(false);
    setRangeAnchor(null);
    setBlockAnchor(null);
    rangeDismissed.current.clear();
    coherenceDismissed.current.clear();
    setIncompletePairs([]);
    lockedPairRef.current = null;
    setRapidMode(false);
    setViewFilter("all");
    setWeightFilter("all");
    setConfirmReset(null);
    // 4. Retour sur la fiche Info piano et verrous de parcours réarmés.
    setWeighingMode(false);
    setGateReady(false);
    setResultsVisited(false);
    setCompareUnlocked(false);
    setTopbarState({ measuresReady: false, exportReady: false });
    resetConsent();
    markCsvOrigin(false);
    markDirty();
    // 5. Synchronisation du bouton mauve de la barre de navigation.
    try {
      window.dispatchEvent(new CustomEvent("ptw-demo-off"));
    } catch {
      /* environnement sans fenêtre */
    }
  };




  // --- Messages temporaires ---------------------------------------------------

  useEffect(() => {
    if (canEnterWeights) {
      if (blockTimeout.current) clearTimeout(blockTimeout.current);
      blockTimeout.current = null;
      setBlockMessage(null);
      setBlockAnchor(null);
    }
  }, [canEnterWeights]);

  useEffect(
    () => () => {
      if (blockTimeout.current) clearTimeout(blockTimeout.current);
    },
    [],
  );

  const showMessage = (text: string) => {
    if (blockTimeout.current) clearTimeout(blockTimeout.current);
    setBlockMessage(text);
    blockTimeout.current = setTimeout(() => {
      setBlockMessage(null);
      blockTimeout.current = null;
    }, 5000);
  };

  const showCoherencePopover = (index: number) => {
    // Aucune réapparition automatique : une alerte déjà consommée reste fermée
    // tant que l'artisan n'a pas retapé un chiffre sur cette touche.
    if (coherenceDismissed.current.has(index)) return;
    if (coherenceTimeout.current) clearTimeout(coherenceTimeout.current);
    setPedalAlert(false);
    pedalOrigin.current = null;
    if (rangeTimeout.current) clearTimeout(rangeTimeout.current);
    setRangeAnchor(null);
    setBlockAnchor(null);
    const el = inputs.current[`${index}-wa`];
    if (el) {
      const r = el.getBoundingClientRect();
      // Toujours collée à la case PR : à droite, ou à gauche au bord de l'écran.
      const w = 42 * 6.4 + 20;
      const x = r.right + 8 + w > window.innerWidth - 8 ? r.left - 8 - w : r.right + 8;
      setCoherenceAnchor({ x, y: r.top });
    }
    setCoherenceIndex(index);
    coherenceTimeout.current = setTimeout(() => {
      coherenceDismissed.current.add(index);
      setCoherenceIndex(null);
      setCoherenceAnchor(null);
      coherenceTimeout.current = null;
    }, 5000);
  };

  /** Refuse la sortie avant le focus natif, sans timer ni remappage par filtre. */
  const blockPairExit = (index: number, rejectedInput?: HTMLInputElement): boolean => {
    const locked = lockedPairRef.current;
    if (locked === null || locked === index || !pairHasError(locked)) return false;
    const mechanical = pairHasMechanicalError(locked);
    const field = mechanical ? "wa" : pairErrorField(locked);
    if (rejectedInput) {
      // Ce champ n'a pas été édité : son blur de rejet ne doit pas le valider.
      skipBlurCommit.current = `${index}-${rejectedInput === inputs.current[`${index}-wd`] ? "wd" : "wa"}`;
      rejectedInput.blur();
    }
    const input = inputs.current[`${locked}-${field}`];
    input?.focus();
    input?.select();
    if (mechanical) {
      coherenceDismissed.current.delete(locked);
      showCoherencePopover(locked);
    }
    return true;
  };

  // Tablette : un choix dans une liste referme aussitôt le clavier virtuel.
  useEffect(() => {
    if (!window.matchMedia?.("(pointer: coarse)").matches) return;
    const onPick = (e: Event) => {
      const t = e.target;
      if (t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && t.type !== "text" && t.type !== "number" && t.inputMode !== "numeric")) t.blur();
    };
    document.addEventListener("change", onPick, true);
    return () => document.removeEventListener("change", onPick, true);
  }, []);

  useEffect(() => {
    const dismissCoherencePopover = (e: PointerEvent) => {
      if (e.defaultPrevented) return;
      setCoherenceIndex((prev) => {
        if (prev !== null) coherenceDismissed.current.add(prev);
        return null;
      });
      setCoherenceAnchor(null);
    };
    document.addEventListener("pointerdown", dismissCoherencePopover);
    return () => {
      document.removeEventListener("pointerdown", dismissCoherencePopover);
      if (coherenceTimeout.current) clearTimeout(coherenceTimeout.current);
    };
  }, []);


  /** Alerte ancrée sur la touche orpheline (Wd sans Wa ou inversement). */
  const showOrphanPopover = (index: number) => {
    if (blockAnchorTimeout.current) clearTimeout(blockAnchorTimeout.current);
    const el = inputs.current[`${index}-wd`] ?? inputs.current[`${index}-wa`];
    const r = el?.getBoundingClientRect();
    setBlockAnchor({
      x: r ? r.right + 8 : window.innerWidth / 2 - 144,
      y: r ? r.top : 120,
      text: ORPHAN_MESSAGE,
    });
    blockAnchorTimeout.current = setTimeout(() => {
      setBlockAnchor(null);
      blockAnchorTimeout.current = null;
    }, 5000);
  };

  /** Alerte ancrée sur la touche cliquée, près du curseur, quand la fiche est incomplète. */
  const showBlockMessage = (index: number, field: "wd" | "wa") => {
    if (blockAnchorTimeout.current) clearTimeout(blockAnchorTimeout.current);
    const el = inputs.current[`${index}-${field}`];
    const r = el?.getBoundingClientRect();
    setBlockAnchor(r ? { x: r.right + 8, y: r.top } : { x: window.innerWidth / 2 - 144, y: 120 });
    blockAnchorTimeout.current = setTimeout(() => {
      setBlockAnchor(null);
      blockAnchorTimeout.current = null;
    }, 5000);
  };

  /** Message FF de fourchette : ancré juste en dessous de la case fautive,
   *  effacé automatiquement après 5 secondes maximum. Une fois estompé ou
   *  fermé, il ne peut PLUS réapparaître tant que l'artisan n'a pas tapé une
   *  nouvelle valeur dans la case (aucune réapparition cyclique). */
  const showRangeMessage = (index: number, field: "wd" | "wa") => {
    const key = `${index}-${field}`;
    if (rangeDismissed.current.has(key)) return;
    if (rangeTimeout.current) clearTimeout(rangeTimeout.current);
    // Exclusivité : le message hors fenêtre est prioritaire sur tous les autres.
    setPedalAlert(false);
    pedalOrigin.current = null;
    setCoherenceIndex(null);
    setCoherenceAnchor(null);
    setBlockAnchor(null);
    rangeKeyRef.current = key;
    const el = inputs.current[key];
    const r = el?.getBoundingClientRect();
    if (r) {
      setRangeAnchor({ x: Math.min(r.left, window.innerWidth - 290), y: r.bottom + 6, field });
    } else {
      setRangeAnchor({ x: window.innerWidth / 2 - 200, y: 160, field });
    }
    // Sélection automatique des 2 chiffres : l'artisan retape directement.
    setTimeout(() => {
      const input = inputs.current[key];
      if (input && document.activeElement === input) input.select();
    }, 0);
    rangeTimeout.current = setTimeout(() => {
      if (rangeKeyRef.current) rangeDismissed.current.add(rangeKeyRef.current);
      setRangeAnchor(null);
      rangeTimeout.current = null;
    }, 5000);
  };

  /** Efface instantanément le message FF de fourchette (clic, correction…). */
  const hideRangeMessage = (permanent = false) => {
    if (rangeTimeout.current) {
      clearTimeout(rangeTimeout.current);
      rangeTimeout.current = null;
    }
    if (permanent && rangeKeyRef.current) rangeDismissed.current.add(rangeKeyRef.current);
    setRangeAnchor(null);
  };

  // Un clic n'importe où sur la page efface définitivement le message de fourchette.
  useEffect(() => {
    const dismiss = () => hideRangeMessage(true);
    document.addEventListener("pointerdown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      if (rangeTimeout.current) clearTimeout(rangeTimeout.current);
    };
  }, []);

  // Clic en dehors des zones de saisie du clavier alors qu'un binôme reste en
  // anomalie (hors fourchette ou incohérence mécanique) : le message FF est
  // effacé, le blocage levé, les DEUX cases du binôme sont vidées et le focus
  // revient automatiquement sur le Poids Descendant du binôme nettoyé.
  useEffect(() => {
    const onOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest(".weight-input")) return;
      const locked = lockedPairRef.current;
      if (locked === null) return;
      const hasCellError =
        !!errorsRef.current[`${locked}-wd`] || !!errorsRef.current[`${locked}-wa`];
      if (!hasCellError) return;
      // Erreur mécanique (PR >= PD) : on ferme seulement le message FF et on
      // pré-sélectionne les 2 chiffres du Poids Remontant (case du bas) pour
      // une re-saisie directe. Les valeurs ne sont JAMAIS effacées.
      const mechanical = errorsRef.current[`${locked}-wa`] === COHERENCE_MESSAGE;
      if (mechanical) {
        e.preventDefault();
        setCoherenceIndex(null);
        setCoherenceAnchor(null);
        hideRangeMessage(true);
        setTimeout(() => {
          const input = inputs.current[`${locked}-wa`];
          if (!input) return;
          input.focus();
          input.select();
        }, 0);
        return;
      }
      lockedPairRef.current = null;
      hideRangeMessage(true);
      setCoherenceIndex(null);
      setCoherenceAnchor(null);
      setErrors((prev) => {
        const next = { ...prev };
        delete next[`${locked}-wd`];
        delete next[`${locked}-wa`];
        return next;
      });
      setRows((prev) => prev.map((r, i) => (i === locked ? { wd: "", wa: "" } : r)));
      setTimeout(() => focusCell(locked, "wd"), 0);
    };
    document.addEventListener("pointerdown", onOutsidePointerDown);
    return () => document.removeEventListener("pointerdown", onOutsidePointerDown);
  }, []);


  // --- Saisie des informations générales ---------------------------------------

  // Une seule mise à jour au premier changement : la frappe suivante ne re-rend plus toute la page.
  const markDirty = () => {
    if (isDirtyRef.current) return;
    isDirtyRef.current = true;
    setIsDirty(true);
    setSavedAt(new Date().toISOString());
  };

  const updateInfo = (key: string, value: string) => {
    setInfo((p) => ({ ...p, [key]: value }));
    // Toute saisie manuelle repasse la fiche en encre noire.
    setDemoPersistedInk(false);
    markDirty();
  };


  // Pré-remplissage de la date de fabrication (reste modifiable manuellement).
  const [yearAuto, setYearAuto] = useState(false);
  const fabricationRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (fabricationTouched.current) return;
    const year = datePiano(info["marque"] ?? "", info["sn_prefix"] ?? "", info["sn_num"] ?? "");
    const value = year === null ? "" : String(year);
    setYearAuto(value !== "");
    setInfo((p) => (p["fabrication"] === value ? p : { ...p, fabrication: value }));
  }, [info["marque"], info["sn_prefix"], info["sn_num"]]);

  /** Champ unique : texte libre en cours de frappe, découpé au onBlur. */
  const [snDraft, setSnDraft] = useState<string | null>(null);
  // Version en cours de frappe (brouillon) : l'alerte suit la saisie sans attendre la sortie du champ.
  const liveSerialValid = useMemo(() => {
    if (snDraft === null) return serialFormatValid;
    const { prefix, num, suffix } = parseSerialNumber(snDraft);
    return isSerialFormatValid(info["marque"] ?? "", prefix, num, suffix);
  }, [snDraft, serialFormatValid, info]);
  const [yearListOpen, setYearListOpen] = useState(false);
  const [yearReadOnly, setYearReadOnly] = useState(false);
  useEffect(() => { setYearReadOnly(!!window.matchMedia?.("(pointer: coarse)").matches); }, []);
  const yearListRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!yearListOpen) return;
    const list = yearListRef.current;
    const cur = list?.querySelector<HTMLElement>("[data-year-current]") ?? list?.querySelector<HTMLElement>('[data-year="1980"]');
    if (list && cur) list.scrollTop = cur.offsetTop - list.clientHeight / 2;
  }, [yearListOpen]);

  const commitSerial = (raw: string) => {
    const { prefix, num, suffix } = parseSerialNumber(raw);
    setSnDraft(null);
    // Toute édition du champ SN (brouillon ouvert) relance le calcul, même si l'année a été retouchée à la main.
    const serialChanged =
      snDraft !== null || (info["sn_prefix"] ?? "") !== prefix || (info["sn_num"] ?? "") !== num;
    if (serialChanged) {
      // Nouveau N° de série : la date manuelle antérieure n'est plus fiable, on recalcule.
      fabricationTouched.current = false;
      setYearError(false);
    }
    const year = serialChanged ? datePiano(info["marque"] ?? "", prefix, num) : null;
    if (serialChanged) setYearAuto(year !== null);
    setInfo((p) => {
      if (!serialChanged && p["sn_prefix"] === prefix && p["sn_num"] === num && p["sn_suffix"] === suffix) return p;
      const next: Record<string, string> = { ...p, sn_prefix: prefix, sn_num: num, sn_suffix: suffix };
      if (serialChanged) next["fabrication"] = year === null ? "" : String(year);
      return next;
    });
    setDemoPersistedInk(false);
    markDirty();
  };

  // --- Saisie des poids ---------------------------------------------------------

  /** Conserve les dixièmes présents dans les CSV et dans la saisie clavier. */
  // CONDITION 5 : bridage strict à 2 chiffres, aucune décimale acceptée.
  const cleanWeight = cleanWeightEntry;

  const parseWeight = (value: string): number | null => {
    const cleaned = cleanWeight(value);
    if (cleaned === "" || cleaned === ".") return null;
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num < 0 || num > 99) return null;
    return num;
  };

  const sectionAverages = useMemo(() => {
    const calc = (slice: Row[]) => {
      const valid = slice
        .map((r) => ({ wd: parseWeight(r.wd), wa: parseWeight(r.wa) }))
        .filter(
          (entry): entry is { wd: number; wa: number } =>
            entry.wd !== null && entry.wa !== null && entry.wd > entry.wa,
        );
      if (valid.length === 0) {
        return { wd: "—", wa: "—", friction: "—", balance: "—", count: 0 };
      }
      const avgWd = valid.reduce((s, entry) => s + entry.wd, 0) / valid.length;
      const avgWa = valid.reduce((s, entry) => s + entry.wa, 0) / valid.length;
      return {
        wd: avgWd.toFixed(1),
        wa: avgWa.toFixed(1),
        friction: ((avgWd - avgWa) / 2).toFixed(1),
        balance: ((avgWd + avgWa) / 2).toFixed(1),
        count: valid.length,
      };
    };
    // Séparation stricte par couleur de touche sur l'intégralité des 88 notes.
    const blackModulos = new Set([2, 5, 7, 10, 0]);
    const isBlack = (index: number) => blackModulos.has((index + 1) % 12);
    return {
      global: calc(deferredRows),
      first: calc(deferredRows.filter((_, index) => !isBlack(index))),
      second: calc(deferredRows.filter((_, index) => isBlack(index))),
    };
  }, [deferredRows]);

  const focusCell = (index: number, requested: "wd" | "wa") => {
    let field = requested;
    // Filtre « Poids » : la case masquée est sautée, le curseur enchaîne
    // exclusivement sur la ligne affichée (avant ou arrière).
    if (weightFilter !== "all" && requested !== weightFilter) {
      field = weightFilter;
      const activeKey = Object.keys(inputs.current).find((k) => inputs.current[k] === document.activeElement);
      const activeIndex = activeKey ? Number(activeKey.split("-")[0]) : index;
      // wd seul : demande « wa » = avancer ; wa seul : demande « wd » à la même touche = reculer.
      const forward = weightFilter === "wd" ? true : index > activeIndex;
      if (index === activeIndex || weightFilter === "wd") {
        const step = nextVisibleKey(index, forward ? 1 : -1);
        if (step === null) return;
        index = step;
      }
    }
    const target = rapidMode && !RAPID_INDEX_SET.has(index)
      ? nextVisibleKey(index, 1) ?? nextVisibleKey(index, -1)
      : index;
    if (target === null) return;
    // Anti-rebond : tant que le focus n'est pas stabilisé sur la cellule
    // visée, toute nouvelle pression clavier répétée est ignorée.
    navLock.current = true;
    markActiveWeightInput(inputs.current[`${target}-${field}`] ?? null);
    rememberWeighingCell({ index: target, field });
    inputs.current[`${target}-${field}`]?.focus();
    if (!live.current.compactPad) inputs.current[`${target}-${field}`]?.select();
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        navLock.current = false;
      });
    });
  };

  /** Une touche est-elle visible avec le filtre courant ? */
  // Règle de navigation commune aux deux vues (weighing-engine).
  const navFilters = { rapid: rapidMode, viewFilter, rapidSet: RAPID_INDEX_SET, blackKeys: BLACK_KEYS };
  const isVisibleKey = (index: number) => isWeighingKeyVisible(index, navFilters);

  /** Prochaine touche visible dans la direction demandée (ou null). */
  const nextVisibleKey = (index: number, direction: 1 | -1): number | null => {
    return nextWeighingKey(index, direction, navFilters);
  };

  /** Déplacement fluide : Wd → Wa → touche visible suivante (et inverse). */
  const moveFocus = (index: number, field: "wd" | "wa", direction: 1 | -1) => {
    if (direction === 1) {
      if (field === "wd") {
        focusCell(index, "wa");
        return;
      }
      const next = nextVisibleKey(index, 1);
      if (next !== null) focusCell(next, "wd");
      return;
    }
    if (field === "wa") {
      focusCell(index, "wd");
      return;
    }
    const prev = nextVisibleKey(index, -1);
    if (prev !== null) focusCell(prev, "wa");
  };

  const onKeyDown = (e: React.KeyboardEvent, index: number, field: "wd" | "wa") => {
    // --- Anti-rebond clavier -------------------------------------------
    // Appui prolongé (auto-répétition) ou déplacement de focus encore en
    // cours : on ignore l'événement pour empêcher la file d'attente de
    // s'accumuler et le curseur de « sauter » plusieurs cases.
    const isNavKey =
      e.key === "Tab" || e.key === "Enter" || e.key.startsWith("Arrow");
    if (isNavKey && (e.repeat || navLock.current)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // Alerte « valeur élevée » active : le curseur reste verrouillé dans la case
    // tant que la valeur n'est pas corrigée ou validée.
    if (
      pedalAlert &&
      pedalOrigin.current?.index === index &&
      pedalOrigin.current?.field === field &&
      (e.key === "Tab" || e.key === "Enter" || e.key.startsWith("Arrow"))
    ) {
      e.preventDefault();
      focusCell(index, field);
      return;
    }
    // Valeur hors fenêtre atelier (y compris 1 seul chiffre, ex. PR = 5) :
    // la navigation est bloquée, le message s'affiche et la valeur est sélectionnée.
    if (e.key === "Tab" || e.key === "Enter" || e.key.startsWith("Arrow")) {
      const curNum = parseWeight(rows[index]?.[field] ?? "");
      if (curNum !== null && isOutOfRange(field, curNum)) {
        e.preventDefault();
        setErrors((prev) => ({ ...prev, [`${index}-${field}`]: rangeMessage(field, en) }));
        rangeDismissed.current.delete(`${index}-${field}`);
        showRangeMessage(index, field);
        focusCell(index, field);
        setTimeout(() => inputs.current[`${index}-${field}`]?.select(), 0);
        return;
      }
    }
    // Entrée ou Échap : fermeture instantanée de l'alerte mécanique,
    // exactement comme le clic n'importe où sur l'écran (pointerdown).
    if ((e.key === "Enter" || e.key === "Escape") && coherenceIndex === index) {
      coherenceDismissed.current.add(index);
      setCoherenceIndex(null);
      setCoherenceAnchor(null);
      if (coherenceTimeout.current) {
        clearTimeout(coherenceTimeout.current);
        coherenceTimeout.current = null;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        return;
      }
    }
    // Exception de navigation intra-touche : tant que le binôme est en
    // anomalie (mécanique, fourchette ou incomplet), Tab, Entrée et les
    // flèches verticales circulent LIBREMENT entre les deux champs de la
    // MÊME touche (index identique) pour corriger la faute de frappe.
    // Aucun enfermement sur la case fautive elle-même.
    if (
      pairHasError(index) &&
      (e.key === "Tab" || e.key === "Enter" || e.key === "ArrowUp" || e.key === "ArrowDown")
    ) {
      e.preventDefault();
      focusCell(index, field === "wd" ? "wa" : "wd");
      return;
    }

    // ALT + TAB (Option + TAB sur Mac) : saute directement au DO suivant
    // (ou au DO# suivant lorsque seules les touches noires sont affichées).
    if (e.altKey && e.key === "Tab") {
      const octaveKeys = rapidMode ? C_KEYS : viewFilter === "black" ? C_SHARP_KEYS : C_KEYS;
      const nextKey = Array.from(octaveKeys)
        .sort((a, b) => a - b)
        .find((key) => key > index + 1);
      if (nextKey !== undefined) {
        e.preventDefault();
        focusCell(nextKey - 1, "wd");
      }
      return;
    }
    if (rapidMode && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      moveFocus(index, field, e.key === "ArrowDown" ? 1 : -1);
      return;
    }
    // TAB : avance d'une zone ; Shift + TAB : recule d'une zone.
    if (e.key === "Tab") {
      e.preventDefault();
      moveFocus(index, field, e.shiftKey ? -1 : 1);
      return;
    }
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      moveFocus(index, field, e.key === "ArrowRight" ? 1 : -1);
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    moveFocus(index, field, 1);
  };



  /** Met à jour une cellule (Wd/Wa) et renvoie la ligne résultante. */
  const setRowField = (index: number, field: "wd" | "wa", value: string): Row => {
    const updated: Row = { ...rows[index]!, [field]: value };
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, [field]: value } : r)));
    return updated;
  };

  const clearError = (key: string) =>
    setErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });

  /** Pavé bas tablette (Vue Complète) : même moteur que le pavé Vue Octave (keypadEntry),
   *  écriture directe dans la case active, sans événement simulé. */
  const padTarget = (): { el: HTMLInputElement; index: number; field: "wd" | "wa" } | null => {
    // Source unique : la case marquée data-active (comme `active` en Vue Octave),
    // jamais le focus Safari ni la mémoire de secours en priorité.
    const activeKey = Object.keys(inputs.current).find((k) => inputs.current[k]?.hasAttribute("data-active"))
      ?? Object.keys(inputs.current).find((k) => inputs.current[k] === document.activeElement);
    const cell = activeKey ? { index: Number(activeKey.split("-")[0]), field: activeKey.split("-")[1] as "wd" | "wa" } : readWeighingCell();
    const el = cell ? inputs.current[`${cell.index}-${cell.field}`] : null;
    if (!cell || !el) return null;
    markActiveWeightInput(el);
    if (document.activeElement !== el) el.focus({ preventScroll: false });
    return { el, index: cell.index, field: cell.field };
  };
  const padApply = (t: { el: HTMLInputElement; index: number; field: "wd" | "wa" }, v: string) => {
    const { el, index, field } = t;
    if (!canEnterWeights) { showBlockMessage(index, field); return; }
    el.value = v;
    if (v.length === 2) {
      // Même ordre que la Vue Octave : contrôle pur + saut immédiat, puis enregistrement
      // en basse priorité (ne bloque jamais l'affichage de la case suivante).
      const advanced = tryImmediateAdvance(index, field, v);
      startTransition(() => setValue(index, field, v, advanced));
    } else {
      if (v.length === 1) { unlockWeighingAudio(); if (cascadeTarget.current) finishCascadeEarly(); }
      if (cleanWeight(rows[index]![field]) !== v) { markDirty(); startTransition(() => { setRowField(index, field, v); }); }
    }
  };
  const padDigit = (d: string) => {
    const t = padTarget();
    if (!t) return;
    const v = keypadEntry(t.el.value, d, padReplace.current);
    padReplace.current = false;
    padApply(t, v);
  };
  const padErase = () => {
    const t = padTarget();
    if (!t) return;
    padReplace.current = false;
    padApply(t, keypadErase(t.el.value));
  };
  const padMove = (dir: 1 | -1) => {
    const t = padTarget();
    if (!t) return;
    if (dir === 1) {
      if (t.field === "wd") focusCell(t.index, "wa");
      else { const n = nextVisibleKey(t.index, 1); if (n !== null) focusCell(n, "wd"); }
    } else if (t.field === "wa") focusCell(t.index, "wd");
    else { const p = nextVisibleKey(t.index, -1); if (p !== null) focusCell(p, "wa"); }
  };
  // Toucher hors des cases et du pavé : la sélection est levée et le pavé se ferme.
  useEffect(() => {
    if (!compactPad || !padOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.(".weight-input, [data-compact-keypad]")) return;
      const a = document.activeElement;
      if (a instanceof HTMLInputElement && a.classList.contains("weight-input")) a.blur();
      markActiveWeightInput(null);
      setPadOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [compactPad, padOpen]);

  /** Contrôle pur (aucun état modifié) : la valeur à 2 chiffres autorise-t-elle le saut ?
   *  Si oui, la case suivante prend le focus tout de suite, comme en Vue Octave. */
  const tryImmediateAdvance = (index: number, field: "wd" | "wa", value: string): boolean => {
    if (!getPreferences().autoAdvance || pedalAlert) return false;
    // Valeurs lues à l'écran : la case voisine peut être validée mais pas encore enregistrée.
    const other = field === "wd" ? "wa" : "wd";
    const otherValue = inputs.current[`${index}-${other}`]?.value ?? rows[index]![other];
    const verdict = entryVerdict(field, value, otherValue);
    if (verdict === "mechanical" || verdict === "range") {
      // Verrou posé tout de suite : un clic sur une autre touche est refusé
      // même si l'enregistrement de la valeur n'est pas encore terminé.
      const errKey = verdict === "mechanical" ? `${index}-wa` : `${index}-${field}`;
      errorsRef.current = { ...errorsRef.current, [errKey]: verdict === "mechanical" ? COHERENCE_MESSAGE : rangeMessage(field, en) };
      lockedPairRef.current = index;
      if (verdict === "mechanical") {
        coherenceDismissed.current.delete(index);
        showCoherencePopover(index);
      }
    }
    if (verdict !== "ok") return false;
    // Valeur corrigée saine : l'ancienne alerte est levée AVANT le saut,
    // sinon la case suivante croit à une fuite et renvoie le curseur.
    const key = `${index}-${field}`;
    const otherKey = `${index}-${other}`;
    const stale = key in errorsRef.current || errorsRef.current[otherKey] === COHERENCE_MESSAGE;
    if (stale) {
      const next = { ...errorsRef.current };
      delete next[key];
      if (next[otherKey] === COHERENCE_MESSAGE) delete next[otherKey];
      errorsRef.current = next;
      setErrors(next);
      hideRangeMessage(true);
      setCoherenceIndex(null);
      setCoherenceAnchor(null);
    }
    if (field === "wd") {
      if (weightFilter === "wd") return false;
      skipBlurCommit.current = `${index}-${field}`;
      focusCell(index, "wa");
      return true;
    }
    const next = nextVisibleKey(index, 1);
    if (next === null) return false;
    skipBlurCommit.current = `${index}-${field}`;
    pendingKeySound.current = `${next}-wd`;
    focusCell(next, "wd");
    return true;
  };

  const setValue = (index: number, field: "wd" | "wa", value: string, advanced = false) => {
    // Frappe pendant la cascade démo : on la termine sans écraser la saisie.
    unlockWeighingAudio();
    finishCascadeEarly();
    markDirty();
    clearError(`${index}-${field}`);
    // Nouvelle frappe : l'état figé est levé, les alertes redeviennent autorisées.
    rangeDismissed.current.delete(`${index}-${field}`);
    coherenceDismissed.current.delete(index);
    // Pile d'annulation : 20 retours en arrière maximum.
    setUndoStack((prev) => [...prev, rows].slice(-UNDO_LIMIT));
    setRedoStack([]);
    if (pedalOrigin.current?.index === index && pedalOrigin.current?.field === field) {
      pedalOrigin.current = null;
      setPedalAlert(false);
    }
    const cleaned = cleanWeight(value);
    const nextRow: Row = { ...rows[index]!, [field]: cleaned };
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, [field]: cleaned } : r)));
    // AUCUNE erreur mécanique tant que la case ne contient pas 2 chiffres :
    // l'artisan doit pouvoir taper librement son binôme.
    if (cleaned.length < 2) {
      clearError(`${index}-wd`);
      clearError(`${index}-wa`);
      if (coherenceIndex === index) setCoherenceIndex(null);
      hideRangeMessage();
      return;
    }
    // Binôme complété pendant la frappe : le cadre rouge « incomplet » tombe.
    if (cleanWeight(nextRow.wd).length === 2 && cleanWeight(nextRow.wa).length === 2) {
      setIncompletePairs((prev) => prev.filter((i) => i !== index));
    }
    // Feedback Flash : PD > PR obligatoire (valeur complète uniquement).
    checkCoherence(index, nextRow);
    const num = parseWeight(cleaned);
    // Priorité absolue à l'erreur mécanique (PR >= PD) : elle masque le FF de fourchette.
    const rowWd = parseWeight(nextRow.wd);
    const rowWa = parseWeight(nextRow.wa);
    const mechanicalError = rowWd !== null && rowWa !== null && rowWd <= rowWa;
    // Hors fourchette (<10 ou >90) : cadre rouge IMMÉDIAT + message FF en
    // dessous de la case, sans aucun message sustain. Le verrouillage du focus
    // n'agit qu'à la tentative de sortie (blur/Tab/Enter).
    if (num !== null && isOutOfRange(field, num)) {
      setErrors((prev) => ({ ...prev, [`${index}-${field}`]: rangeMessage(field, en) }));
      if (mechanicalError) hideRangeMessage();
      else showRangeMessage(index, field);
      return;
    }
    // Valeur redevenue conforme : nettoyage instantané du cadre rouge et du FF.
    if (!mechanicalError) clearError(`${index}-${field}`);
    hideRangeMessage();
    // Alerte sustain : PD conforme strictement dans la tranche 70-90 g.
    if (isPedalValue(field, num)) {
      showPedalAlert(index, field);
      return;
    }
    // Avance automatique : uniquement si la valeur a passé TOUS les contrôles.
    if (advanced || mechanicalError || !getPreferences().autoAdvance) return;
    setTimeout(() => {
      if (field === "wd") focusCell(index, "wa");
      else {
        const next = nextVisibleKey(index, 1);
        if (next !== null) { pendingKeySound.current = `${next}-wd`; focusCell(next, "wd"); }
      }
    }, 0);
  };

  /** Restaure l'état de mesures précédent (jusqu'à 20 fois de suite). */
  const undoRows = () => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1]!;
      setRedoStack((r) => [...r, rows].slice(-UNDO_LIMIT));
      setRows(last);
      setErrors({});
      setCoherenceIndex(null);
      return prev.slice(0, -1);
    });
  };

  /** Rétablit un état annulé (jusqu'à 20 fois de suite). */
  const redoRows = () => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1]!;
      setUndoStack((u) => [...u, rows].slice(-UNDO_LIMIT));
      setRows(last);
      setErrors({});
      setCoherenceIndex(null);
      return prev.slice(0, -1);
    });
  };

  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (!weighingMode || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable=true]") && !target.classList.contains("weight-input")) return;
      if (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y") {
        e.preventDefault(); e.stopPropagation();
        if (e.shiftKey || e.key.toLowerCase() === "y") redoRows(); else undoRows();
      }
    };
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [weighingMode, rows, undoStack, redoStack]);
  useEffect(() => {
    if (!weighingMode || octaveView) return;
    const cell = readWeighingCell();
    const el = cell ? inputs.current[`${cell.index}-${cell.field}`] : null;
    if (!el) return;
    // Tablette : aucun focus natif (le clavier iOS resterait ouvert), repère violet seulement.
    if (window.matchMedia?.("(pointer: coarse)").matches) {
      el.style.outline = "3px solid #7149ab";
      el.style.outlineOffset = "1px";
      el.scrollIntoView({ block: "nearest", inline: "center" });
      markActiveWeightInput(el);
      padReplace.current = true;
      setPadOpen(true);
      const clear = () => { el.style.outline = ""; document.removeEventListener("pointerdown", clear, true); };
      document.addEventListener("pointerdown", clear, true);
      return;
    }
    el.focus({ preventScroll: true });
  }, [weighingMode, octaveView]);

  /** Alerte sustain : PD uniquement, strictement 70-90 g, ancrée sous la case, 5 s. */
  const isPedalValue = isPedalEntry;
  const showPedalAlert = (index: number, field: "wd" | "wa") => {
    if (hidePedalAlert) return;
    hideRangeMessage();
    setCoherenceIndex(null);
    setCoherenceAnchor(null);
    setBlockAnchor(null);
    pedalCount.current += 1;
    pedalOrigin.current = { index, field };
    const key = `${index}-${field}`;
    const r = inputs.current[key]?.getBoundingClientRect();
    setPedalAnchor(
      r
        ? { x: Math.max(8, Math.min(r.left, window.innerWidth - 360)), y: Math.max(8, Math.min(r.bottom + 6, window.innerHeight - 170)) }
        : { x: window.innerWidth / 2 - 170, y: 120 },
    );
    if (pedalTimeout.current) clearTimeout(pedalTimeout.current);
    setPedalAlertState(true);
    pedalTimeout.current = setTimeout(() => {
      pedalOrigin.current = null;
      setPedalAlert(false);
    }, 5000);
    setTimeout(() => {
      const input = inputs.current[key];
      if (input && document.activeElement === input) input.select();
    }, 0);
  };

  // Clic sur la case concernée : fermeture immédiate de l'alerte sustain.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const o = pedalOrigin.current;
      if (!o) return;
      const el = inputs.current[`${o.index}-${o.field}`];
      if (el && e.target instanceof Node && el.contains(e.target)) {
        pedalOrigin.current = null;
        setPedalAlert(false);
        setTimeout(() => el.select(), 0);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      if (pedalTimeout.current) clearTimeout(pedalTimeout.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Ferme l'alerte sustain et saute automatiquement à la case suivante. */
  const closePedalAlert = () => {
    setPedalAlert(false);
    const origin = pedalOrigin.current;
    pedalOrigin.current = null;
    if (!origin) return;
    setTimeout(() => {
      if (origin.field === "wd") focusCell(origin.index, "wa");
      else {
        const next = nextVisibleKey(origin.index, 1);
        if (next !== null) { pendingKeySound.current = `${next}-wd`; focusCell(next, "wd"); }
      }
    }, 0);
  };


  const handleBlur = (index: number, field: "wd" | "wa", value: string) => {
    const key = `${index}-${field}`;
    // Verrou de focus : tant que l'alerte « valeur élevée » est affichée pour
    // cette case, le curseur y est ramené.
    if (
      pedalAlert &&
      pedalOrigin.current?.index === index &&
      pedalOrigin.current?.field === field
    ) {
      setTimeout(() => focusCell(index, field), 0);
      return;
    }
    const cleaned = cleanWeight(value);
    if (cleaned === "") {
      clearError(key);
      checkCoherence(index, setRowField(index, field, ""));
      return;
    }
    const num = parseWeight(cleaned);
    if (num === null) {
      setErrors((prev) => ({ ...prev, [key]: "Valeur invalide (5-99, nombre entier)" }));
      focusCell(index, field);
      return;
    }
    // Fourchettes atelier PD 30-90 g / PR 10-40 g : hors plage, aucun message
    // sustain, cadre rouge, message FF en dessous et focus verrouillé.
    if (isOutOfRange(field, num)) {
      setErrors((prev) => ({ ...prev, [key]: rangeMessage(field, en) }));
      const updated = setRowField(index, field, num.toString());
      const rowWd = parseWeight(updated.wd);
      const rowWa = parseWeight(updated.wa);
      if (rowWd !== null && rowWa !== null && rowWd <= rowWa) hideRangeMessage();
      else showRangeMessage(index, field);
      setTimeout(() => focusCell(index, field), 0);
      return;
    }

    clearError(key);
    hideRangeMessage();
    const finalRow = setRowField(index, field, num.toString());
    checkCoherence(index, finalRow);
    // Le contrôle « Saisie incomplète » n'intervient QUE si l'artisan quitte
    // complètement le binôme (jamais à la validation de la seule case du haut).
    checkPairLeave(index, finalRow);
  };

  /** Contrôle de sortie du binôme : cadre rouge + FF uniquement si l'artisan
   *  quitte la touche alors qu'une des deux cases n'a pas ses 2 chiffres. */
  const checkPairLeave = (index: number, row: Row) => {
    setTimeout(() => {
      const active = document.activeElement;
      const stillInPair =
        active === inputs.current[`${index}-wd`] || active === inputs.current[`${index}-wa`];
      if (stillInPair) return;
      const wdFull = cleanWeight(row.wd).length === 2;
      const waFull = cleanWeight(row.wa).length === 2;
      const bothEmpty = row.wd.trim() === "" && row.wa.trim() === "";
      if ((wdFull && waFull) || bothEmpty) {
        setIncompletePairs((prev) => prev.filter((i) => i !== index));
        return;
      }
      setIncompletePairs((prev) => (prev.includes(index) ? prev : [...prev, index]));
      showOrphanPopover(index);
    }, 0);
  };

  /** Erreur mécanique PR >= PD : cadre rouge STRICTEMENT sur la case du bas
   *  (Poids Remontant), dont les 2 chiffres sont sélectionnés automatiquement. */
  const checkCoherence = (index: number, row: Row) => {
    const wd = parseWeight(row.wd);
    const wa = parseWeight(row.wa);
    const wdKey = `${index}-wd`;
    const waKey = `${index}-wa`;
    if (wd !== null && wa !== null && wd <= wa) {
      setErrors((prev) => {
        const next = { ...prev, [waKey]: COHERENCE_MESSAGE };
        if (next[wdKey] === COHERENCE_MESSAGE) delete next[wdKey];
        return next;
      });
      showCoherencePopover(index);
      setTimeout(() => {
        const input = inputs.current[waKey];
        // Sélection des 2 chiffres UNIQUEMENT si le curseur est encore sur la
        // case du bas : jamais d'aimantation lorsque l'artisan est remonté
        // librement sur le Poids Descendant de la MÊME touche.
        if (!input || document.activeElement !== input) return;
        input.focus();
        input.select();
      }, 0);
      return;
    }
    if (coherenceIndex === index) setCoherenceIndex(null);
    setErrors((prev) => {
      const next = { ...prev };
      if (next[wdKey] === COHERENCE_MESSAGE) delete next[wdKey];
      if (next[waKey] === COHERENCE_MESSAGE) delete next[waKey];
      return next;
    });
  };

  const compute = (r: Row) => {
    const wd = parseWeight(r.wd);
    const wa = parseWeight(r.wa);
    if (wd === null || wa === null) return { friction: "", balance: "" };
    return {
      friction: ((wd - wa) / 2).toFixed(1),
      balance: ((wd + wa) / 2).toFixed(1),
    };
  };

  const formatAverageResult = (value: string) => {
    if (value === "—") return <span className="!text-2xl">—</span>;
    const [integer, decimal] = value.split(".");
    return (
      <>
        {integer}
        <span className="!text-2xl">.{decimal}</span>
      </>
    );
  };

  const formatResult = (value: string) => {
    if (!value) return null;
    const [integer, decimal] = value.split(".");
    return (
      <span className="whitespace-nowrap">
        {integer}
        <span className="text-[0.82em]">.{decimal}</span>
      </span>
    );
  };

  // CRITÈRE 1 : un numéro de série inconnu pour la session force un INSERT propre.
  useEffect(() => {
    const serial = (info["sn_num"] ?? "").trim();
    if (currentDbId && serial && serial !== savedSerialRef.current) {
      setCurrentDbId(null);
    }
  }, [info, currentDbId]);

  // --- Gate global (navigation Comparer) ----------------------------------------

  useEffect(() => {
    saisieGate.hasData = () => hasAnyMeasurement(rows);
    return () => {
      saisieGate.hasData = null;
    };
  }, [rows]);

  // --- Export & sauvegarde cloud -------------------------------------------------

  const guardExport = (anchor: "save" | "export" = "save") => {
    // Contrôle anti-robot : échec silencieux, aucun message affiché.
    if (!passesBotChecks(honeypot)) return false;
    // La géolocalisation est capturée « Just-In-Time » dans syncAndFinish :
    // plus aucune garde isGeocoding n'est nécessaire ici.
    const formIncomplete = !canEnterWeights || remarquesInvalid;
    if (formIncomplete) {
      showTopbarAlert(anchor, FORM_INCOMPLETE_MESSAGE);
      return false;
    }
    if (orphanKeys.length > 0) {
      showOrphanPopover(orphanKeys[0]!);
      return false;
    }
    if (!rapidMode && octaveGaps.length > 0) {
      showTopbarAlert(anchor, en
        ? "⚠️ Enter at least two measured notes per octave (octaves 1 to 7)."
        : "⚠️ Saisissez au moins deux notes mesurées par octave (octaves 1 à 7).");
      return false;
    }
    if (rapidMode && !keyboardValid) return false;
    // Le consentement RGPD n'est plus contrôlé ici : il est demandé exclusivement
    // sur la page Résultats, au moment de lever le voile des graphiques.
    return true;
  };

  /**
   * Capture « Just-In-Time » de la géolocalisation IP et de la zone climatique,
   * exécutée exclusivement au clic d'enregistrement (syncAndFinish).
   * Blindée par deux timeouts stricts de 1500 ms :
   *  - AbortController sur le fetch ipwho.is (racine anglaise uniquement, jamais data.native) ;
   *  - Promise.race sur resolveClimateZone avec repli sur fallbackZone.
   * En cas de panne ou de timeout, renvoie { city: null, country: null, zone: "" }
   * pour que la sauvegarde Supabase parte immédiatement sans bloquer l'artisan.
   */
  const fetchGeoAndClimate = async (): Promise<{
    city: string | null;
    country: string | null;
    zone: string;
  }> => {
    if (isDemoActive()) return { city: null, country: null, zone: "" };
    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 1500);
      const res = await fetch("https://ipwho.is/", { signal: controller.signal });
      window.clearTimeout(timeoutId);
      if (!res.ok) return { city: null, country: null, zone: "" };
      const data = (await res.json()) as { success?: boolean; city?: string; country?: string };
      console.log("Données reçues ipwho.is (au clic) :", data);
      if (!data || data.success === false) return { city: null, country: null, zone: "" };

      const cleanCity = clean(data.city);
      const cleanCountry = clean(data.country);

      let zone = "";
      if (cleanCountry) {
        const fallback = fallbackZone(cleanCountry);
        if (cleanCity) {
          // Timeout strict de 1500 ms sur Nominatim : repli garanti sur fallbackZone.
          const timeoutPromise = new Promise<ClimateZone>((resolve) =>
            window.setTimeout(() => resolve(fallback), 1500),
          );
          zone = String(
            await Promise.race([resolveClimateZone(cleanCity, cleanCountry), timeoutPromise]).catch(
              () => fallback,
            ),
          );
        } else {
          zone = String(fallback);
        }
      }
      return { city: cleanCity, country: cleanCountry, zone };
    } catch (err) {
      // AbortError (timeout), panne réseau ou adblocker : sauvegarde directe en NULL.
      console.error("Erreur réseau ipwho.is (au clic) :", err);
      return { city: null, country: null, zone: "" };
    }
  };

  const buildPayload = (): DiagnosticPayload => {
    const year = Number((info["fabrication"] ?? "").match(/\d{4}/)?.[0]);
    return {
      user_fingerprint: getFingerprint(),
      marque: info["marque"] ?? "",
      type_piano: toCloudTypePiano(info["type_piano"]),
      modele: info["modele"] ?? "",
      prefixe_lettre: info["sn_prefix"] ?? "",
      numero_central: info["sn_num"] ?? "",
      suffixe_lettre: info["sn_suffix"] ?? "",
      annee_fabrication: Number.isFinite(year) ? year : null,
      country: clean(info["country"]),
      city: clean(info["city"]),
      zone_climatique: climateZone !== null ? String(climateZone) : "",
      type_entretien: info["entretien"] ?? "",
      remarques: info["remarques"] ?? "",
      mesures_wa: rows.map((r) => r.wd),
      mesures_wd: rows.map((r) => r.wa),
    };
  };

  const exportCsvFile = () => {
    // Clés d'en-tête adaptées strictement à la langue active du site (FR/EN).
    const en = getLang() === "en";
    const meta: Record<string, string> = {
      [en ? "Brand" : "Marque"]: info["marque"] ?? "",
      "Type de piano": info["type_piano"] ?? "",
      [en ? "Model" : "Modèle"]: info["modele"] ?? "",
      // Numéro de série complet sur une seule paire stricte (« Numéro de série;XXXX » / « Serial number;XXXX »).
      [en ? "Serial number" : "Numéro de série"]:
        `${info["sn_prefix"] ?? ""}${info["sn_num"] ?? ""}${info["sn_suffix"] ?? ""}`.trim(),
      "Date de fabrication": info["fabrication"] ?? "",
      Pays: info["country"] ?? "",
      Ville: info["city"] ?? "",
      "Zone climatique": climateZone !== null ? String(climateZone) : "",
      
      "Type d'entretien": info["entretien"] ?? "",
      usage_level: info["usage_level"] ?? "",
      Remarques: info["remarques"] ?? "",
      "Date et heure de saisie": new Date().toISOString(),
    };
    const filename = buildExportFilename(
      info["marque"],
      info["modele"],
      info["sn_num"],
      new Date(),
    );
    downloadCsv(filename, buildCsv(meta, rows));
  };

  // --- Rapport PDF Premium (A4 paysage, 2 pages) -----------------------------------

  const serialFull = `${info["sn_prefix"] ?? ""}${info["sn_num"] ?? ""}${info["sn_suffix"] ?? ""}`;

  // Fiche PDF mémoïsée (13 clés) : référence stable tant que info / profil /
  // zone climatique ne changent pas — stabilise le cycle de rendu du cadre
  // masqué et supprime toute réévaluation récursive de PdfReportBlocks.
  const pdfInfoData = useMemo<PdfInfo>(
    () => ({
      marque: info["marque"] ?? "",
      modele: info["modele"] ?? "",
      typePiano: info["type_piano"] ?? "",
      serial: serialFull,
      fabrication: info["fabrication"] ?? "",
      profil:
        profile.frictionTarget !== null
          ? `${profile.label} — friction cible ${profile.frictionTarget} g`
          : profile.label,
      pays: info["country"] ?? "",
      ville: info["city"] ?? "",
      entretien: info["entretien"] ?? "",
      remarques: info["remarques"] ?? "",
      usage: info["usage_level"] ?? "",
      zone: climateZone !== null ? String(climateZone) : "",
      dateMesure: formatLocalDateTime(new Date()),
    }),
    [info, serialFull, profile, climateZone],
  );


  const chartData = useMemo<ChartPoint[]>(
    () =>
      deferredRows.map((r, i) => {
        const wd = parseWeight(r.wd);
        const wa = parseWeight(r.wa);
        const valid = wd !== null && wa !== null && wd > wa;
        return {
          key: i + 1,
          wd,
          wa,
          friction: valid ? Number(((wd - wa) / 2).toFixed(1)) : null,
          balance: valid ? Number(((wd + wa) / 2).toFixed(1)) : null,
        };
      }),
    [deferredRows],
  );

  // Données au format de la page Résultats : les pages 2 et 3 du PDF capturent
  // les cadres web eux-mêmes (mode Noir & Blanc, courbes blanches/noires séparées).
  const webChartData = useMemo(() => {
    const profile: RefProfile = { wd: [], wa: [], friction: [], balance: [] };
    deferredRows.forEach((row) => {
      const a = parseWeight(row.wd);
      const d = parseWeight(row.wa);
      const valid = a !== null && d !== null && a > d;
      profile.wd.push(valid ? a : Number.NaN);
      profile.wa.push(valid ? d : Number.NaN);
      profile.friction.push(valid ? (a - d) / 2 : Number.NaN);
      profile.balance.push(valid ? (a + d) / 2 : Number.NaN);
    });
    const hasData = profile.wd.some((value) => Number.isFinite(value));
    return buildChartData(hasData ? profile : null, null, null);
  }, [deferredRows]);


  /** Identification du piano reprise en en-tête des pages 2 et 3 du PDF. */
  const pdfSummary = useMemo(() => {
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    const year = info["fabrication"]?.trim() || "—";
    const BLACK_MOD = new Set([2, 5, 7, 10, 0]);
    let white = 0;
    let black = 0;
    deferredRows.forEach((row, index) => {
      const filled = String(row.wd ?? "").trim() !== "" || String(row.wa ?? "").trim() !== "";
      if (!filled) return;
      if (BLACK_MOD.has((index + 1) % 12)) black += 1;
      else white += 1;
    });
    return {
      main: `${info["marque"] ?? ""} ${info["modele"] ?? ""} (${year}) - SN ${serialFull}`.trim(),
      time: `Mesure ${p(now.getDate())}-${p(now.getMonth() + 1)}-${now.getFullYear()} - ${p(now.getHours())}:${p(now.getMinutes())}`,
      count: `- ${white} Blanches / ${black} Noires`,
    };
  }, [info, deferredRows, serialFull]);

  /** Ligne de résumé unifiée (style .summary-text), affichée en permanence. */
  const summaryLine = useMemo(() => {
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    const year = info["fabrication"]?.trim() || "—";
    const BLACK_MOD = new Set([2, 5, 7, 10, 0]);
    let white = 0;
    let black = 0;
    deferredRows.forEach((row, index) => {
      const filled = String(row.wd ?? "").trim() !== "" || String(row.wa ?? "").trim() !== "";
      if (!filled) return;
      if (BLACK_MOD.has((index + 1) % 12)) black += 1;
      else white += 1;
    });
    const v = (s: string | undefined) => (s ?? "").trim() || "—";
    return `${v(info["marque"])}\u00A0\u00A0${v(info["modele"])} - ${year} - SN ${serialFull || "—"} - ${en ? "Measurement" : "Mesure"} ${p(now.getDate())}-${p(now.getMonth() + 1)}-${now.getFullYear()} - ${p(now.getHours())}:${p(now.getMinutes())} - ${white} ${en ? "Whites" : "Blanches"} / ${black} ${en ? "Blacks" : "Noires"}`;
  }, [info, deferredRows, serialFull, en]);
  /** Résumé complet : libellé d'intervention en fin de ligne (tronqué en premier). */
  const summaryFull = activePointName ? `${summaryLine} - ${activePointName}` : summaryLine;



  /**
   * Blocs DOM composant le rapport.
   * Page 1 : bloc « Moyennes » + cadre complet « Mesures poids statiques ».
   * Page 2 : Poids descendant + Poids remontant. Page 3 : Poids d'équilibre + Friction.
   */
  const collectPdfPages = (): HTMLElement[][] => {
    const keep = (list: Array<HTMLElement | null>) =>
      list.filter((el): el is HTMLElement => el !== null);
    const frame = (id: string) =>
      pdfFramesRef.current?.querySelector<HTMLElement>(`[data-frame="${id}"]`) ?? null;
    return [
      keep([moyennesRef.current, rawPdfMirror() ?? pdfMesuresRef.current]),
      keep([frame("wd"), frame("wa")]),
      keep([frame("bal"), frame("fric")]),
    ];
  };

  /** Compose et télécharge directement le rapport PDF (aucun panneau d'impression). */
  const exportPdfFile = async () => {
    // Une seule frame d'attente : « Export en cours... » (10 px sous Sauver)
    // est peint avant le premier calcul, sans ajouter de délai artificiel.
    setPdfMounted(true);
    try {
    // Deux frames : le bloc PDF est monté puis réellement peint avant la capture.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))));
    const pages = collectPdfPages();
    if (pages.every((page) => page.length === 0)) return;

    const filename = pianoPdfName("BILAN", info);
    const header = [pdfSummary.main, pdfSummary.time, pdfSummary.count];
    // Aucune capture en arrière-plan : html2canvas ne tourne QU'ICI, au clic.
    // L'indicateur « Export en cours... » s'affiche à côté du bouton Sauver.
    const started = performance.now();
    const shots = await captureReportPages(pages);
    const assembly = performance.now();
    await buildReportPdf(shots, filename, header);
    console.info(
      `[pdf] captures ${Math.round(assembly - started)} ms + assemblage ${Math.round(performance.now() - assembly)} ms`,
    );
    } finally {
      setPdfMounted(false);
    }
  };




  // --- Import (CSV local / historique en ligne) -----------------------------------

  /** Applique un fichier CSV Touchweight au formulaire et aux 88 pesées. */
  const importCsvContent = (content: string) => {
    try {
      const parsed = parseDiagnosticCsv(content);
      const { fields, rows: imported } = parsed;
      const brand = fields["brand"] ?? "";
      const model = fields["model"] ?? "";
      const serial = fields["serial_number"] ?? "";
      const typePiano = fields["type_piano"] ?? "";
      const manufactureYear = Number(fields["manufacture_year"]);
      const piano = buildCurrentPiano({
        brand,
        model,
        serial_number: serial,
        type_piano: typePiano,
        manufacture_year: Number.isInteger(manufactureYear) ? manufactureYear : null,
        climate_zone: fields["climate_zone"] ?? "",
        maintenance_type: fields["maintenance_type"] ?? "",
        usage_level: fields["usage_level"] ?? "",
        city: fields["city"] ?? "",
        country: fields["country"] ?? "",
        remarks: fields["remarks"] ?? "",
        wd: imported.map((row) => row.wd),
        wa: imported.map((row) => row.wa),
      });
      saveCurrentPiano(piano);
      const loadedCsv = imported.map((r) => ({ wd: cleanWeight(r.wd), wa: cleanWeight(r.wa) }));
      setRows(loadedCsv);
      setImportBaseline(loadedCsv);
      setInfo((prev) => ({
        ...prev,
        marque: brand || prev["marque"] || "",
        type_piano: typePiano || prev["type_piano"] || "",
        modele: model || prev["modele"] || "",
        sn_prefix: prev["sn_prefix"] ?? "",
        sn_num: serial || prev["sn_num"] || "",
        sn_suffix: prev["sn_suffix"] ?? "",
        fabrication: fields["manufacture_year"] ?? prev["fabrication"] ?? "",
        country: fields["country"] ?? prev["country"] ?? "",
        city: fields["city"] ?? prev["city"] ?? "",
        entretien: normalizeMaintenanceCode(fields["maintenance_type"]) || prev["entretien"] || "",
        usage_level: normalizeUsageCode(fields["usage_level"]) || prev["usage_level"] || "",
        remarques: fields["remarks"] ?? prev["remarques"] ?? "",
      }));
      fabricationTouched.current = true;
      setCurrentDbId(null);
      markCsvOrigin(true);
      markDirty();
      // Importation silencieuse : aucun message de confirmation à l'écran.
    } catch {
      showTopbarAlert("import", INVALID_CSV_MESSAGE);
    }
  };

  const onImportFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      if (/\.kw$/i.test(file.name)) {
        const doc = parseKwDocument(text);
        if (!doc) {
          showMessage(lang === "en" ? "⚠️ Invalid .kw file." : "⚠️ Fichier .kw invalide.");
          return;
        }
        {
          const curSn = kwSerial(info);
          const inSn = kwSerial(doc.info);
          const hasWork = rows.some((r) => r.wd || r.wa) || Boolean(info["marque"] || info["modele"]);
          if (hasWork) {
            const ref = [doc.info["marque"], doc.info["modele"]].filter(Boolean).join(" ") || file.name;
            const msg = differentSerial(curSn, inSn)
              ? (lang === "en"
                ? `The file's serial number (${inSn}) differs from the current piano (${curSn}). Replace the current data with ${ref}?`
                : `Le n° de série du fichier (${inSn}) diffère du piano en cours (${curSn}). Remplacer les données en cours par ${ref} ?`)
              : (lang === "en"
                ? `Replace the current data with ${ref}?`
                : `Remplacer les données en cours par ${ref} ?`);
            if (!window.confirm(msg)) return;
          }
        }
        kwDocRef.current = doc;
        setKwActive(Boolean(kwDocRef.current));
        rememberKwDocument(doc);
        setActivePointName(activePoint(doc)?.name ?? "");
        kwHandleRef.current = null;
        setInfo({ ...doc.info });
        const loaded = doc.rows.map((r) => ({ wd: cleanWeight(r.wd), wa: cleanWeight(r.wa) }));
        setRows(loaded);
        setImportBaseline(loaded);
        setIsDirty(false);
        setImportedProfile(true);
        setWeighingMode(false);
        return;
      }
      importCsvContent(text);
      setImportedProfile(true);
    };
    reader.onerror = () => showMessage("⚠️ Lecture du fichier impossible.");
    reader.readAsText(file, "utf-8");
  };

  /** Recherche l'historique en ligne et peuple le sous-menu de la flèche [Importer ▼]. */
  const historyRowsRef = useRef<DiagnosticHistoryRow[]>([]);

  const formatHistoryLabel = (iso: string) => {
    const date = new Date(iso);
    const label = new Intl.DateTimeFormat("fr-FR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date);
    return `Pesée du ${label.replace(/^(\d+ )(\w)/, (_m, d: string, m: string) => d + m.toUpperCase())}`;
  };

  const importFromHistory = async () => {
    const serial = (info["sn_num"] ?? "").trim();
    if (!serial) {
      showTopbarAlert(
        "import",
        "⚠️ Veuillez saisir d'abord le numéro de série du piano pour rechercher son historique en ligne.",
      );
      return;
    }
    try {
      const history = (await getOwnDiagnostics(getFingerprint(), serial))
        .slice()
        .sort((a, b) => b.date_heure_saisie.localeCompare(a.date_heure_saisie));
      if (history.length === 0) {
        setTopbarState({ historyRows: [] });
        historyRowsRef.current = [];
        showTopbarAlert("import", "Aucune fiche en ligne trouvée pour ce numéro de série.");
        return;
      }
      historyRowsRef.current = history;
      setTopbarState({
        historyRows: history.map((row) => ({ id: row.id, label: formatHistoryLabel(row.date_heure_saisie) })),
      });
    } catch {
      showTopbarAlert("import", "⚠️ La recherche dans l'historique en ligne a échoué.");
    }
  };

  /** Restaure la pesée choisie dans la liste chronologique de l'historique en ligne. */
  const restoreHistoryRow = (id: string) => {
    const row = historyRowsRef.current.find((entry) => entry.id === id);
    if (!row) return;
    const wd = Array.isArray(row.mesures_wa) ? (row.mesures_wa as unknown[]) : [];
    const wa = Array.isArray(row.mesures_wd) ? (row.mesures_wd as unknown[]) : [];
    setRows(
      Array.from({ length: 88 }, (_, i) => ({
        wd: cleanWeight(String(wd[i] ?? "")),
        wa: cleanWeight(String(wa[i] ?? "")),
      })),
    );
    setInfo((prev) => ({
      ...prev,
      marque: row.marque ?? "",
      type_piano: row.type_piano ?? "",
      modele: row.modele ?? "",
      sn_prefix: row.prefixe_lettre ?? "",
      sn_num: row.numero_central ?? prev["sn_num"] ?? "",
      sn_suffix: row.suffixe_lettre ?? "",
      fabrication: row.annee_fabrication ? String(row.annee_fabrication) : "",
      country: row.pays ?? "",
      city: row.ville ?? "",
      entretien: normalizeMaintenanceCode(row.type_entretien),
      remarques: row.remarques ?? "",
    }));
    fabricationTouched.current = true;
    setCurrentDbId(row.id);
    setIsDirty(false);
    setTopbarState({ historyRows: [] });
    historyRowsRef.current = [];
    showTopbarAlert("import", "Fiche restaurée depuis l'historique en ligne.");
  };

  /** Génère et télécharge le fichier local demandé (après l'action cloud). */
  const runLocalExport = (kind: "csv" | "pdf") => {
    pendingExport.current = null;
    if (kind === "csv") {
      exportCsvFile();
      return;
    }
    setIsExporting(true);
    void exportPdfFile()
      // Export 100 % local : aucune erreur n'est remontée à l'artisan.
      .catch((error) => console.warn("[pdf] export", error))
      .finally(() => setIsExporting(false));
  };



  const syncAndFinish = async (mode: "insert" | "update"): Promise<boolean> => {
    setIsExporting(true);
    // Aiguillage JIT : la capture IP ne s'exécute QUE pour un nouveau profil
    // (insert). En actualisation (update), la ville, le pays et la zone
    // climatique déjà enregistrés sont réutilisés depuis la fiche locale
    // (loadCurrentPiano), sans aucun appel réseau vers ipwho.is.
    let geo: { city: string | null; country: string | null; zone: string };
    if (mode === "insert") {
      // Capture IP « Just-In-Time » : 100 % indépendante du brouillon local et
      // des boutons de reset. Les valeurs en clair sont injectées directement
      // dans le payload, sans jamais transiter par l'état React 'info'.
      geo = await fetchGeoAndClimate();
    } else {
      const existing = loadCurrentPiano();
      geo = {
        city: existing?.city?.trim() ? existing.city : null,
        country: existing?.country?.trim() ? existing.country : null,
        zone: existing?.climate_zone ?? "",
      };
    }
    const basePayload = buildPayload();
    const payload: DiagnosticPayload = {
      ...basePayload,
      city: geo.city ?? basePayload.city,
      country: geo.country ?? basePayload.country,
      zone_climatique: geo.zone || basePayload.zone_climatique,
    };
    const year = payload.annee_fabrication;
    const currentPiano = buildCurrentPiano({
      brand: payload.marque,
      model: payload.modele,
      serial_number: payload.numero_central,
      type_piano: payload.type_piano,
      manufacture_year: year,
      climate_zone: payload.zone_climatique,
      maintenance_type: payload.type_entretien,
      usage_level: info["usage_level"] ?? "",
      city: payload.city,
      country: payload.country,
      who: WHO_PRO,
      demo: Boolean(isDemoActive()),
      remarks: payload.remarques,
      wd: payload.mesures_wa,
      wa: payload.mesures_wd,
    });
    // La copie locale est disponible immédiatement, même si le réseau est indisponible.
    saveCurrentPiano(currentPiano);
    const pendingRows = rows.map((r) => ({ wd: String(r.wd ?? ""), wa: String(r.wa ?? "") }));
    // Hors ligne : sauvegarde locale conservée, envoi Cloud mis en attente du réseau.
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      enqueuePendingCloudSync(currentPiano, pendingRows);
      setIsExporting(false);
      return false;
    }
    const toastId = toast.loading("Enregistrement en cours dans Supabase…");
    try {
      // Étape 1 — Buffer unique : écrasement de la ligne is_buffer=true. Tout échec bloque la suite.
      const bufferResult = await upsertCurrentPianoBuffer(currentPiano);
      if (!bufferResult.ok && !navigator.onLine) {
        toast.dismiss(toastId);
        enqueuePendingCloudSync(currentPiano, pendingRows);
        return false;
      }
      if (!bufferResult.ok) {
        toast.error(`Erreur de base de données (buffer) : ${bufferResult.error ?? "erreur réseau"}`, {
          id: toastId,
          duration: 12000,
        });
        showMessage(`Erreur de base de données (PIANO_ACTUEL) : ${bufferResult.error ?? "erreur réseau"}`);
        return false;
      }
      // Étape 2 — Historique : fiche is_buffer=false, avec son propre ID (update si déjà archivée).
      const historyId =
        mode === "update" ? await findHistoryProfileId(currentPiano.serial_number) : null;
      const cloudResult = await saveCurrentPianoToCloud(currentPiano, historyId);
      if (!cloudResult.ok) {
        toast.error(`Erreur de base de données : ${cloudResult.error ?? "erreur réseau"}`, {
          id: toastId,
          duration: 12000,
        });
        showMessage(`Erreur de base de données : ${cloudResult.error ?? "erreur réseau"}`);
        return false;
      }
      toast.success(
        getLang() === "en"
          ? "This piano's profile will enrich the KeyWeight CLOUD community database. Thank you for your contribution!"
          : "Le profil de ce piano va compléter la base de données de la communauté CLOUD KeyWeight. Merci de votre collaboration !",
        { id: toastId, duration: 6000 },
      );
      // Identifiant de session : celui de la fiche Cloud archivée (plus de journal doublon).
      const diagnosticId = cloudResult.id ?? currentDbId;
      setCurrentDbId(diagnosticId);
      savedSerialRef.current = payload.numero_central ?? "";
      savedDateRef.current = currentPiano.measurement_date;
      savedRowsRef.current = rows.map((row) => ({ ...row }));
      try {
        window.sessionStorage.setItem(
          CLOUD_SESSION_STATE_KEY,
          JSON.stringify({
            id: diagnosticId ?? getFingerprint(),
            serial: savedSerialRef.current,
            date: savedDateRef.current,
            rows: savedRowsRef.current,
          }),
        );
      } catch {
        /* stockage indisponible */
      }
      markSubmission();
      setIsDirty(false);
      showTopbarAlert("save", mode === "update" ? SAVE_UPDATE_MESSAGE : SAVE_NEW_MESSAGE);
      return true;
    } catch (error) {
      // Détail complet en console pour diagnostiquer l'échec (contrainte, RLS, réseau…).
      console.error("[Sync cloud] échec de l'enregistrement :", error);
      if (!navigator.onLine) {
        toast.dismiss(toastId);
        enqueuePendingCloudSync(currentPiano, pendingRows);
        return false;
      }
      const detail =
        error && typeof error === "object" && "message" in error
          ? String((error as { message?: unknown }).message ?? "")
          : String(error ?? "");
      toast.error(`La synchronisation cloud a échoué${detail ? ` : ${detail}` : ""}.`, {
        id: toastId,
        duration: 12000,
      });
      showMessage(
        `La synchronisation cloud a échoué${detail ? ` : ${detail}` : ""}. Les données locales restent disponibles dans Comparer.`,
      );
      return false;
    } finally {
      setIsExporting(false);
    }
  };


  // --- Synchronisation avec la barre supérieure -----------------------------------
  const lastGateRef = useRef<boolean | null>(null);

  useEffect(() => {
    setTopbarState({
      exportReady,
      measuresReady: requiredSheetFieldsComplete && keyboardValid,
      serialFilled: Boolean(info["sn_num"]?.trim()),
      isExporting,
      historyRows: info["sn_num"]?.trim() ? getTopbarState().historyRows : NO_HISTORY_ROWS,
    });
    // Jalon persistant : le seuil minimal de pesée débloque le bouton "Résultats".
    // Mode Démo : Résultats reste verrouillé tant que la cascade des 88 touches
    // n'est pas terminée sur la vue Mesures (comportement identique au mode réel).
    const demoCascadeOk =
      !isDemoActive() ||
      (weighingMode && hasSeenDemoCascade() && !cascadeTarget.current);
    // Menu du haut notifié uniquement quand le déblocage du Bilan bascule.
    const gate = resultsReady && demoCascadeOk;
    if (lastGateRef.current !== gate) { lastGateRef.current = gate; setGateReady(gate); }
  }, [exportReady, requiredSheetFieldsComplete, keyboardValid, resultsReady, info, isExporting, weighingMode]);
  // Remise à zéro de la barre uniquement en quittant la page (jamais à chaque pesée).
  useEffect(() => () => {
    setTopbarState({
      exportReady: false,
      measuresReady: false,
      serialFilled: false,
      isExporting: false,
      isDirty: false,
      hasSaved: false,
      historyRows: [],
    });
  }, []);
  const readyChimeRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!octaveView && readyChimeRef.current === false && resultsReady) playReadyChime();
    readyChimeRef.current = resultsReady;
  }, [resultsReady, octaveView]);

  useEffect(() => {
    // Comparer et Exporter partagent exactement la même décision cloud.
    const alreadySent = () => {
      const serial = (info["sn_num"] ?? "").trim();
      return Boolean(currentDbId) && serial.length > 0 && serial === savedSerialRef.current;
    };
    const changedWeightCount = () => {
      if (savedRowsRef.current.length !== 88) return 88;
      return rows.reduce((count, row, index) => {
        const saved = savedRowsRef.current[index];
        if (!saved) return count + 1;
        const wdChanged = parseWeight(row.wd) !== parseWeight(saved.wd);
        const waChanged = parseWeight(row.wa) !== parseWeight(saved.wa);
        return count + (wdChanged || waChanged ? 1 : 0);
      }, 0);
    };
    const requiresChoice = () => {
      if (!alreadySent()) return false;
      const today = new Date().toISOString().slice(0, 10);
      // Hors du même jour, on ne peut pas assimiler l'envoi à une simple correction.
      return savedDateRef.current !== today || changedWeightCount() >= 5;
    };
    const startAction = (kind: "csv" | "pdf" | "compare") => {
      // Exports CSV et PDF : fonctionnalités 100 % locales. Aucun consentement,
      // aucune validation bloquante, aucune synchronisation cloud ne peut les
      // retarder ni les faire échouer (aucune alerte de synchronisation).
      if (kind === "csv" || kind === "pdf") {
        try {
          runLocalExport(kind);
        } catch (error) {
          console.error("[Export local] échec :", error);
        }
        return;
      }
      if (!guardExport("export")) return;
      if (requiresChoice()) {
        pendingExport.current = kind === "compare" ? null : kind;
        pendingCompare.current = kind === "compare";
        setAskUpdate(true);
        return;
      }
      const mode = alreadySent() ? "update" : "insert";
      // Navigation verrouillée : on n'exporte / ne navigue QUE si les deux
      // écritures cloud (buffer + historique) ont abouti.
      void syncAndFinish(mode).then((ok) => {
        if (ok) void navigate({ to: "/comparer" });
      });
    };
    const onExport = () => startAction("csv");
    const onPdf = () => startAction("pdf");
    const onCompareGuard = () => startAction("compare");
    const exportCsvOnly = () => startAction("csv");



    const onReset = () => { if (rows.some((r) => r.wd.trim() || r.wa.trim())) setConfirmReset("rows"); };

    const blankMeta = () => ({
      marque: info["marque"] ?? "",
      modele: info["modele"] ?? "",
      serial: (info["sn_prefix"] ?? "") + (info["sn_num"] ?? "") + (info["sn_suffix"] ?? ""),
      typePiano: info["type_piano"] ?? "",
      pays: info["country"] ?? "",
      ville: info["city"] ?? "",
      entretien: info["entretien"] ?? "",
      usage: info["usage_level"] ?? "",
      modifications: info["remarques"] ?? "",
      zone: climateZone !== null ? String(climateZone) : "",
      annee: info["fabrication"] ?? "",
    });

    const onBlankPdf = () => {
      const lang = getLang();
      generateBlankFormPdf(
        lang === "en" ? "BLANK_ENTRY_FORM.pdf" : "FORMULAIRE_SAISIE_VIERGE.pdf",
        lang,
        blankMeta(),
      );
    };

    const onBlankKeyboardPdf = () => {
      const lang = getLang();
      generateBlankKeyboardPdf(
        lang === "en" ? "BLANK_KEYBOARD_FORM.pdf" : "FORMULAIRE_CLAVIER_VIERGE.pdf",
        lang,
        blankMeta(),
      );
    };

    const handlers: Record<string, EventListener> = {
      "piano-export": onExport,
      "piano-export-csv": exportCsvOnly,
      "piano-export-pdf": onPdf,
      "piano-export-blank-pdf": onBlankPdf,
      "piano-export-blank-keyboard-pdf": onBlankKeyboardPdf,
      "piano-export-history-pdf": () => {
        const doc = kwDocRef.current;
        if (!doc) return; // Infobulle ancrée gérée par le menu Fichier.
        generateHistoryPdf(doc, info, getLang() === "en");
      },
      "piano-open-antecedents": () => setAntecedentsOpen(true),


      "piano-compare-guard": onCompareGuard,
      "piano-reset": onReset,
      "piano-import-csv": () => importInputRef.current?.click(),
      "piano-save-kw": () => onSaveKw(),
      "piano-import-history": () => void importFromHistory(),
      "piano-import-history-row": (event: Event) =>
        restoreHistoryRow((event as CustomEvent<string>).detail),
    };


    Object.entries(handlers).forEach(([type, fn]) => window.addEventListener(type, fn));
    return () =>
      Object.entries(handlers).forEach(([type, fn]) => window.removeEventListener(type, fn));
  }, [rows, info, currentDbId, isDirty, honeypot, climateZone, profile]);

  // --- Dialogue unifié Résultats / Comparer : mise à jour ou nouvel historique ---
  const pendingResults = useRef(false);
  /**
   * Piano déjà enregistré + modifications réelles validées par l'anti-spam
   * (ratio par touche) → le choix Mise à jour / Nouvel historique est requis.
   * Retourne "blocked" si l'anti-spam refuse, "choice" ou "direct".
   */
  const historyDecision = (): "blocked" | "choice" | "silent" | "direct" => {
    if (isDemoActive()) return "direct";
    const serial = (info["sn_num"] ?? "").trim();
    // Profil reconnu : repère de session OU drapeau persistant + même n° de série.
    const sentSession = Boolean(currentDbId) && serial.length > 0 && serial === savedSerialRef.current;
    const sentPersisted =
      topbarState.cloudProfileSaved && serial.length > 0 && (loadCurrentPiano()?.serial_number ?? "").includes(serial);
    if (!sentSession && !sentPersisted) return "direct";
    const decision = decideCloudAction({ honeypot, accepted: true, rows });
    if (decision.kind === "blocked") return "blocked";
    if (decision.kind !== "silentUpsert") return "direct";
    // Règle convenue : dialogue seulement si > 5 touches modifiées ou > 24 h
    // depuis la dernière écriture ; sinon mise à jour silencieuse.
    if (decision.modifiedKeys >= SAME_DAY_KEY_THRESHOLD || msSinceLastSync() > DAY_MS) return "choice";
    return "silent";
  };

  /** Mise à jour silencieuse (≤ 5 touches, < 24 h) : Cloud + boîte noire, sans dialogue ni nouveau fichier .kw. */
  const silentUpdateThen = (to: "/resultats" | "/comparer") => {
    const snapshot = rows;
    void syncAndFinish("update").then((ok) => {
      if (!ok) return;
      markCloudSync(snapshot);
      void navigate({ to });
    });
  };

  const prepareAndGoResults = async () => {
    setIsExporting(true);
    try {
      const prePayload = buildPayload();
      const saved = loadCurrentPiano();
      const isUpdate = Boolean(
        saved?.serial_number &&
          saved.serial_number === prePayload.numero_central &&
          saved.city?.trim() &&
          saved.country?.trim(),
      );
      const geo = isUpdate
        ? { city: saved?.city ?? null, country: saved?.country ?? null, zone: saved?.climate_zone ?? "" }
        : await fetchGeoAndClimate();
      saveCurrentPiano(
        buildCurrentPiano({
          brand: prePayload.marque,
          model: prePayload.modele,
          serial_number: prePayload.numero_central,
          type_piano: prePayload.type_piano,
          manufacture_year: prePayload.annee_fabrication,
          climate_zone: geo.zone || prePayload.zone_climatique,
          maintenance_type: prePayload.type_entretien,
          usage_level: info["usage_level"] ?? "",
          city: geo.city ?? prePayload.city,
          country: geo.country ?? prePayload.country,
          who: WHO_PRO,
          demo: Boolean(isDemoActive()),
          remarks: prePayload.remarques,
          wd: prePayload.mesures_wa,
          wa: prePayload.mesures_wd,
        }),
      );
    } finally {
      setIsExporting(false);
    }
    // Navigation directe : le .kw n'est écrit que sur demande explicite (pas de Finder forcé).
    navigate({ to: "/resultats" });
  };

  const blockedToast = () =>
    toast.error(
      en
        ? "Changes entered too quickly: wait a few seconds, then try again."
        : "Modifications saisies trop rapidement : patientez quelques secondes puis réessayez.",
    );

  const handleResultsClick = async () => {
    if (!resultsReady) { toast.error(lockReason()); return; }
    if (isExporting) return;
    if (isDemoActive()) {
      navigate({ to: "/resultats" });
      return;
    }
    if (!passesBotChecks(honeypot)) {
      resetConsent();
      return;
    }
    const d = historyDecision();
    if (d === "blocked") {
      blockedToast();
      return;
    }
    if (d === "silent") {
      silentUpdateThen("/resultats");
      return;
    }
    if (d === "choice") {
      pendingExport.current = null;
      pendingCompare.current = false;
      pendingResults.current = true;
      setAskUpdate(true);
      return;
    }
    if (localKwAsk("/resultats")) return;
    await prepareAndGoResults();
  };

  /** Profil local .kw (hors Cloud) : propose Actualiser / Nouveau point avant de quitter Pesée. */
  const localKwAsk = (to: "/resultats" | "/comparer"): boolean => {
    const doc = kwDocRef.current;
    if (isDemoActive() || !doc || !shouldProposeHistoryPoint(doc, rows)) return false;
    kwNavAfterRef.current = to;
    kwNavOnCancelRef.current = false;
    setKwPointAsk("propose");
    return true;
  };

  const handleCompareClick = () => {
    const d = historyDecision();
    if (d === "blocked") {
      blockedToast();
      return;
    }
    if (d === "silent") {
      silentUpdateThen("/comparer");
      return;
    }
    if (d === "choice") {
      pendingExport.current = null;
      pendingResults.current = false;
      pendingCompare.current = true;
      setAskUpdate(true);
      return;
    }
    if (localKwAsk("/comparer")) return;
    navigate({ to: "/comparer" });
  };

  const runHistoryChoice = (mode: "update" | "insert") => {
    const kind = pendingExport.current;
    const compare = pendingCompare.current;
    const results = pendingResults.current;
    pendingCompare.current = false;
    pendingResults.current = false;
    if (mode === "insert") setCurrentDbId(null);
    const snapshot = rows;
    void syncAndFinish(mode).then(async (ok) => {
      if (kind) runLocalExport(kind);
      if (!ok) return;
      markCloudSync(snapshot);
      const to = compare ? "/comparer" : results ? "/resultats" : null;
      // Nouveau point : sélection des interventions avant écriture du .kw.
      if (mode === "insert") {
        kwNavAfterRef.current = to;
        kwNavOnCancelRef.current = true;
        setKwPointAsk("name");
        return;
      }
      if (to) void navigate({ to });
    });
  };

  // Onglets du haut (Résultats / Comparer) interceptés depuis la barre.
  const navGuardRef = useRef<(t: string) => void>(() => {});
  navGuardRef.current = (t) => {
    if (t === "/comparer") handleCompareClick();
    else void handleResultsClick();
  };
  useEffect(() => {
    const fn = (e: Event) => navGuardRef.current((e as CustomEvent<string>).detail);
    window.addEventListener("piano-nav-guard", fn);
    return () => window.removeEventListener("piano-nav-guard", fn);
  }, []);

  const clearWeighingSelection = () => {
    selectionCleared.current = true;
    lockedPairRef.current = null;
    rememberWeighingCell(null);
    if (document.activeElement instanceof HTMLInputElement && document.activeElement.classList.contains("weight-input")) document.activeElement.blur();
    markActiveWeightInput(null);
    hideRangeMessage(true); setCoherenceIndex(null); setCoherenceAnchor(null);
  };
  const clearWeighingRef = useRef(clearWeighingSelection);
  clearWeighingRef.current = clearWeighingSelection;
  useEffect(() => {
    if (!weighingMode || octaveView) return;
    const clearWeighingSelection = () => clearWeighingRef.current();
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); clearWeighingSelection(); } };
    const outside = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(".weight-input, .weighing-view-toggle, button, a, nav, header, [role=button], [role=dialog], [role=alertdialog]")) return;
      clearWeighingSelection();
    };
    document.addEventListener("keydown", escape, true);
    document.addEventListener("pointerdown", outside, true);
    return () => { document.removeEventListener("keydown", escape, true); document.removeEventListener("pointerdown", outside, true); };
  }, [weighingMode, octaveView]);

  // --- Rendu : champ de saisie d'un poids (Wd ou Wa) ------------------------------

  // Colonnes mémorisées : leurs gestionnaires lisent toujours l'état du dernier rendu.
  const liveCell = { blockPairExit, tryImmediateAdvance, canEnterWeights, showBlockMessage, setValue, markDirty, setRowField, rows, handleBlur, onKeyDown, octaveView, weighingMode, focusCell, pairHasError, pairErrorField, showCoherencePopover, hideRangeMessage, finishCascadeEarly, cleanWeight };
  const live = useRef({ ...liveCell, compactPad });
  live.current = { ...liveCell, compactPad };

  const renderWeightInput = (
    index: number,
    field: "wd" | "wa",
    isBlack: boolean,
    pdfMirror = false,
    hidden = false,
  ) => (
    <div
      className={`weight-fields weight-fields-${field} ${!pdfMirror && ((rapidMode && !RAPID_INDEX_SET.has(index)) || (weightFilter !== "all" && weightFilter !== field)) ? "invisible pointer-events-none select-none" : ""}`}
      style={hidden ? { visibility: "hidden" } : undefined}
      onClick={() => {
        if (!live.current.canEnterWeights) live.current.showBlockMessage(index, field);
      }}
    >
      {pdfMirror ? (
        // Miroir PDF : aucune saisie n'est nécessaire, on remplace l'<input>
        // (dont les marges internes décalaient le chiffre à droite dans
        // html2canvas) par un <span> statique mathématiquement centré.
        <span
          className={`weight-input !font-sans ${isBlack ? "" : "![background-color:#cbd5e1]"}`}
          style={{
            display: "block",
            textAlign: "center",
            textAlignLast: "center",
            width: "100%",
            padding: "0px",
            margin: "0px",
            fontWeight: "bold",
            // Touche hors tolérance (option Préférences) : valeur en rouge dans
            // le PDF si elle s'écarte de la Cible standard d'usine de plus de
            // ±N g (même rampe théorique que les graphiques : wd 68→58, wa 56→48).
            color: (() => {
              const prefs = getPreferences();
              const measured = Number(rows[index]![field]);
              const standard = field === "wd" ? 68 - (10 * index) / 87 : 56 - (8 * index) / 87;
              return prefs.pdfRedKeys && window.location.pathname.startsWith("/comparer") && prefs.corridorG > 0 && Number.isFinite(measured) && Math.abs(measured - Math.round(standard * 10) / 10) > prefs.corridorG
                ? "#dc2626"
                : "#000000";
            })(),
            backgroundColor: "#cbd5e1",
          }}
        >
          {rows[index]![field]}
        </span>
      ) : (
      <WeightInput
        inputRef={pdfMirror ? undefined : (el) => {
          inputs.current[`${index}-${field}`] = el;
        }}
        value={rows[index]![field]}
        readOnly={pdfMirror}
        tabIndex={!pdfMirror && (rapidMode && !RAPID_INDEX_SET.has(index) || hidden) ? -1 : undefined}
        placeholder=""
        onFirstDigit={() => {
          unlockWeighingAudio();
          if (cascadeTarget.current) live.current.finishCascadeEarly();
        }}
        onAdvance={pdfMirror ? undefined : (v) => { const L = live.current; return L.canEnterWeights && !L.octaveView ? L.tryImmediateAdvance(index, field, v) : false; }}
        onCommitValue={pdfMirror ? undefined : (v, advanced) => { const L = live.current; if (L.canEnterWeights) L.setValue(index, field, v, advanced); }}
        onCommitDraft={(v) => { const L = live.current; if (L.canEnterWeights && L.cleanWeight(L.rows[index]![field]) !== v) { L.markDirty(); L.setRowField(index, field, v); } }}
        onBlur={(e) => {
          const L = live.current;
          if (selectionCleared.current) return;
          if (!L.canEnterWeights) return;
          const key = `${index}-${field}`;
          // Valeur déjà validée à 2 chiffres avec saut immédiat : aucun second calcul.
          if (skipBlurCommit.current === key) { skipBlurCommit.current = null; delete prevWeight.current[key]; return; }
          const restored = e.target.value === "" ? (prevWeight.current[key] ?? "") : e.target.value;
          delete prevWeight.current[key];
          L.handleBlur(index, field, restored);
        }}
        onKeyDown={(e) => {
          const L = live.current;
          if (!L.canEnterWeights) {
            e.preventDefault();
            L.showBlockMessage(index, field);
            return;
          }
          if (e.key === "Enter") {
            L.handleBlur(index, field, e.currentTarget.value);
          }
          L.onKeyDown(e, index, field);
        }}
        onBeforeInput={(e) => {
          const L = live.current;
          if (!L.canEnterWeights) {
            e.preventDefault();
            L.showBlockMessage(index, field);
          }
        }}
        inputMode={live.current.compactPad ? "none" : "numeric"}
        aria-label={`${field === "wd" ? (en ? "DW" : "PD") : en ? "UW" : "PR"} touche ${index + 1}`}
        title={errors[`${index}-${field}`] ?? undefined}
        onPointerDown={(e) => {
          const L = live.current;
          if (L.octaveView && L.weighingMode) return;
          const locked = lockedPairRef.current;
          if (locked === null || locked === index || !L.pairHasError(locked)) return;
          // Safari ne peut plus donner le focus natif à la nouvelle touche.
          e.preventDefault();
          e.stopPropagation();
          L.blockPairExit(index);
        }}
        onFocus={(e) => {
          const L = live.current;
          if (L.octaveView && L.weighingMode) { e.currentTarget.blur(); return; }
          // Sécurité clavier / focus programmatique : rejet synchrone également.
          if (L.blockPairExit(index, e.currentTarget)) return;
          selectionCleared.current = false;
          e.currentTarget.style.outline = "";
          if (pendingKeySound.current === `${index}-${field}`) { pendingKeySound.current = null; playWeighingSound("key"); }
          rememberWeighingCell({ index, field });
          markActiveWeightInput(e.currentTarget);
          unlockWeighingAudio();
          padReplace.current = true;
          if (L.compactPad) setPadOpen(true);
          lockedPairRef.current = index;
          // Sélection intégrale des 2 chiffres (fourchette OU erreur mécanique) :
          // l'artisan retape immédiatement sa nouvelle valeur.
          const input = e.currentTarget;
          // Tablette : pas de sélection native (rectangle bleu + poignées iOS) ; padReplace remplace déjà la valeur.
          if (!L.compactPad) {
            input.select();
            setTimeout(() => input.select(), 0);
          }
          // Le message FF de fourchette s'efface définitivement dès le clic dans la case.
          L.hideRangeMessage(true);
        }}
        // Aucune coloration rouge : les cases restent d'apparence normale même
        // en anomalie. Seuls les messages FF et le blocage du focus subsistent.
        data-demo-measure-value={demoInk ? "" : undefined}
        className={`weight-input !font-sans ${demoInk ? "!font-bold !text-[#4c1d95]" : importBaseline && rows[index]![field] !== "" && importBaseline[index]?.[field] === rows[index]![field] ? "font-semibold !text-gray-500" : "font-semibold !text-black"} focus:!border-2 focus:!border-[#7149ab] data-[active]:!border-2 data-[active]:!border-[#7149ab] focus:!ring-0 focus:!outline-none ${field === "wd" && alertKeys.has(index) ? "!border-2 !border-destructive" : ""} ${isBlack ? "" : "![background-color:#cbd5e1]"}`}

        style={isBlack ? { backgroundColor: "#cbd5e1" } : undefined}
      />
      )}
    </div>
  );


  // --- Rendu : une section de 44 touches -----------------------------------------

  const renderSection = (from: number, to: number, gridRef: (n: HTMLDivElement | null) => void, pdfMirror = false) => {
    const anchorSection = from === 45 && !pdfMirror;
    return (
    <section
      className="mt-2 flex w-full flex-col items-center overflow-x-auto overflow-y-hidden lg:overflow-x-visible lg:overflow-y-visible"
      style={{ WebkitOverflowScrolling: "touch" }}
      aria-label={`Touches ${from} à ${to}`}
    >
      <div
        className="technical-sheet w-full"
        style={anchorSection ? { position: "relative" } : undefined}
        ref={anchorSection ? sheet2Ref : undefined}
      >
        <div className={`technical-labels ${SIDE_LABEL_CLASS}`} aria-hidden="true">
          <div className="label-key" />
          <div className="label-wd" ref={anchorSection ? wdLabel2Ref : undefined}>{en ? "DW" : "PD"}</div>
          <div className="label-wa">{en ? "UW" : "PR"}</div>
          <div className="label-wd-white">{en ? "DW" : "PD"}</div>
          <div className="label-wa-white">{en ? "UW" : "PR"}</div>
        </div>
        {anchorSection && (
          <div
            ref={undoGroupRef}
            data-pdf-hide
            className="absolute z-20 flex items-center gap-2"
            style={{
              left: undoPos ? `${undoPos.left}px` : "0px",
              top: undoPos ? `${undoPos.top}px` : "0px",
              visibility: undoPos ? "visible" : "hidden",
            }}
          >
            <button
              type="button"
              data-pdf-hide
              disabled={undoStack.length === 0}
              onClick={undoRows}
              aria-label="Annuler"
              title={en ? "Undo the last entry (20 max)" : "Annuler la dernière saisie (20 maximum)"}
              className={`flex h-[34px] w-9 items-center justify-center rounded-md border border-input bg-background p-0 transition-colors hover:bg-accent ${undoStack.length === 0 ? "!text-gray-400 cursor-not-allowed" : "text-muted-foreground"}`}
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              data-pdf-hide
              disabled={redoStack.length === 0}
              onClick={redoRows}
              aria-label="Rétablir"
              title={en ? "Redo the cancelled entry (20 max)" : "Rétablir la saisie annulée (20 maximum)"}
              className={`flex h-[34px] w-9 items-center justify-center rounded-md border border-input bg-background p-0 transition-colors hover:bg-accent ${redoStack.length === 0 ? "!text-gray-400 cursor-not-allowed" : "text-muted-foreground"}`}
            >
              <Redo2 className="h-4 w-4" />
            </button>
          </div>
        )}
        <div className="piano-grid" ref={gridRef}>
          {rows.slice(from - 1, to).map((row, offset) => {
            const index = from - 1 + offset;
            const black = BLACK_KEYS.has(index + 1);
            const leftBlack = !black && BLACK_KEYS.has(index);
            const rightBlack = !black && BLACK_KEYS.has(index + 2);
            const shift = leftBlack === rightBlack ? "" : leftBlack ? "shift-left" : "shift-right";
            const hiddenByView =
              !pdfMirror &&
              ((viewFilter === "white" && black) || (viewFilter === "black" && !black));
            const column = () => (
              <div
                className={`piano-measure-column ${black ? "is-black" : "is-white"} ${shift} ${NATURAL_KEY_BREAKS.has(index + 1) ? "natural-key-break" : ""} ${index + 1 === to ? "is-last-key" : ""}`}
              >
                <div
                  className={`key-number ${C_KEYS.has(index + 1) ? "is-c-key" : ""} ${!pdfMirror && alertKeys.has(index) ? "!text-destructive !font-black" : ""}`}
                  ref={anchorSection && index + 1 === 45 ? key45Ref : undefined}
                >
                  {index + 1}
                </div>
                {/* Le dessin de la touche reste toujours intact : seules les
                    cases de saisie se masquent selon le filtre « Touches ». */}
                <div className="key-body">
                  {renderWeightInput(index, "wd", black, pdfMirror, hiddenByView)}
                  {renderWeightInput(index, "wa", black, pdfMirror, hiddenByView)}
                </div>
              </div>
            );
            if (pdfMirror) return <MemoCell key={index} sig={null} render={column} />;
            // Seule la touche dont les données changent est redessinée.
            const sig = [row.wd, row.wa, hiddenByView, alertKeys.has(index), errors[`${index}-wd`] ?? "", errors[`${index}-wa`] ?? "", demoInk, importBaseline?.[index]?.wd ?? "~", importBaseline?.[index]?.wa ?? "~", rapidMode, weightFilter, en, canEnterWeights].join("|");
            return <MemoCell key={index} sig={sig} render={column} />;
          })}

        </div>
      </div>

      <div data-pdf-result-frame className={pdfMirror ? "w-full h-auto max-h-none overflow-visible opacity-100 pointer-events-none" : "w-full h-0 max-h-0 overflow-hidden opacity-0 pointer-events-none"}>
      {(["friction", "balance"] as const).map((kind) => (
        <div className="result-sheet" key={kind}>
          <div className={`result-label ${SIDE_LABEL_CLASS}`}>
            {kind === "friction" ? "Friction" : en ? "Balance Weight" : "Poids d'équilibre"}
          </div>
          <div className="result-grid">
            {rows.slice(from - 1, to).map((row, offset) => {
              const index = from - 1 + offset;
              const black = BLACK_KEYS.has(index + 1);
              const cell = () => { const value = compute(row)[kind]; return (
                <div className={`result-col ${black ? "is-black" : "is-white"}`}>
                  <div className="result-strip">{black ? formatResult(value) : null}</div>
                  <div className={`result-value ${(kind === "balance" || kind === "friction") && !black ? "!overflow-visible" : ""}`}>
                    <span data-demo-measure-value={demoInk && !pdfMirror ? "" : undefined} className={`${demoInk && !pdfMirror ? "!font-bold !text-[#4c1d95] " : ""}rv-text !text-center !whitespace-nowrap !overflow-visible ${(kind === "balance" || kind === "friction") && !black ? "!w-[125%] !max-w-none !px-0" : "!w-full !px-0.5"}`}>
                      {black ? null : formatResult(value)}
                    </span>
                  </div>
                </div>
              ); };
              return <MemoCell key={index} sig={pdfMirror ? null : [row.wd, row.wa, demoInk].join("|")} render={cell} />;
            })}
          </div>
        </div>
      ))}
      </div>
    </section>
    );
  };

  /** Calage au pixel près des boutons Undo/Redo dans le bloc de touches 45-88. */
  useLayoutEffect(() => {
    const place = () => {
      const sheet = sheet2Ref.current;
      const key45 = key45Ref.current;
      const label = wdLabel2Ref.current;
      const group = undoGroupRef.current;
      if (!sheet || !key45 || !label || !group) return;
      const s = sheet.getBoundingClientRect();
      const k = key45.getBoundingClientRect();
      const l = label.getBoundingClientRect();
      const g = group.getBoundingClientRect();
      setUndoPos({
        left: k.left - s.left - 27 - g.width,
        top: l.top - s.top - 35 - g.height - 20,
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [weighingMode, viewFilter, en]);


  // --- Rendu : page ----------------------------------------------------------------

  return (
    <>
    {compactPad && padOpen && (
      <>
        <CompactKeypad en={en} canUndo={undoStack.length > 0} canRedo={redoStack.length > 0} onDigit={padDigit} onErase={padErase} onPrev={() => padMove(-1)} onNext={() => padMove(1)} onUndo={undoRows} onRedo={redoRows} />
      </>
    )}
    {showResumeModal && (
      <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.15)" }}>
        <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-lg border border-gray-300 bg-[#FFFFFF] p-5 text-sm text-gray-900 shadow-xl">
          <p className="mb-4">{lang === "en" ? "Piano profile already in progress." : "Profil piano déjà en cours."}</p>
          <div className="flex justify-center gap-3">
            <button type="button" className="rounded border border-gray-950/40 px-2 py-0.5 font-bold !text-gray-950 transition-[border] hover:border-2 hover:border-gray-950" onClick={handleClearAllData}>{lang === "en" ? "Clear all data." : "Effacer toutes les données."}</button>
            <button type="button" autoFocus className="rounded border-2 border-gray-950 px-2 py-0.5 font-bold !text-gray-950 transition-[border] hover:border-[3px]" onClick={handleResumeProject}>{lang === "en" ? "Continue current profile." : "Continuer profil en cours."}</button>
          </div>
        </div>
      </div>
    )}
    <HistoryPointDialog
      open={kwPointAsk !== null}
      en={lang === "en"}
      mode={kwPointAsk ?? "first"}
      boxClassName={RESET_STYLE_BOX}
      btnClassName={RESET_STYLE_BTN}
      onCancel={() => finishKwAsk(kwNavOnCancelRef.current)}
      onUpdateCurrent={() => { void performKwSave(null).finally(() => finishKwAsk(true)); setKwPointAsk(null); }}
      onCreate={(name) => { void performKwSave(name).finally(() => finishKwAsk(true)); setKwPointAsk(null); }}
    />
    <main aria-hidden={weighingMode && octaveView ? true : undefined} className={`mx-auto max-w-[1400px] px-6 ${weighingMode ? "pb-3 pt-6" : "py-10"} ${compactPad && padOpen ? "pb-[150px]" : ""} ${weighingMode && octaveView ? "absolute -left-[9999px] top-0 w-[1250px] pointer-events-none" : ""}`}>
      <input
        ref={importInputRef}
        type="file"
        accept=".kw,application/json"
        style={{ display: "none" }}
        onChange={(e) => {
          onImportFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {!weighingMode && (
      <div
        className={demoInk && isDemoActive() ? "demo-typed" : undefined}
        onFocusCapture={stopTypewriter}
        onPointerDownCapture={stopTypewriter}
        data-dirty={isDirty}
        data-saved-at={savedAt ?? ""}
        data-climate-zone={climateZone ?? ""}
      >
        <TooltipProvider delayDuration={50}><Frame title={
          <span className="flex min-w-0 items-baseline gap-2 whitespace-nowrap">
            <span className="shrink-0">{en ? "Piano information" : "Informations piano"}</span>
            <span className="shrink-0 text-muted-foreground">-</span>
            <span className="summary-text block min-w-0 flex-1 truncate" title={summaryFull}>{summaryFull}</span>
          </span>
        } className="mt-10 mx-auto w-4/5 max-w-[80%] [&_input]:border-foreground/60">
          {isDemoActive() &&
            !info["marque"]?.trim() &&
            !info["modele"]?.trim() &&
            typeof window !== "undefined" &&
            window.sessionStorage.getItem("ptw_demo_typewriter_pending") !== "1" && (
            <Button
              type="button"
              variant="outline"
              className="absolute right-4 top-3 h-8 gap-1.5 px-2 text-xs font-bold"
              onClick={() => {
                const target = demoAutoTarget.current ?? demoTargetRef.current;
                if (target) runDemoSequence(target, 0);
                else setShowDemoAuto(false);
              }}
            >
              <RefreshCw size={14} strokeWidth={2.5} aria-hidden="true" />
              Auto
            </Button>
          )}
          <div className="mt-3 grid gap-1.5 sm:grid-cols-2 md:grid-cols-[1fr_210px_1fr_1fr]">
            <label className={FIELD_LABEL_CLASS}>
              {en ? "Brand" : "Marque"}
              <LockedIdentityTooltip id="brand" locked={identityLocked} active={lockedHintActive} seen={lockedHintSeen} onOpenChange={onLockedHintChange}>
              <SmartCombobox
                value={info["marque"] ?? ""}
                disabled={identityLocked}
                className="font-normal not-italic placeholder:text-sm placeholder:font-normal placeholder:text-muted-foreground placeholder:italic disabled:!bg-muted/50 disabled:!cursor-default"
                options={BRAND_SUGGESTIONS}
                placeholder={en ? "Type a brand (e.g. YAMAHA, PLEYEL...)" : "Saisissez une marque (ex: YAMAHA, PLEYEL...)"}
                onTyping={markDirty}
                onCommit={(v) => {
                  updateInfo("marque", v);
                  if ((info["modele"] ?? "") !== "") updateInfo("modele", "");
                }}
              />
              </LockedIdentityTooltip>
            </label>

            <fieldset className={FIELD_LABEL_CLASS} data-keep-model-open>
              <legend>{en ? "Piano type" : "Type de piano"}</legend>
              <LockedIdentityTooltip id="type" locked={identityLocked} active={lockedHintActive} seen={lockedHintSeen} onOpenChange={onLockedHintChange}>
              <div className={`mt-1 flex h-8 items-center gap-4 rounded border border-foreground/60 px-2 transition-opacity ${identityLocked ? "bg-muted/50" : "bg-white"}`}>
                {["Droit", "Queue"].map((t) => (
                  <label key={t} className="flex items-center gap-1 text-sm font-normal text-foreground">
                    <input
                      type="radio"
                      name="type_piano"
                      style={{ accentColor: demoInk && isDemoActive() ? "#7c3aed" : "#111111" }}
                      value={t}
                      aria-disabled={identityLocked}
                      tabIndex={identityLocked ? -1 : undefined}
                      className={identityLocked ? "pointer-events-none" : undefined}
                      checked={normalizeTypePiano(info["type_piano"]) === t}
                      onChange={() => {
                        if (identityLocked) return;
                        updateInfo("type_piano", t);
                        const m = info["modele"] ?? "";
                        if (m && !modelsFor(info["marque"] ?? "", t).includes(m)) {
                          updateInfo("modele", "");
                        }
                      }}
                      // Clic, même sur le type déjà coché : la liste complète des modèles se réaffiche (sans clavier iOS).
                      onClick={() => { if (!identityLocked) requestAnimationFrame(() => modelComboRef.current?.open()); }}
                    />
                    {en ? (t === "Droit" ? "Upright" : "Grand") : t}
                  </label>
                ))}
              </div>
              </LockedIdentityTooltip>
            </fieldset>

            <label className={FIELD_LABEL_CLASS}>
              {en ? "Model" : "Modèle"}
              <LockedIdentityTooltip id="model" locked={identityLocked} active={lockedHintActive} seen={lockedHintSeen} onOpenChange={onLockedHintChange}>
              <TypeFirstTooltip active={!identityLocked && !info["type_piano"]} en={en}>
              <SmartCombobox
                ref={modelComboRef}
                value={info["modele"] ?? ""}
                options={modelsFor(info["marque"] ?? "", info["type_piano"])}
                groups={modelGroupsFor(info["marque"] ?? "", info["type_piano"])}
                disabled={identityLocked || !info["marque"]?.trim() || !info["type_piano"]}
                openOnFocus
                keepOpenSelector="[data-keep-model-open]"
                className={`font-normal not-italic placeholder:text-sm placeholder:font-normal placeholder:text-muted-foreground placeholder:italic disabled:!cursor-default ${identityLocked ? "!bg-muted/50 opacity-75" : "!bg-white"}`}
                placeholder={en ? "Type or search a model..." : "Saisissez ou cherchez un modèle..."}
                onTyping={markDirty}
                onCommit={(raw) => {
                  const v = raw.trim() ? canonicalizeModel(info["marque"] ?? "", raw) : raw;
                  updateInfo("modele", v);
                  if (v.trim() && info["marque"]?.trim() && info["type_piano"]) addModel(info["marque"], info["type_piano"], v);
                  const inferred = inferTypeFromModel(info["marque"] ?? "", v);
                  if (inferred) updateInfo("type_piano", inferred);
                }}
              />
              </TypeFirstTooltip>
              </LockedIdentityTooltip>
            </label>

            <div className="text-xs text-muted-foreground sm:col-span-2 md:col-span-4" style={{ marginTop: "12px", paddingTop: "0px", display: "block" }}>
              <span className={FIELD_LABEL_CLASS}>{en ? "Serial number" : "Numéro de série"}</span>{" "}
              <InfoDot className="relative -top-[2px]" label={en ? "Serial number" : "Numéro de série"} openOnHover>
                {en
                  ? "Enter the number from the metallic plate - include letters if any."
                  : "Reportez le numéro du cadre métallique - inclure les lettres si existantes."}
              </InfoDot>
              <div className="mt-1 flex items-end justify-start gap-4">
                <div className="flex items-end gap-2">
                  <label className={`relative min-w-[220px] ${SUB_LABEL_CLASS}`}>
                    {/* Contrôle en cours de frappe, affiché tant que la valeur reste invalide. */}
                    {!liveSerialValid && !isDemoActive() && !demoInk && (
                      <span role="alert" className={`pointer-events-none absolute bottom-full left-0 mb-2 w-[18rem] ${UNIFIED_TOOLTIP_CLASS}`}>
                        {SERIAL_FORMAT_ERROR}
                      </span>
                    )}
                    <span className="block whitespace-nowrap">{en ? "Serial number" : "Numéro de série"}</span>
                    <LockedIdentityTooltip id="serial" locked={identityLocked} active={lockedHintActive} seen={lockedHintSeen} onOpenChange={onLockedHintChange}>
                    <input
                      ref={(el) => {
                        snRef.current["sn_num"] = el;
                      }}
                      value={snDraft ?? `${info["sn_prefix"] ?? ""}${info["sn_num"] ?? ""}${info["sn_suffix"] ?? ""}`}
                      onChange={(e) => {
                        const v = e.target.value.toUpperCase();
                        setSnDraft(v);
                        // Recalcul en direct : toute modification du SN lève le verrou manuel de l'année.
                        const { prefix, num } = parseSerialNumber(v);
                        fabricationTouched.current = false;
                        setYearError(false);
                        const y = datePiano(info["marque"] ?? "", prefix, num);
                        setYearAuto(y !== null);
                        const value = y === null ? "" : String(y);
                        setInfo((p) => (p["fabrication"] === value ? p : { ...p, fabrication: value }));
                      }}
                      onBlur={(e) => commitSerial(e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          fabricationRef.current?.focus();
                        }
                      }}
                      disabled={identityLocked}
                      required
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder={en ? "e.g. J1234567" : "ex : J1234567"}
                      className={`${INPUT_CLASS} text-black max-w-[220px] disabled:border-muted-foreground/30`}
                    />
                    </LockedIdentityTooltip>
                  </label>
                </div>
                <label className={`relative min-w-[120px] ${SUB_LABEL_CLASS}`}>
                  <span className="block whitespace-nowrap">{en ? "Manufacturing date" : "Date fabrication"}</span>
                  <LockedIdentityTooltip id="year" locked={identityLocked} active={lockedHintActive} seen={lockedHintSeen} onOpenChange={onLockedHintChange}>
                  <input
                    ref={fabricationRef}
                    value={info["fabrication"] ?? ""}
                    onChange={(e) => {
                      fabricationTouched.current = true;
                      setYearAuto(false);
                      updateInfo("fabrication", e.target.value);
                    }}
                    // Tablette : 1er appui = liste des années seule (champ en lecture, pas de clavier iOS) ;
                    // nouvel appui sur le champ liste ouverte = saisie manuelle au clavier.
                    readOnly={yearReadOnly}
                    onFocus={() => { if (!identityLocked && !(info["fabrication"] ?? "").trim()) setYearListOpen(true); }}
                    onClick={(e) => {
                      if (identityLocked) return;
                      if (yearListOpen && yearReadOnly) {
                        const el = e.currentTarget;
                        el.readOnly = false;
                        setYearReadOnly(false);
                        el.blur(); el.focus();
                        setYearListOpen(true);
                        return;
                      }
                      setYearListOpen(true);
                    }}
                    onBlur={(e) => {
                      if (!e.currentTarget.readOnly && yearReadOnly) return;
                      setYearListOpen(false);
                      setYearReadOnly(typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
                      // Avertissement seul : aucun verrouillage du curseur.
                      const v = e.currentTarget.value.trim();
                      if (v === "") setYearError(false);
                      else validateYear(v);
                    }}
                    aria-invalid={yearError}
                    disabled={identityLocked}
                    className={`${INPUT_CLASS} text-black max-w-[120px] disabled:border-muted-foreground/30 ${yearError ? "border-destructive" : ""}`}
                  />
                  </LockedIdentityTooltip>
                  {yearListOpen && (
                    <div ref={yearListRef} role="listbox" aria-label={en ? "Years" : "Années"} className="absolute left-0 top-full z-[130] mt-1 max-h-56 w-[120px] overflow-y-auto rounded-md border border-border bg-white py-1 shadow-lg">
                      {Array.from({ length: new Date().getFullYear() - 1700 + 1 }, (_, i) => String(new Date().getFullYear() - i)).map((y) => (
                        <div
                          key={y}
                          role="option"
                          aria-selected={info["fabrication"] === y}
                          data-year={y}
                          data-year-current={info["fabrication"] === y ? "" : undefined}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            fabricationTouched.current = true;
                            setYearAuto(false);
                            updateInfo("fabrication", y);
                            setYearError(false);
                            setYearListOpen(false);
                          }}
                          className={`cursor-pointer px-3 py-1 text-sm ${info["fabrication"] === y ? "bg-[#7149ab] text-white" : "text-foreground hover:bg-muted"}`}
                        >
                          {y}
                        </div>
                      ))}
                    </div>
                  )}
                  <AutoDismissAlert
                    show={yearError}
                    resetKey={info["fabrication"] ?? ""}
                    className="pointer-events-none absolute bottom-full left-0 z-[120] mb-2 w-max rounded-md border border-border bg-card px-3 py-2 text-sm font-medium text-foreground shadow-lg"
                  >
                    {en ? `Complete: Valid date (1700-${new Date().getFullYear()})` : `Complétez : Date valide (1700-${new Date().getFullYear()})`}
                  </AutoDismissAlert>
                </label>
                <div className="flex h-8 items-center gap-1 text-xs italic text-muted-foreground">
                  {yearAuto && info["fabrication"]
                    ? en ? "(Deduced from serial number. Editable.)" : "(Déduit via numéro de série. Ajustable.)"
                    : null}
                </div>

              </div>
            </div>


            <div className="mt-4 flex flex-wrap items-start justify-start gap-6 sm:col-span-2 md:col-span-4">
              <label className={FIELD_LABEL_CLASS}>
                <span className="block">{en ? "Usage intensity" : "Intensité d'usage"}</span>
                <select
                  value={info["usage_level"] ?? ""}
                  onChange={(e) => updateInfo("usage_level", e.target.value)}
                  className={`${INPUT_CLASS} !bg-white !block !w-fit !min-w-0 !max-w-full mt-2 ${info["usage_level"] ? "not-italic" : "!text-muted-foreground !italic"}`}
                >
                  <option value="" className="italic text-muted-foreground">{en ? "— Select —" : "— Sélectionner —"}</option>
                  {USAGE_OPTIONS.map((option) => (
                    <option key={option} value={option} className="not-italic text-foreground">
                      {en ? USAGE_LABELS_EN[option] : USAGE_LABELS_FR[option]}
                    </option>
                  ))}
                </select>
              </label>

              <div className={FIELD_LABEL_CLASS}>
                <span className="block">{en ? "Instrument history" : "Historique instrument"}</span>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {(() => { const hasHistory = antecedentIds.length > 0 || (info[ANTECEDENTS_CUSTOM_KEY] ?? "").length > 2 || (kwActive && (kwDocRef.current?.history_points?.length ?? 0) > 0); return (
                  <button type="button" className="list-chip" title={hasHistory ? undefined : (en ? "Instrument history before KeyWeight" : "Historique de l'instrument avant KeyWeight")} onClick={() => { antecedentsInvitedRef.current = true; setAntecedentsOpen(true); }}>
                    {hasHistory ? (en ? "View / Edit" : "Consulter / Editer") : (en ? "Fill in" : "Renseigner")}
                  </button>); })()}
                </div>
              </div>
              <AntecedentsDialog
                open={antecedentsOpen}
                onOpenChange={setAntecedentsOpen}
                en={en}
                ids={antecedentIds}
                datesRaw={info[ANTECEDENTS_DATES_KEY]}
                customRaw={info[ANTECEDENTS_CUSTOM_KEY]}
                detailsRaw={info[ANTECEDENTS_DETAILS_KEY]}
                points={kwActive ? kwDocRef.current?.history_points ?? [] : []}
                activePointId={kwDocRef.current?.active_point_id}
                onSave={(next, datesRaw, customRaw, detailsRaw) => {
                  updateInfo(ANTECEDENTS_KEY, next.join("|"));
                  updateInfo(ANTECEDENTS_DATES_KEY, datesRaw);
                  updateInfo(ANTECEDENTS_CUSTOM_KEY, customRaw);
                  updateInfo(ANTECEDENTS_DETAILS_KEY, detailsRaw);
                  updateInfo("entretien", maintenanceFromAntecedents(next));
                }}
              />

            </div>



            <label className={`mt-6 ${FIELD_LABEL_CLASS} sm:col-span-2 md:col-span-4 flex items-center gap-3`}>
              <span className="inline-block leading-none">
                {en ? "Remarks" : "Remarques"}
              </span>
              <textarea
                ref={remarquesRef}
                rows={1}
                required={remarquesRequired}
                aria-invalid={remarquesInvalid}
                placeholder={
                  remarquesRequired ? (en ? "⚠️ Please describe the settings or modifications" : "⚠️ Précisez les réglages ou modifications") : undefined
                }
                value={
                  isDemoRemarks(info["remarques"])
                    ? demoRemarksText(lang)
                    : (info["remarques"] ?? "")
                }
                onChange={(e) => {
                  updateInfo("remarques", e.target.value);
                  const el = e.currentTarget;
                  el.style.height = "auto";
                  el.style.height = `${el.scrollHeight}px`;
                }}
                onFocus={(e) => {
                  const el = e.currentTarget;
                  el.style.height = "auto";
                  el.style.height = `${el.scrollHeight}px`;
                }}
                onBlur={(e) => {
                  e.currentTarget.style.height = "";
                }}
                className={`${INPUT_CLASS} !mt-0 h-8 min-h-8 !w-1/2 resize-none overflow-hidden py-1 leading-6 ${
                  remarquesInvalid
                    ? "border-destructive focus:border-destructive focus:ring-destructive"
                    : ""
                }`}
              />
            </label>




            <input
              type="text"
              name={HONEYPOT_NAME}
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className="pointer-events-none absolute -z-10 h-0 w-0 opacity-0"
            />

          </div>
        </Frame></TooltipProvider>
        {/* Sous le cadre : Reset centré, bouton de navigation à droite. */}
        <div className="mt-3 grid w-full grid-cols-[1fr_auto_1fr] items-center gap-4 pl-2 pr-2">
          <div />

          <div className="relative flex items-center justify-center">
            {confirmReset === "info" && (
              <div
                className="fixed inset-0"
                style={{ background: "rgba(0,0,0,0.15)", zIndex: 40 }}
                onClick={() => setConfirmReset(null)}
                role="presentation"
              />
            )}
            {confirmReset === "info" && (
              <div
                className="absolute left-1/2 flex min-w-max -translate-x-1/2 items-center gap-2 !rounded-md !border !border-gray-300 !bg-white px-3 py-2 text-sm font-medium !text-gray-950 !shadow-lg"
                style={{ bottom: "100%", marginBottom: "8px", zIndex: 50 }}
              >
                <span>{en ? "Do you want to erase all entered piano information?" : "Voulez-vous effacer toutes les infos piano saisies ?"}</span>
                <button type="button" className="rounded border border-gray-950/40 px-2 py-0.5 font-bold !text-gray-950" onClick={() => { handleUserReset("info"); }}>Oui</button>
                <button type="button" className="rounded border border-gray-950/40 px-2 py-0.5 font-bold !text-gray-950" onClick={() => setConfirmReset(null)}>Non</button>
              </div>
            )}
            <Button
              variant="outline"
              disabled={!Object.values(info).some((v) => String(v ?? "").trim())}
              type="button"
              onClick={() => setConfirmReset("info")}
              title={en ? "Reset the information sheet only" : "Réinitialiser uniquement la fiche d'informations"}
              className="relative z-10 rounded-md border border-input bg-background px-3 py-1.5 !text-[0.84rem] font-bold text-muted-foreground transition-colors hover:bg-accent"
            >
              Reset
            </Button>
          </div>

          <div className="flex items-center justify-end gap-4">
            {missingFlash && (
              <div
                className="fixed inset-0 z-[99998] flex items-center justify-center p-4"
                style={{ background: "rgba(0,0,0,0.15)" }}
                onClick={() => setMissingFlash(false)}
                role="presentation"
              >
                <div
                  className="w-full max-w-md rounded-lg border border-gray-300 bg-white p-6 shadow-xl"
                  onClick={(event) => event.stopPropagation()}
                  role="dialog"
                  aria-modal="true"
                >
                  <p className="text-sm font-semibold !text-gray-900">
                    {en ? "Complete: " : "Complétez : "}
                    {missingSheetFields.length > 0
                      ? missingSheetFields.join(", ")
                      : en
                        ? "Measurements"
                        : "Pesées"}
                  </p>
                  <div className="mt-4 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setMissingFlash(false)}
                      className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium !text-gray-900 hover:bg-gray-50"
                    >
                      {en ? "Close" : "Fermer"}
                    </button>
                  </div>
                </div>
              </div>
            )}
            <span className="group/wbtn relative inline-block">
            {!missingFlash && !requiredSheetFieldsComplete && (
              <span className="pointer-events-none absolute bottom-full right-0 z-50 mb-2 hidden w-72 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium !text-gray-900 shadow-lg group-hover/wbtn:block">
                {en ? "Complete: " : "Complétez : "}
                {missingSheetFields.length > 0 ? missingSheetFields.join(", ") : en ? "Measurements" : "Pesées"}
              </span>
            )}
            <button
              ref={weighingBtnRef}
              type="button"
              onClick={onValidateWeighing}
              // Toujours activable : noir par défaut, vert dès que la fiche est complète.
              className={`rounded-md border-2 px-4 py-1.5 text-[0.9rem] font-bold !text-black transition-colors ${requiredSheetFieldsComplete ? "!border-green-600 !bg-green-100" : "border-black bg-white hover:bg-gray-100"}`}
            >
              {en ? "Weighing >" : "Pesée >"}
            </button>
            </span>
          </div>
        </div>

      </div>

      )}

      {blockMessage && (
        <div
          className="fixed left-1/2 top-24 w-[min(90vw,32rem)] -translate-x-1/2 rounded-md border border-gray-300 px-4 py-3 text-sm font-medium text-gray-950 shadow-lg"
          style={{ zIndex: 99999, backgroundColor: "#ffffff" }}
        >
          {blockMessage}
        </div>
      )}

      {blockAnchor && (
        <SvgTooltip
          x={blockAnchor.x}
          y={blockAnchor.y}
          text={blockAnchor.text ?? FORM_INCOMPLETE_MESSAGE}
        />
      )}

      {coherenceIndex !== null && coherenceAnchor && (
        <SvgTooltip x={coherenceAnchor.x} y={coherenceAnchor.y} text={COHERENCE_MESSAGE} />
      )}

      {rangeAnchor && (
        <SvgTooltip x={rangeAnchor.x} y={rangeAnchor.y} text={rangeMessage(rangeAnchor.field, en)} />
      )}

      <Frame
        title={
          weighingMode ? (
            <span className="flex min-w-0 items-baseline gap-2 whitespace-nowrap">
              <span className="shrink-0">{en ? "Static touch weight measurements" : "Mesures poids statiques"}</span>
              <span className="shrink-0 text-muted-foreground">-</span>
              <span className="summary-text block min-w-0 flex-1 truncate" title={summaryFull}>{summaryFull}</span>
            </span>
          ) : (
            en ? "Static touch weight measurements" : "Mesures poids statiques"
          )
        }
        // Hors mode pesée (page Infopiano), le cadre n'est PAS retiré du DOM :
        // il est déporté hors écran (jamais `hidden`), de sorte que l'export PDF
        // puisse toujours le rendre et le capturer, quelle que soit la page.
        className={
          weighingMode
            ? "!mt-[25px] pb-4"
            : "mt-8 pb-10 !absolute !-left-[9999px] !top-0 !w-[1100px] !opacity-0 pointer-events-none"
        }

        innerRef={(node) => {
          mesuresRef.current = node;
        }}
      >
        {/* Undo / Redo déplacés dans la barre d'outils centrale du bas. */}

        <div className="mx-auto flex w-full flex-col items-center justify-center">
          {weighingMode && !octaveView && renderSection(1, 44, gridRef1)}
          {weighingMode && !octaveView && renderSection(45, 88, gridRef2)}
        </div>
      </Frame>

      {/* Miroir non responsive exclusivement réservé à la Page 1 et au PNG de
          diagnostic. Il reste peint hors écran et expose toujours les quatre
          lignes d'expertise sous chacun des deux demi-claviers. */}
      {pdfMounted && <div className="absolute -left-[9999px] top-0 pointer-events-none">
        <div className="!w-[1250px] !min-w-[1250px] !max-w-[1250px] overflow-visible bg-white">
          <Frame
            title={en ? "Static touch weight measurements" : "Mesures poids statiques"}
            className="!w-[1250px] !min-w-[1250px] !max-w-[1250px] overflow-visible bg-white pb-4"
            innerRef={(node) => {
              pdfMesuresRef.current = node;
              node?.setAttribute("data-pdf-compact", "");
            }}
          >
            <div className="mx-auto flex w-full flex-col items-center justify-center overflow-visible">
              {renderSection(1, 44, pdfGridRef1, true)}
              {renderSection(45, 88, pdfGridRef2, true)}
            </div>
          </Frame>
        </div>
      </div>}

      {/* Bouton de navigation officiel : placé sous le cadre « Mesures poids
          statiques » (et non plus à l'intérieur), donc jamais capturé au PDF. */}
      {weighingMode && (
        <div className="mt-3 flex w-full flex-wrap items-center justify-between gap-2 pl-2 pr-2">
          {/* Retour à la fiche piano : bordure grise standard. */}
          <button
            type="button"
            data-pdf-hide
            onClick={() => {
              resetTypewriterSecurity();
              setWeighingMode(false);
            }}
            className="rounded-md border border-input bg-background px-4 py-1.5 text-[0.9rem] font-bold !text-black transition-colors hover:bg-accent"

          >
            {en ? "< Edit piano info" : "< Modifier infos piano"}
          </button>

          {/* Barre d'outils d'atelier centrée : touches, reset.
              Undo / Redo sont désormais calés dans le cadre des mesures. */}
          <div className="relative flex items-center gap-2">
            {showModeTip && (
              <span
                role="status"
                className="mode-tip-blink pointer-events-none absolute right-full top-1/2 z-[120] mr-2 -translate-y-1/2 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs font-semibold text-popover-foreground shadow-md"
              >
                {en ? "Adjust weighing mode →" : "Ajustez mode saisie →"}
              </span>
            )}
            <Button
              type="button"
              variant="outline"
              data-pdf-hide
              onClick={() => chooseOctave(true)}
              className="weighing-view-toggle h-auto min-h-8 gap-1 px-3 py-1.5 text-xs font-bold text-foreground"
            >
              <CycleLabel title={en ? "View" : "Vue"} value="Octave" />
            </Button>

            <TooltipProvider delayDuration={50}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    data-pdf-hide
                    aria-pressed={rapidMode}
                    onClick={() => {
                      const next = !rapidMode;
                      setRapidMode(next);
                      setViewFilter("all");
                      // Mode Démo : on coupe l'animation des 88 touches et on
                      // rejoue une démo courte sur les seuls Do / Do#.
                      if (isDemoActive()) {
                        if (next) restartDemoForRapid();
                        else restartDemoForNormal();
                      }
                    }}
                    className="h-auto min-h-8 gap-2 px-3 py-1.5 !text-[0.84rem] font-bold text-muted-foreground"
                  >
                    <CycleLabel title={en ? "Weighing" : "Pesée"} value={rapidMode ? (en ? "Free" : "Libre") : (en ? "C-C#" : "Do-Do#")} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" align="center" className="z-[120] w-[min(29rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] border border-border bg-card p-3 text-left text-foreground shadow-lg">
                  <p>{en ? "Free: weigh at least 2 notes per octave to access the Dashboard." : "Libre : peser au moins 2 notes par octave pour accéder au Bilan."}</p>
                  <p className="mt-2">{en ? "C-C#: weigh every C and C# to access the Dashboard." : "Do-Do# : peser chaque Do et Do# pour accéder au Bilan."}</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>

            <Button
              type="button"
              variant="outline"
              data-pdf-hide
              onClick={() =>
                setViewFilter((current) =>
                  current === "all" ? "white" : current === "white" ? "black" : "all",
                )
              }
              className="h-auto min-h-8 gap-2 px-3 py-1.5 !text-[0.84rem] font-bold text-muted-foreground"
            >
              <CycleLabel title={en ? "Keys" : "Touches"} value={viewFilter === "all" ? (en ? "All" : "Toutes") : viewFilter === "white" ? (en ? "Whites" : "Blanches") : (en ? "Blacks" : "Noires")} />
            </Button>

            <Button
              type="button"
              variant="outline"
              data-pdf-hide
              onClick={() =>
                setWeightFilter((current) => (current === "all" ? "wd" : current === "wd" ? "wa" : "all"))
              }
              className="h-auto min-h-8 gap-2 px-3 py-1.5 !text-[0.84rem] font-bold text-muted-foreground"
            >
              <CycleLabel title={en ? "DW/UW" : "PD/PR"} value={weightFilter === "all" ? (en ? "All" : "Tous") : weightFilter === "wd" ? (en ? "Down" : "Descendants") : (en ? "Up" : "Remontants")} />
            </Button>

            {rows.some((r) => r.wd.trim() || r.wa.trim()) && (
              <Button
                type="button"
                variant="outline"
                data-pdf-hide
                onClick={() => setAlertsOn((v) => !v)}
                className="h-auto min-h-8 gap-2 px-3 py-1.5 !text-[0.84rem] font-bold text-muted-foreground"
              >
                <CycleLabel title={en ? "Alerts" : "Alertes"} value={alertsOn ? (en ? "Yes" : "Oui") : (en ? "No" : "Non")} />
              </Button>
            )}

            <div className="relative flex items-center">
              {confirmReset === "rows" && (
                <div
                  className="fixed inset-0"
                  style={{ background: "rgba(0,0,0,0.15)", zIndex: 40 }}
                  onClick={() => setConfirmReset(null)}
                  role="presentation"
                />
              )}
              {confirmReset === "rows" && (
                <div
                  className="absolute left-1/2 flex min-w-max -translate-x-1/2 items-center gap-2 !rounded-md !border !border-gray-300 !bg-white px-3 py-2 text-sm font-medium !text-gray-950 !shadow-lg"
                  style={{ bottom: "100%", marginBottom: "8px", zIndex: 50 }}
                >
                  <span>{kwUnsavedWarning(en)}{en ? "Do you want to erase all weighing data?" : "Voulez-vous effacer toutes les données de pesées ?"}</span>
                  <button type="button" className="rounded border border-gray-950/40 px-2 py-0.5 font-bold !text-gray-950" onClick={() => { handleUserReset("rows"); }}>Oui</button>
                  <button type="button" className="rounded border border-gray-950/40 px-2 py-0.5 font-bold !text-gray-950" onClick={() => setConfirmReset(null)}>Non</button>
                </div>
              )}
              <span className="group/rst relative inline-block">
                {rows.some((r) => r.wd.trim() || r.wa.trim()) && (
                  <span className="pointer-events-none absolute bottom-full left-1/2 z-[120] mb-2 hidden w-56 -translate-x-1/2 rounded-md border border-gray-300 bg-white px-3 py-2 text-left text-sm font-medium text-gray-950 shadow-lg group-hover/rst:block">
                    {en ? "Erases all current weighings" : "Efface toutes les pesées en cours"}
                  </span>
                )}
                <Button
                  variant="outline"
                  disabled={!rows.some((r) => r.wd.trim() || r.wa.trim())}
                  type="button"
                  data-pdf-hide
                  onClick={() => setConfirmReset("rows")}
                  className="relative z-10 rounded-md border border-input bg-background px-3 py-1.5 !text-[0.84rem] font-bold text-muted-foreground transition-colors hover:bg-accent"
                >
                  Reset
                </Button>
              </span>
            </div>
          </div>


          <span className="group/res relative inline-block">
          {!resultsReady && (
            <span className="pointer-events-none absolute bottom-full right-0 z-[120] mb-2 hidden w-72 rounded-md border border-gray-300 bg-white px-3 py-2 text-left text-sm font-medium text-gray-950 shadow-lg group-hover/res:block group-focus-within/res:block">
              {lockReason()}
            </span>
          )}
          <Button type="button" variant="outline" data-pdf-hide aria-disabled={!resultsReady}
            onClick={() => void handleResultsClick()}
            className={`rounded-md border-2 px-4 py-1.5 text-[0.9rem] font-bold ${resultsReady ? "weighing-results-ready" : "border-input bg-background text-muted-foreground opacity-60"}`}>
            {en ? "Dashboard >" : "Bilan >"}
          </Button>
          </span>
        </div>
      )}


      {/* Conteneur dédié à la capture PDF : hauteur nulle + overflow masqué,
           donc totalement invisible à l'écran (0 px de haut, opacité 0,
           non survolable), mais le DOM reste intact pour html2canvas. Le
           script de capture force temporairement la visibilité de ce cadre
           (`data-pdf-capture-frame`) dans le clone pour éviter une Page 2
           blanche. À l'impression, les utilitaires `print:*` restaurent
           hauteur et opacité. */}
      <div
        aria-hidden="true"
        data-pdf-capture-frame
        className="w-[1024px] max-w-[1024px] h-0 max-h-0 overflow-hidden opacity-0 pointer-events-none bg-white print:h-auto print:max-h-none print:opacity-100"
      >
        <div className="p-4">
        {pdfMounted && (<>
        <div ref={pdfInfoRef} className="bg-white">
          <PdfInfoTable info={pdfInfoData} />

        </div>
      <Frame
        title={
          <>
Moyennes{" "}
            <span
              data-pdf-hide
              className="!print:hidden font-normal"
              style={{ fontFamily: "Arial, sans-serif", fontStyle: "italic", fontSize: "0.7em", color: "#4b5563" }}
            >
              (auto)
            </span>
          </>
        }
        className="!p-3 !pt-4 bg-white"
        innerRef={(node) => {
          moyennesRef.current = node;
        }}
      >
        <span className="!absolute !-top-3.5 !left-1/2 !-translate-x-1/2 !whitespace-nowrap !bg-card !px-2 !text-gray-950 !font-medium" style={{ fontSize: "0.83rem" }}>
          {pdfSummary.main} / {pdfSummary.time} {pdfSummary.count}
        </span>

        <div className="grid grid-cols-4 mt-0.5 !gap-2.5">
          {(
            [
              { key: "wd", label: en ? "Downweight" : "Poids descendant" },
              { key: "wa", label: en ? "Upweight" : "Poids remontant" },
              { key: "friction", label: "Friction" },
              { key: "balance", label: en ? "Balance Weight" : "Poids d'équilibre" },
            ] as const
          ).map(({ key, label }) => (
            <div key={key} className="rounded bg-muted px-2 py-1.5 text-center">
              <div className="!text-[1.1rem] font-bold tracking-wide text-muted-foreground">
                {label}
              </div>
              <div className="mt-1 !text-2xl font-semibold tabular-nums">
                {formatAverageResult(sectionAverages.global[key])}
                {sectionAverages.global[key] !== "—" && (
                  <span className="!text-xs !font-medium"> gr.</span>
                )}
              </div>
              <div className="mt-0.5 flex justify-center gap-2 text-[0.65rem] text-muted-foreground tabular-nums">
                <span>
                  {sectionAverages.first[key]}
                  {sectionAverages.first[key] !== "—" && (
                    <span className="text-muted-foreground"> gr.</span>
                  )}
                </span>
                <span className="text-muted-foreground">/</span>
                <span>
                  {sectionAverages.second[key]}
                  {sectionAverages.second[key] !== "—" && (
                    <span className="text-muted-foreground"> gr.</span>
                  )}
                </span>
              </div>
              <div className="flex justify-center gap-2 text-[0.55rem] text-muted-foreground tabular-nums">
                <span className="!text-xs font-medium">{en ? "Whites" : "Blanches"}</span>
                <span className="invisible">/</span>
                <span className="!text-xs font-medium">{en ? "Blacks" : "Noires"}</span>

              </div>
            </div>
          ))}
        </div>
      </Frame>
        <div ref={pdfChartRef} className="mt-4 bg-white">
          <PdfComparisonChart data={chartData} frictionTarget={profile.frictionTarget} />
        </div>
        {/* Pages 2 et 3 du PDF : les quatre cadres de la page Résultats rendus
             tels quels, en mode Noir & Blanc et courbes séparées (blanches /
             noires), puis capturés un par un via leur attribut data-frame. */}
        <div ref={pdfFramesRef} className="mt-4 w-full bg-white">
          <ComparisonChart
            chartData={webChartData}
            keyFilter="split"
            comparisonLabel=""
            comparisonShort=""
            currentBaseName=""
            autoDomain
            sideMargin={60}
            smoothDefault={!rapidMode}
          />
        </div>
        </>)}

        </div>
      </div>




      <AlertDialog
        open={askUpdate}
        onOpenChange={(open) => {
          setAskUpdate(open);
          if (!open) {
            pendingExport.current = null;
            pendingCompare.current = false;
            pendingResults.current = false;
          }
        }}
      >
        <AlertDialogContent className={RESET_STYLE_BOX}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {en
                ? "Measurements have been modified. What would you like to do?"
                : "Des mesures ont été modifiées. Que souhaitez-vous faire ?"}
            </AlertDialogTitle>
            <AlertDialogDescription className="sr-only">
              {en ? "Update or create a new history record." : "Mettre à jour ou créer un nouvel historique."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-wrap gap-2 sm:justify-end">
            <AlertDialogCancel className={RESET_STYLE_BTN}>{en ? "Cancel" : "Annuler"}</AlertDialogCancel>
            <AlertDialogAction
              autoFocus
              className={`${RESET_STYLE_BTN} border-2 border-gray-950`}
              title={
                en
                  ? "If action regulation changes (excluding tuning) were made, create a new history point instead."
                  : "Si des modifications de régulation mécanique (hors accord) ont été faites, créez plutôt un nouveau point d'historique."
              }
              onClick={() => runHistoryChoice("update")}
            >
              {en ? "Update current history point" : "Actualiser le point d'historique actuel"}
            </AlertDialogAction>
            <AlertDialogAction
              className={RESET_STYLE_BTN}
              onClick={() => runHistoryChoice("insert")}
            >
              {en ? "Create a new history point" : "Créer un nouveau point d'historique"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>

      </AlertDialog>

      {pedalAlert && (
        <div
          data-pedal-alert
          className="fixed w-[min(90vw,22rem)] whitespace-normal break-words rounded border border-gray-300 px-3 py-2 text-xs font-semibold leading-4 text-black shadow-md"
          style={{ zIndex: 99999, backgroundColor: "#ffffff", left: pedalAnchor?.x ?? 16, top: pedalAnchor?.y ?? 120 }}
        >
          <div>{en ? PEDAL_MESSAGE_EN : PEDAL_MESSAGE_FR}</div>
          {/* Case toujours visible, mémorisée pour la session. */}
            <label className="mt-2 flex items-center gap-2 text-xs font-normal">
              <input
                type="checkbox"
                onChange={(e) => {
                  setHidePedalAlert(e.target.checked);
                  try {
                    if (e.target.checked) window.sessionStorage.setItem(PEDAL_HIDE_KEY, "1");
                    else window.sessionStorage.removeItem(PEDAL_HIDE_KEY);
                  } catch {
                    /* stockage indisponible */
                  }
                  // Fermeture immédiate + saut à la case suivante.
                  if (e.target.checked) closePedalAlert();
                }}
              />
              {en ? "Do not show this message again" : "Ne plus afficher ce message"}
            </label>
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              className="rounded border border-gray-950/40 px-2 py-0.5 text-xs font-bold !text-gray-950"
              onClick={closePedalAlert}
            >
              OK
            </button>
          </div>
        </div>
      )}
    </main>
    {weighingMode && octaveView && <TabletWeighingPage layout={octaveChoice ? "octave" : "full"} onFullView={() => chooseOctave(false)} onOctaveView={() => chooseOctave(true)} onPianoInfo={() => setWeighingMode(false)} />}
    </>
  );
}
