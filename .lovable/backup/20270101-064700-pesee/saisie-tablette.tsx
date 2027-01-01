// Pesée Tablette (laboratoire) — agencement paysage pour tablette.
// Page isolée : n'altère pas la page Pesée bureau. Lit et écrit le même
// brouillon local (ptw_draft_rows) via zoom-edit, donc les deux vues restent
// synchronisées. Le dessin réutilise les mêmes classes CSS que le clavier
// bureau, rendu à taille native puis agrandi par homothétie stricte (scale).
import { ClientOnly, createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type React from "react";
import { memo, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, useDeferredValue } from "react";
import { useLang } from "@/data/translations";
import { DRAFT_EDITED_EVENT } from "@/lib/zoom-edit";
import { isDemoActive } from "@/lib/demo-mode";
import { SECURITY_BACKUP_KEY, isKwUpToDate, parseKwDocument, rememberKwDocument, kwSerial, differentSerial } from "@/lib/kw-file";
import { showTopbarAlert, setGateReady, setTopbarState } from "@/lib/topbar-store";
import { getPreferences, usePreferences, octaveNumber } from "@/lib/preferences";
import { weighingReadiness, weighingLockMessage, weighingProblemKeys, OCTAVE_ADVANCE_MS } from "@/lib/weighing-readiness";
import { rememberWeighingCell, readWeighingCell, unlockWeighingAudio, playWeighingSound, playReadyChime } from "@/lib/weighing-feedback";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { WeighingLinePad as LinePad } from "@/components/WeighingLinePad";
import { CycleLabel } from "@/components/CycleLabel";
import { OctaveKeypad as Keypad } from "@/components/OctaveKeypad";
import { AutoDismissAlert } from "@/components/AutoDismissAlert";
import { TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { TouchTooltip as Tooltip } from "@/components/TouchTooltip";

// Règles : moteur de pesée partagé avec la Vue Complète ; messages identiques.
import { useSharedControl } from "@/lib/weighing-controls";
import { isWeighingKeyVisible, nextWeighingCell } from "@/lib/weighing-engine";
import { keypadEntry, keypadErase, cleanWeightEntry, isOutOfRange, isPedalValue, rangeMessage, PEDAL_MESSAGE_FR, PEDAL_MESSAGE_EN, COHERENCE_MESSAGE, COHERENCE_MESSAGE_EN, INCOMPLETE_MESSAGE_FR, INCOMPLETE_MESSAGE_EN } from "@/lib/weighing-engine";
const parseW = (s: string) => {
  const t = s.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

export const Route = createFileRoute("/saisie-tablette")({
  head: () => ({
    meta: [
      { title: "Pesée Tablette — KeyWeight" },
      { name: "description", content: "Saisie des pesées des 88 touches en mode tablette paysage, octave par octave." },
      { property: "og:title", content: "Pesée Tablette — KeyWeight" },
      { property: "og:description", content: "Saisie des pesées des 88 touches en mode tablette paysage, octave par octave." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <ClientOnly><TabletWeighingPage /></ClientOnly>,
});

type Row = { wd: string; wa: string };
const DRAFT_ROWS_KEY = "ptw_draft_rows";
const BLACK_KEYS = new Set([
  2, 5, 7, 10, 12, 14, 17, 19, 22, 24, 26, 29, 31, 34, 36, 38, 41, 43, 46, 48, 50, 53, 55, 58, 60,
  62, 65, 67, 70, 72, 74, 77, 79, 82, 84, 86,
]);
const NATURAL_KEY_BREAKS = new Set([3, 10, 15, 22, 27, 34, 39, 46, 51, 58, 63, 70, 75, 82, 87]);
const C_KEYS = new Set([4, 16, 28, 40, 52, 64, 76, 88]);
/** Mode Rapide (identique au bureau) : index zéro-based des Do et Do#. */
const RAPID_INDEX_SET = new Set<number>([3, 4, 15, 16, 27, 28, 39, 40, 51, 52, 63, 64, 75, 76, 87]);
/** Touches noires tablette : 3/4 de la blanche (confort tactile ; largeur totale inchangée). */
const BLACK_RATIO = 0.74;
/** Largeur native d'une touche blanche (référence bureau ~1280 px). */
const NATIVE_WHITE = 41;
const NATIVE_HEIGHT_REM = 12.6;


/** Octaves : La0–Si1 (1–15), puis Do→Si, la dernière inclut Do8 (76–88). */
const OCTAVES: Array<[number, number]> = [
  [1, 15], [16, 27], [28, 39], [40, 51], [52, 63], [64, 75], [76, 88],
];

const NOTE_FR = ["Do", "Do#", "Ré", "Ré#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"];
const NOTE_EN = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const noteLabel = (k: number, en: boolean) => {
  const pc = (k + 8) % 12;
  const oct = Math.floor((k + 8) / 12);
  return `${(en ? NOTE_EN : NOTE_FR)[pc]}${oct}`;
};

function readRows(): Row[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(DRAFT_ROWS_KEY) ?? "null") as Row[] | null;
    if (Array.isArray(raw) && raw.length === 88 && raw.some((r) => r?.wd || r?.wa)) return raw.map((r) => ({ wd: String(r?.wd ?? ""), wa: String(r?.wa ?? "") }));
  } catch { /* brouillon illisible */ }
  // Filet : brouillon absent, vide ou endommagé → boîte noire si elle contient des pesées.
  try {
    const backup = JSON.parse(window.localStorage.getItem(SECURITY_BACKUP_KEY) ?? "null") as { rows?: Row[] } | null;
    const rows = backup?.rows;
    if (Array.isArray(rows) && rows.length === 88 && rows.some((r) => r?.wd || r?.wa)) return rows.map((r) => ({ wd: String(r?.wd ?? ""), wa: String(r?.wa ?? "") }));
  } catch { /* boîte noire illisible */ }
  return Array.from({ length: 88 }, () => ({ wd: "", wa: "" }));
}

function writeRows(rows: Row[], immediateBackup = false) {
  try {
    const prev = JSON.parse(window.localStorage.getItem(DRAFT_ROWS_KEY) ?? "null") as Array<Record<string, unknown>> | null;
    const merged = rows.map((r, i) => ({ ...(Array.isArray(prev) ? prev[i] ?? {} : {}), wd: r.wd, wa: r.wa }));
    window.localStorage.setItem(DRAFT_ROWS_KEY, JSON.stringify(merged));
    // Copie de secours et notification différées : la frappe n'attend rien.
    if (backupTimer) clearTimeout(backupTimer);
    if (immediateBackup) { backupTimer = null; writeBackup(merged); return; }
    backupTimer = setTimeout(() => { backupTimer = null; writeBackup(merged); }, 0);
  } catch { /* stockage indisponible */ }
}
let backupTimer: ReturnType<typeof setTimeout> | null = null;
function writeBackup(merged: unknown) {
  try {
    let info: unknown = {};
    try {
      const backup = JSON.parse(window.localStorage.getItem(SECURITY_BACKUP_KEY) ?? "null") as { info?: unknown } | null;
      info = JSON.parse(window.localStorage.getItem("ptw_draft_info") ?? "null") ?? backup?.info ?? {};
    } catch { /* garde */ }
    window.localStorage.setItem(SECURITY_BACKUP_KEY, JSON.stringify({ info, rows: merged, savedToFile: false, at: Date.now() }));
    selfDraftWrite = true;
    try { window.dispatchEvent(new CustomEvent(DRAFT_EDITED_EVENT)); } finally { selfDraftWrite = false; }
  } catch { /* stockage indisponible */ }
}
/** Vrai pendant la notification de notre propre écriture : la page ne se recharge pas elle-même. */
let selfDraftWrite = false;

const num = (s: string) => {
  const v = Number(String(s).replace(",", "."));
  return s.trim() !== "" && Number.isFinite(v) ? v : null;
};

/** Même géométrie que useSnappedGrid (bureau), à largeur blanche fixe. */
function geometry(from: number, to: number, v: number) {
  const keys = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const b = 2 * Math.round((v * BLACK_RATIO) / 2);
  let whiteIdx = 0;
  const meta = keys.map((k) => {
    if (BLACK_KEYS.has(k)) {
      const boundary = whiteIdx * v;
      const start = boundary - b / 2;
      return { black: true, boundary, start, end: start + b };
    }
    const i = whiteIdx++;
    return { black: false, boundary: 0, start: i * v, end: (i + 1) * v };
  });
  const cols = meta.map((m, i) => {
    if (m.black) return { start: m.start, end: m.end };
    const prev = meta[i - 1];
    const next = meta[i + 1];
    return { start: prev?.black ? prev.end : m.start, end: next?.black ? next.start : m.end };
  });
  const vars = meta.map((m, i) => {
    const c = cols[i];
    if (!c) return {} as CSSProperties;
    if (m.black) return { "--line-x": `${m.boundary - c.start}px` } as CSSProperties;
    const ws = m.start - c.start;
    return {
      "--shift": `${(m.start + m.end) / 2 - (c.start + c.end) / 2}px`,
      "--wstart": `${ws}px`,
      "--sep": ws < 0 ? "0px" : "var(--hairline, 1px)",
    } as CSSProperties;
  });
  const left = cols[0]?.start ?? 0;
  const width = (cols[cols.length - 1]?.end ?? left) - left;
  return { keys, b, cols, vars, template: cols.map((c) => `${c.end - c.start}px`).join(" "), left, width };
}

/** Mesure la largeur disponible d'un conteneur. */
const cachedWidths = new Map<string, number>();
function useWidth(id: string) {
  const [w, setW] = useState(() => cachedWidths.get(id) ?? 0);
  const roRef = useRef<ResizeObserver | null>(null);
  const ref = useCallback((node: HTMLDivElement | null) => {
    roRef.current?.disconnect();
    roRef.current = null;
    if (!node) return;
    const ro = new ResizeObserver((entries) => { const e = entries[0]; if (e) { const nw = e.contentRect.width; cachedWidths.set(id, nw); setW((prev) => (Math.abs(prev - nw) < 1 ? prev : nw)); } });
    ro.observe(node);
    roRef.current = ro;
    const width = node.clientWidth;
    cachedWidths.set(id, width);
    setW(width);
  }, [id]);
  useEffect(() => () => roRef.current?.disconnect(), []);
  return [ref, w] as const;
}

type KeyGridProps = {
  from: number; to: number; rows: Row[]; editable: boolean; mini?: boolean | undefined;
  active?: { index: number; field: "wd" | "wa" } | null;
  alertKeys?: Set<number>;
  onChange?: ((index: number, field: "wd" | "wa", value: string) => void) | undefined;
  onCommit?: (() => void) | undefined;
  onFocusField?: ((index: number, field: "wd" | "wa") => void) | undefined;
  onBlurField?: ((index: number, field: "wd" | "wa") => void) | undefined;
  onNavigate?: ((e: React.KeyboardEvent<HTMLInputElement>, index: number, field: "wd" | "wa") => void) | undefined;
  isVisible?: (index: number) => boolean;
  weightFilter?: "all" | "wd" | "wa";
  numberFontPx?: number | undefined;
  registerInput?: ((index: number, field: "wd" | "wa", el: HTMLInputElement | null) => void) | undefined;
};

/** One memoized physical key: unrelated weights never rebuild its inputs. */
const TabletKey = memo(function TabletKey({ k, last, row, columnStyle, activeField, alerted, visible, editable, mini, weightFilter, numberFontPx, registerInput, onChange, onCommit, onFocusField, onBlurField, onNavigate }: Omit<KeyGridProps, "from" | "to" | "rows" | "active" | "alertKeys" | "isVisible"> & {
  k: number; last: boolean; row: Row | undefined; columnStyle: CSSProperties | undefined;
  activeField: "wd" | "wa" | null; alerted: boolean; visible: boolean;
}) {
  const index = k - 1;
  const black = BLACK_KEYS.has(k);
  const leftBlack = !black && BLACK_KEYS.has(k - 1);
  const rightBlack = !black && BLACK_KEYS.has(k + 1);
  const shift = leftBlack === rightBlack ? "" : leftBlack ? "shift-left" : "shift-right";
  const showNumber = !mini;
  return (
          <div
            key={k}
            style={columnStyle}
            data-editing={activeField !== null && !mini ? "true" : undefined}
            className={`piano-measure-column ${black ? "is-black" : "is-white"} ${shift} ${NATURAL_KEY_BREAKS.has(k) ? "natural-key-break" : ""} ${last ? "is-last-key" : ""}`}
          >
            <div
              className={`key-number ${C_KEYS.has(k) ? "is-c-key" : ""} ${numberFontPx ? "!font-sans" : ""} ${alerted ? "!text-destructive !font-black" : ""}`}
              style={numberFontPx ? { fontSize: numberFontPx, lineHeight: 1, fontWeight: 500, WebkitTextStroke: 0, whiteSpace: "nowrap" } : undefined}
            >
              {showNumber ? k : "\u00A0"}
            </div>
            <div className="key-body">
              {(["wd", "wa"] as const).map((field) => {
                const isActive = activeField === field;
                const shown = visible && (weightFilter === "all" || weightFilter === field);
                if (!shown) return <div key={field} className={`weight-fields weight-fields-${field}`} />;
                if (mini) {
                  // Mini-map : rectangles de saisie vides, repères visuels des
                  // filtres Touches et PD/PR (jamais de chiffres à cette échelle).
                  return (
                    <div key={field} className={`weight-fields weight-fields-${field}`}>
                      <span className="weight-input tablet-mini-progress" data-filled={Boolean(row?.[field]?.trim())} data-problem={alerted || undefined} />
                    </div>
                  );
                }
                return (
                  <div key={field} data-editing={isActive ? "true" : undefined} className={`weight-fields weight-fields-${field}`}>
                    {editable ? (
                      <input
                        ref={(el) => registerInput?.(index, field, el)}
                        type="text"
                        inputMode="none"
                        autoComplete="off"
                        maxLength={2}
                        aria-label={`${field === "wd" ? "PD" : "PR"} ${k}`}
                        value={row?.[field] ?? ""}
                        onFocus={(e) => { onFocusField?.(index, field); e.currentTarget.select(); }}
                        onClick={(e) => { onFocusField?.(index, field); e.currentTarget.select(); }}
                        onChange={(e) => onChange?.(index, field, cleanWeightEntry(e.target.value))}
                        onBlur={() => { onBlurField?.(index, field); onCommit?.(); }}
                        onKeyDown={(e) => onNavigate?.(e, index, field)}
                        className={`weight-input !font-sans font-semibold !text-black ${alerted ? "!border-2 !border-[#7149ab]" : ""} focus:!border-2 focus:!border-[#7149ab] focus:!ring-0 focus:!outline-none ${isActive ? "!border-2 !border-[#7149ab]" : ""} ${black ? "" : "![background-color:#cbd5e1]"}`}
                        style={black ? { backgroundColor: "#cbd5e1" } : undefined}
                      />
                    ) : (
                      <span
                        className={`weight-input !font-sans font-semibold !text-black ${black ? "" : "![background-color:#cbd5e1]"}`}
                        style={{ backgroundColor: "#cbd5e1", textAlign: "center" }}
                      >
                        {row?.[field] ?? ""}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
  );
});

function KeyGrid({
  from, to, rows, editable, mini = false, active, alertKeys, onChange, onCommit, onFocusField, onBlurField, onNavigate, isVisible, weightFilter = "all", numberFontPx, registerInput,
}: KeyGridProps) {
  const g = useMemo(() => geometry(from, to, NATIVE_WHITE), [from, to]);
  const style = {
    gridTemplateColumns: g.template,
    width: `${g.width}px`,
    "--black-col": `${g.b}px`,
    "--white-col": `${NATIVE_WHITE}px`,
    "--hairline": "1px",
  } as CSSProperties;
  return (
    <div className="piano-grid" style={style}>
      {g.keys.map((k, i) => (
        <TabletKey key={k} k={k} last={k === to} row={rows[k - 1]} columnStyle={g.vars[i]}
          activeField={active?.index === k - 1 ? active.field : null} alerted={alertKeys?.has(k - 1) ?? false}
          visible={!isVisible || isVisible(k - 1)} editable={editable} mini={mini} weightFilter={weightFilter}
          numberFontPx={numberFontPx} registerInput={registerInput} onChange={onChange} onCommit={onCommit}
          onFocusField={onFocusField} onBlurField={onBlurField} onNavigate={onNavigate} />
      ))}
    </div>
  );
}

type HalfProps = React.ComponentProps<typeof KeyGrid> & { sig: string };
/** Demi-clavier de la Vue Complète : redessiné seulement si ses touches, sa case active ou ses filtres changent. */
const FullHalf = memo(
  function FullHalf({ sig: _sig, ...props }: HalfProps) { return <KeyGrid {...props} />; },
  (a, b) => {
    if (a.sig !== b.sig || a.from !== b.from || a.to !== b.to || a.numberFontPx !== b.numberFontPx) return false;
    const inA = (c: typeof a.active) => (c && c.index + 1 >= a.from && c.index + 1 <= a.to ? `${c.index}-${c.field}` : "");
    if (inA(a.active) !== inA(b.active)) return false;
    for (let i = a.from - 1; i < a.to; i++) if (a.rows[i] !== b.rows[i]) return false;
    return true;
  },
);

/** Texte explicatif du bouton Pesée : Libre / Do-Do# (identique bureau). */
function WeighingModeHelp({ en }: { en: boolean }) {
  return (
    <>
      <p>{en ? "Free: weigh at least 2 notes per octave to access the Dashboard." : "Libre : peser au moins 2 notes par octave pour accéder au Bilan."}</p>
      <p className="mt-2">{en ? "C-C#: weigh every C and C# to access the Dashboard." : "Do-Do# : peser chaque Do et Do# pour accéder au Bilan."}</p>
    </>
  );
}

function readInfo(): Record<string, string> {
  try {
    const raw = JSON.parse(window.localStorage.getItem("ptw_draft_info") ?? "null") as Record<string, unknown> | null;
    if (raw && typeof raw === "object") return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, String(v ?? "")]));
  } catch { /* illisible */ }
  return {};
}

export function TabletWeighingPage({ layout = "octave", onFullView, onOctaveView, onPianoInfo }: { layout?: "octave" | "full"; onFullView?: () => void; onOctaveView?: () => void; onPianoInfo?: () => void } = {}) {
  const fullLayout = layout === "full";
  const en = useLang() === "en";
  const navigate = useNavigate();

  const [rows, setRows] = useState<Row[]>(readRows);
  const [info, setInfo] = useState<Record<string, string>>(readInfo);
  const [octave, setOctave] = useState(0);
  const [resetTick, setResetTick] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [pressedArrow, setPressedArrow] = useState<"prev" | "next" | null>(null);
  const [active, setActive] = useState<{ index: number; field: "wd" | "wa" } | null>(null);
  const dirty = useRef(false);
  const importInput = useRef<HTMLInputElement | null>(null);
  /** Équivalent tactile de input.select() : la prochaine frappe remplace la valeur. */
  const replaceNext = useRef(true);
  type Cell = { index: number; field: "wd" | "wa" };
  type Feedback = Cell & { text: string; tick: number; kind: "range" | "mechanical" | "incomplete" | "pedal" | "form" };
  const [alert, setAlertState] = useState<Feedback | null>(null);
  const alertRef = useRef<Feedback | null>(null);
  const setAlert = (value: Feedback | null) => { alertRef.current = value; setAlertState(value); };
  const [alertAnchor, setAlertAnchor] = useState<{ x: number; y: number } | null>(null);
  const alertPanelRef = useRef<HTMLDivElement | null>(null);
  const [focusRequest, setFocusRequest] = useState<(Cell & { token: number }) | null>(null);
  const focusing = useRef(false);
  const pendingCaret = useRef<(Cell & { position: number }) | null>(null);
  const hidePedal = useRef(false);
  const rowsRef = useRef(rows);
  // Synchronisé seulement quand l'état change : un rendu tiers n'écrase pas une frappe en attente.
  const lastRowsState = useRef(rows);
  if (lastRowsState.current !== rows) { lastRowsState.current = rows; rowsRef.current = rows; }

  /** Références DOM des cases : vrai focus + sélection à l'avance automatique,
      y compris lorsque la case suivante se trouve dans une autre octave. */
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const registerInput = useCallback((index: number, field: "wd" | "wa", el: HTMLInputElement | null) => {
    const key = `${index}-${field}`;
    if (el) inputs.current.set(key, el);
    else inputs.current.delete(key);
  }, []);
  const focusCell = useCallback((cell: Cell) => {
    setFocusRequest({ ...cell, token: Date.now() });
  }, []);
  useLayoutEffect(() => {
    if (!focusRequest) return;
    const el = inputs.current.get(`${focusRequest.index}-${focusRequest.field}`);
    if (!el) return;
    // Déjà focalisée par goTo : pas de second focus/select avant peinture.
    if (document.activeElement === el) return;
    focusing.current = true;
    el.focus({ preventScroll: true });
    el.select();
    focusing.current = false;
  }, [focusRequest, octave]);

  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    pendingCaret.current = null;
    if (!caret || replaceNext.current) return;
    const el = inputs.current.get(`${caret.index}-${caret.field}`);
    if (el && document.activeElement === el) el.setSelectionRange(caret.position, caret.position);
  }, [rows]);

  useLayoutEffect(() => {
    if (!alert) { setAlertAnchor(null); return; }
    const place = () => {
      const el = inputs.current.get(`${alert.index}-${alert.field}`);
      const panel = alertPanelRef.current;
      if (!el || !panel) { setAlertAnchor(null); return; }
      const r = el.getBoundingClientRect();
      const width = Math.min(352, window.innerWidth - 16);
      panel.style.width = `${width}px`;
      const height = panel.getBoundingClientRect().height;
      if (!fullLayout) {
        const scope = el.closest("main");
        const blocked = Array.from(scope?.querySelectorAll<HTMLElement>("input.weight-input, .tablet-keypad") ?? [])
          .map((node) => node.getBoundingClientRect())
          .filter((box) => box.width > 0 && box.height > 0 && box.right > 0 && box.left < window.innerWidth);
        const xs = [r.right + 10, r.left - width - 10, 8, window.innerWidth - width - 8, ...blocked.flatMap((box) => [box.left - width - 10, box.right + 10])];
        const ys = [r.top - height - 10, r.bottom + 10, ...blocked.flatMap((box) => [box.bottom + 10, box.top - height - 10]), 8];
        for (const y of ys) {
          if (y < 8 || y + height > window.innerHeight - 8) continue;
          for (const x of xs) {
            if (x < 8 || x + width > window.innerWidth - 8) continue;
            if (blocked.some((box) => x < box.right + 6 && x + width > box.left - 6 && y < box.bottom + 6 && y + height > box.top - 6)) continue;
            setAlertAnchor({ x, y });
            return;
          }
        }
        // A full-width free band above the editors is the bounded fallback.
        const top = Math.min(...blocked.map((box) => box.top), window.innerHeight);
        panel.style.maxHeight = `${Math.max(24, top - 16)}px`;
        setAlertAnchor({ x: 8, y: 8 });
        return;
      }
      const right = r.right + 10;
      const x = right + width <= window.innerWidth - 8 ? right : Math.max(8, r.left - width - 10);
      setAlertAnchor({ x, y: Math.max(8, Math.min(r.top - 4, window.innerHeight - 170)) });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [alert, octave, fullLayout]);
  useEffect(() => {
    if (alert?.kind !== "pedal") return;
    const timer = window.setTimeout(() => setAlert(null), 5000);
    return () => window.clearTimeout(timer);
  }, [alert]);

  useEffect(() => {
    const cell = readWeighingCell();
    if (cell) {
      soundingOctave.current = Math.max(0, OCTAVES.findIndex(([a, b]) => cell.index + 1 >= a && cell.index + 1 <= b));
      setActive(cell);
      setOctave(Math.max(0, OCTAVES.findIndex(([a, b]) => cell.index + 1 >= a && cell.index + 1 <= b)));
      focusCell(cell);
    } else {
      let stored: string | null = null;
      try { stored = window.sessionStorage.getItem("ptw_active_weighing_cell"); } catch { /* indisponible */ }
      if (stored === null) {
        const initial = readRows();
        const rapid = (() => { try { return window.localStorage.getItem("ptw_rapid_mode") === "1"; } catch { return false; } })();
        let first = initial.findIndex((r, i) => (!rapid || RAPID_INDEX_SET.has(i)) && (!r.wd.trim() || !r.wa.trim()));
        if (first < 0) first = rapid ? 3 : 0;
        const field: "wd" | "wa" = initial[first]?.wd.trim() ? "wa" : "wd";
        const c = { index: first, field };
        soundingOctave.current = Math.max(0, OCTAVES.findIndex(([a, b]) => first + 1 >= a && first + 1 <= b));
        setActive(c);
        setOctave(soundingOctave.current);
        focusCell(c);
      }
    }
    setLoaded(true);
    const reload = () => { if (selfDraftWrite) return; if (!dirty.current) setRows(readRows()); setResetTick((t) => t + 1); setInfo(readInfo()); };
    window.addEventListener(DRAFT_EDITED_EVENT, reload);
    window.addEventListener("storage", reload);
    return () => {
      window.removeEventListener(DRAFT_EDITED_EVENT, reload);
      window.removeEventListener("storage", reload);
    };
  }, []);

  // Historique Annuler / Rétablir : une référence par case modifiée. Les pesées ne sont
  // jamais modifiées sur place, donc l'instantané partage les objets inchangés (aucun clone).
  const undoStack = useRef<Row[][]>([]);
  const redoStack = useRef<Row[][]>([]);
  const historyCell = useRef<string | null>(null);
  const onChange = (index: number, field: "wd" | "wa", value: string, deferRender = false) => {
    const cellKey = `${index}-${field}`;
    if (!dirty.current || historyCell.current !== cellKey) {
      historyCell.current = cellKey;
      undoStack.current.push(rowsRef.current);
      if (undoStack.current.length > 200) undoStack.current.shift();
      redoStack.current = [];
    }
    dirty.current = true;
    const next = rowsRef.current.map((r, i) => (i === index ? { ...r, [field]: value } : r));
    rowsRef.current = next;
    // Affichage immédiat du chiffre (0 ms), état React rendu juste après.
    const el = inputs.current.get(`${index}-${field}`);
    if (el && el.value !== value) el.value = value;
    // Pavé, 2ᵉ chiffre : aucun rendu React pendant la frappe ; état rendu au saut.
    if (!deferRender) setRows(next);
    scheduleCommit();
  };
  // Sauvegarde locale : différée hors du fil de frappe lors des sauts de case.
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCommit = () => {
    if (commitTimer.current) { clearTimeout(commitTimer.current); commitTimer.current = null; }
    if (!dirty.current) return;
    writeRows(rowsRef.current, true);
    dirty.current = false;
  };
  const scheduleCommit = () => {
    if (!dirty.current) return;
    if (commitTimer.current) clearTimeout(commitTimer.current);
    commitTimer.current = setTimeout(() => { commitTimer.current = null; if (dirty.current) { writeRows(rowsRef.current); dirty.current = false; } }, 400);
  };
  useEffect(() => {
    const flush = () => {
      if (commitTimer.current) { clearTimeout(commitTimer.current); commitTimer.current = null; }
      if (dirty.current) { writeRows(rowsRef.current, true); dirty.current = false; }
    };
    const visibility = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    window.addEventListener("piano-flush-draft", flush);
    document.addEventListener("visibilitychange", visibility);
    return () => { flush(); window.removeEventListener("piano-flush-draft", flush); window.removeEventListener("pagehide", flush); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  // Même commande Fichier et même parseur .kw que le bureau ; pas de détour
  // par une autre page, ni reconstruction du carnet/historique importé.
  useEffect(() => {
    const openImport = () => {
      const currentInfo = readInfo();
      const hasWork = rowsRef.current.some((r) => r.wd || r.wa) || Boolean(currentInfo["marque"] || currentInfo["modele"]);
      if (hasWork && !window.confirm(en ? "Importing a piano will replace the current data. Continue?" : "Importer un piano remplacera les données en cours. Continuer ?")) return;
      importInput.current?.click();
    };
    window.addEventListener("piano-import-csv", openImport);
    return () => window.removeEventListener("piano-import-csv", openImport);
  }, [en]);
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const doc = parseKwDocument(await file.text());
      if (!doc) { showTopbarAlert("import", en ? "⚠️ Invalid .kw file." : "⚠️ Fichier .kw invalide."); return; }
      const currentSerial = kwSerial(readInfo());
      const incomingSerial = kwSerial(doc.info);
      if (differentSerial(currentSerial, incomingSerial) && !window.confirm(en
        ? `The file's serial number (${incomingSerial}) differs from the current piano (${currentSerial}). Replace the current data?`
        : `Le n° de série du fichier (${incomingSerial}) diffère du piano en cours (${currentSerial}). Remplacer les données en cours ?`)) return;
      cancelOctaveDelay();
      const loaded = doc.rows.map((r) => ({ ...r }));
      window.localStorage.setItem("ptw_draft_info", JSON.stringify(doc.info));
      window.localStorage.setItem(DRAFT_ROWS_KEY, JSON.stringify(loaded));
      window.localStorage.setItem(SECURITY_BACKUP_KEY, JSON.stringify({ info: doc.info, rows: loaded, savedToFile: true, at: Date.now() }));
      rememberKwDocument(doc);
      dirty.current = false;
      rowsRef.current = loaded;
      setRows(loaded); setResetTick((t) => t + 1);
      setInfo({ ...doc.info });
      undoStack.current = [];
      redoStack.current = [];
      setActive(null);
      setFocusRequest(null);
      setAlert(null);
      setConfirmReset(false);
      setOctave(0);
      window.dispatchEvent(new CustomEvent(DRAFT_EDITED_EVENT));
    } catch {
      showTopbarAlert("import", en ? "⚠️ Unable to load the file. Current data could not be replaced." : "⚠️ Chargement impossible. Les données en cours n’ont pas pu être remplacées.");
    }
  };
  const openDesktop = (weighing: boolean) => {
    cancelOctaveDelay();
    onCommit();
    try { window.sessionStorage.setItem("ptw_weighing_mode", weighing ? "1" : "0"); } catch { /* stockage indisponible */ }
    rememberWeighingCell(active);
    if (weighing && onFullView) { onFullView(); return; }
    if (!weighing && onPianoInfo) { onPianoInfo(); return; }
    void navigate({ to: "/saisie" });
  };
  const applySnapshot = (snap: Row[]) => {
    rowsRef.current = snap;
    setRows(snap); setResetTick((t) => t + 1);
    writeRows(snap);
    dirty.current = false;
  };
  const undo = () => {
    onCommit();
    const snap = undoStack.current.pop();
    if (!snap) return;
    redoStack.current.push(rowsRef.current);
    applySnapshot(snap);
  };
  const redo = () => {
    const snap = redoStack.current.pop();
    if (!snap) return;
    undoStack.current.push(rowsRef.current);
    applySnapshot(snap);
  };

  // Commandes identiques au bureau : Mode, Touches, PD/PR, Effacer.
  const [rapidMode, setRapidMode] = useState(() => { try { return window.localStorage.getItem("ptw_rapid_mode") === "1"; } catch { return false; } });
  const toggleRapid = () => {
    setRapidMode((v) => {
      try { window.localStorage.setItem("ptw_rapid_mode", v ? "0" : "1"); } catch { /* indisponible */ }
      queueMicrotask(() => window.dispatchEvent(new CustomEvent(DRAFT_EDITED_EVENT)));
      return !v;
    });
  };
  // Touches, PD/PR et Alertes : mêmes états que la Vue Complète (partagés pour la session).
  const [viewFilter, setViewFilter] = useSharedControl<"all" | "white" | "black">("ptw_ctrl_view_filter", "all");
  const [weightFilter, setWeightFilter] = useSharedControl<"all" | "wd" | "wa">("ptw_ctrl_weight_filter", "all");
  const [confirmReset, setConfirmReset] = useState(false);
  const [alertsOn, setAlertsOn] = useSharedControl("ptw_ctrl_alerts", false);
  // Résumé en basse priorité : jamais dans le fil synchrone de la frappe.
  const deferredRows = useDeferredValue(rows);
  // Alertes de voisinage supprimées à la demande de Ben ; aucun calcul de remplacement.
  // Repérage violet : seulement après un clic Bilan refusé, mêmes règles que weighingReadiness.
  const [showProblems, setShowProblems] = useState(false);
  const alertKeys = useMemo(() => (showProblems ? weighingProblemKeys(deferredRows) : new Set<number>()), [showProblems, deferredRows]);
  // ON à chaque ouverture, indépendamment du type d'écran et des anciens choix.
  const [showKeypad, setShowKeypad] = useState(true);
  void setShowKeypad;
  // Règle de navigation commune aux deux vues (weighing-engine).
  const isVisible = (index: number) => isWeighingKeyVisible(index, { rapid: rapidMode, viewFilter, rapidSet: RAPID_INDEX_SET, blackKeys: BLACK_KEYS });
  // Mini-carte : redessinée uniquement au changement d'octave (ou filtre / import / reset).
  const histTickForMini = resetTick;
  const hasData = rows.some((r) => r.wd.trim() || r.wa.trim());
  // Mini-carte : redessinée seulement quand une case passe vide/remplie ou qu'un filtre change.
  const miniGrid = useMemo(
    () => <KeyGrid from={1} to={88} rows={rowsRef.current} editable={false} mini isVisible={isVisible} weightFilter={weightFilter} alertKeys={alertKeys} />,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [octave, viewFilter, rapidMode, weightFilter, histTickForMini, alertKeys],
  );
  const doResetOctave = () => {
    undoStack.current.push(rowsRef.current);
    redoStack.current = [];
    const [a, b] = OCTAVES[octave]!;
    applySnapshot(rowsRef.current.map((r, i) => (i + 1 >= a && i + 1 <= b ? { wd: "", wa: "" } : r)));
    setConfirmReset(false);
    goTo({ index: a - 1, field: "wd" });
  };
  const doReset = () => {
    undoStack.current.push(rowsRef.current);
    redoStack.current = [];
    applySnapshot(Array.from({ length: 88 }, () => ({ wd: "", wa: "" })));
    setConfirmReset(false);
    // Reset : curseur sur la 1ʳᵉ note prête (La 0 en Libre, Do 1 en Do/Do#), champ PD.
    goTo({ index: rapidMode ? 3 : 0, field: "wd" });
  };

  // Écouteur Ctrl+Z / Ctrl+Y posé une seule fois ; il lit toujours les fonctions à jour.
  const undoRedoRef = useRef({ undo, redo });
  undoRedoRef.current = { undo, redo };
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key.toLowerCase() !== "z" && e.key.toLowerCase() !== "y") return;
      e.preventDefault(); e.stopPropagation(); cancelOctaveDelay(); setAlert(null);
      if (e.shiftKey || e.key.toLowerCase() === "y") undoRedoRef.current.redo(); else undoRedoRef.current.undo();
    };
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, []);
  const soundingOctave = useRef(octave);
  const soundBaselineReady = useRef(false);
  const weightSoundArmed = useRef(false);
  useEffect(() => {
    if (!loaded) return;
    if (soundBaselineReady.current && soundingOctave.current !== octave) playWeighingSound("octave");
    soundBaselineReady.current = true;
    soundingOctave.current = octave;
  }, [octave, loaded]);

  // Flèches clavier ← / → (hors saisie) pour changer d'octave.
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "ArrowLeft") setOctave((o) => Math.max(0, o - 1));
      if (e.key === "ArrowRight") setOctave((o) => Math.min(OCTAVES.length - 1, o + 1));
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, []);

  // Titre identique à la Pesée bureau.
  const summaryLine = useMemo(() => {
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    const year = info["fabrication"]?.trim() || "—";
    const serial = `${info["sn_prefix"] ?? ""}${info["sn_num"] ?? ""}${info["sn_suffix"] ?? ""}`;
    let white = 0; let black = 0;
    deferredRows.forEach((r, i) => {
      if (r.wd.trim() === "" && r.wa.trim() === "") return;
      if (BLACK_KEYS.has(i + 1)) black++; else white++;
    });
    const v = (s: string | undefined) => (s ?? "").trim() || "—";
    return `${v(info["marque"])}\u00A0\u00A0${v(info["modele"])} - ${year} - SN ${serial || "—"} - ${en ? "Measurement" : "Mesure"} ${p(now.getDate())}-${p(now.getMonth() + 1)}-${now.getFullYear()} - ${p(now.getHours())}:${p(now.getMinutes())} - ${white} ${en ? "Whites" : "Blanches"} / ${black} ${en ? "Blacks" : "Noires"}`;
  }, [info, deferredRows, en]);

  const { octaveBase } = usePreferences();
  const [from, to] = OCTAVES[octave] ?? [1, 15];
  const full = useMemo(() => geometry(1, 88, NATIVE_WHITE), []);
  const nativeH = NATIVE_HEIGHT_REM * 16;

  // Mini-map : homothétie sur toute la largeur.
  const [miniWidthRef, miniW] = useWidth("mini");
  const miniNode = useRef<HTMLDivElement | null>(null);
  const miniRef = useCallback((node: HTMLDivElement | null) => { miniNode.current = node; miniWidthRef(node); }, [miniWidthRef]);
  const miniScale = miniW > 0 ? miniW / full.width : 0.4;
  const seg = geometry(from, to, NATIVE_WHITE);
  const segOffset = (full.cols[from - 1]?.start ?? 0) - full.left;

  // Glisser du viseur : suit le pointeur, l'octave bascule au relâchement.
  const [dragLeft, setDragLeft] = useState<number | null>(null);
  const dragging = useRef(false);
  const octCenters = useMemo(() => OCTAVES.map(([a, b]) => {
    const s = (full.cols[a - 1]?.start ?? 0) - full.left;
    const e = (full.cols[b - 1]?.end ?? 0) - full.left;
    return (s + e) / 2;
  }), [full]);
  const localX = (e: { clientX: number; currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    return (e.clientX - r.left) / miniScale;
  };
  // Glisser tactile natif (WebKit iOS 15 préempte parfois pointermove pour le défilement).
  const onMiniTouch = (e: React.TouchEvent<HTMLDivElement>, start: boolean) => {
    const t = e.touches[0]; if (!t) return;
    const x = localX({ clientX: t.clientX, currentTarget: e.currentTarget });
    if (start) { dragging.current = true; unlockWeighingAudio(); cancelOctaveDelay(); }
    if (!dragging.current) return;
    setDragLeft(Math.max(0, Math.min(full.width - seg.width, x - seg.width / 2)));
    setOctave(nearestOctave(x));
  };
  const nearestOctave = (x: number) => {
    let best = 0;
    octCenters.forEach((c, i) => { if (Math.abs(c - x) < Math.abs((octCenters[best] ?? 0) - x)) best = i; });
    return best;
  };
  const onMiniDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* WebKit ancien */ }
    unlockWeighingAudio();
    cancelOctaveDelay();
    setOctave(nearestOctave(localX(e)));
    setDragLeft(localX(e) - seg.width / 2);
  };
  const onMiniMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const x = Math.max(0, Math.min(full.width - seg.width, localX(e) - seg.width / 2));
    setDragLeft(x);
    setOctave(nearestOctave(localX(e)));
  };
  const onMiniUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    setOctave(nearestOctave(localX(e)));
    setDragLeft(null);
  };
  const viewLeft = dragLeft ?? segOffset;
  // Molette souris sur la mini-carte : le rectangle gris passe d'octave en octave.
  const wheelAcc = useRef(0);
  useEffect(() => {
    const el = miniNode.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      wheelAcc.current += Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(wheelAcc.current) < 40) return;
      const dir = wheelAcc.current > 0 ? 1 : -1;
      wheelAcc.current = 0;
      cancelOctaveDelay();
      setOctave((o) => Math.max(0, Math.min(OCTAVES.length - 1, o + dir)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  // Octave : un seul facteur pour toutes les octaves (basé sur la plus large).
  // Mesure de la rangée entière (largeur fixe) : le pavé, dont la largeur dépend
  // de l'échelle, n'est plus mesuré en boucle avec le clavier (fin de l'oscillation).
  const [rowRef, rowW] = useWidth("octave");
  const widest = useMemo(() => Math.max(...OCTAVES.map(([a, b]) => geometry(a, b, NATIVE_WHITE).width)), []);
  // Largeur fixe des libellés : aucune mesure en boucle (le texte dépend de l'échelle).
  const labelsW = 40;
  const octaveNumberW = 76;
  const rowAvail = rowW - 40 - octaveNumberW; // marge droite pr-10 de la rangée
  const rawScale = showKeypad
    ? (rowAvail - 1.5 - labelsW - 68) / (widest + 0.75 * nativeH)
    : (rowAvail - labelsW - 68) / widest;
  const octScale = rowW > 0 ? Math.round(Math.min(Math.max(0.55, rawScale), 3) * 1000) / 1000 : 1;

  // Swipe horizontal sur l'octave.
  const touchX = useRef<number | null>(null);

  const label = (k: "wd" | "wa") => (k === "wd" ? (en ? "DW" : "PD") : (en ? "UW" : "PR"));

  const canEnterWeights = ["marque", "modele", "sn_num", "type_piano", "fabrication", "usage_level"].every((k) => info[k]?.trim());
  const cleanWeight = cleanWeightEntry;
  const outOfRange = isOutOfRange;
  const nextCell = (index: number, field: Cell["field"], direction: 1 | -1 = 1): Cell | null => {
    return nextWeighingCell(index, field, direction, weightFilter, { rapid: rapidMode, viewFilter, rapidSet: RAPID_INDEX_SET, blackKeys: BLACK_KEYS });
  };
  const goTo = (cell: Cell | null) => {
    if (!cell) return;
    replaceNext.current = true;
    rememberWeighingCell(cell);
    setActive(cell);
    const o = OCTAVES.findIndex(([a, b]) => cell.index + 1 >= a && cell.index + 1 <= b);
    if (o >= 0) setOctave(o);
    // Saut instantané quand la case est déjà affichée ; sinon après rendu (autre octave).
    const el = inputs.current.get(`${cell.index}-${cell.field}`);
    if (el && document.activeElement !== el) {
      focusing.current = true;
      el.focus({ preventScroll: true });
      el.select();
      focusing.current = false;
    }
    focusCell(cell);
  };
  const showFeedback = (cell: Cell, text: string, kind: Feedback["kind"], select = true) => {
    setAlert({ ...cell, text, kind, tick: Date.now() });
    if (select) { replaceNext.current = true; focusCell(cell); }
  };
  const pairProblem = (index: number, leaving = false): { field: Cell["field"]; text: string; kind: Feedback["kind"] } | null => {
    const row = rowsRef.current[index];
    if (!row) return null;
    const wd = parseW(row.wd); const wa = parseW(row.wa);
    if (wd !== null && wa !== null && wd <= wa) return { field: "wa", text: en ? COHERENCE_MESSAGE_EN : COHERENCE_MESSAGE, kind: "mechanical" };
    for (const field of ["wd", "wa"] as const) {
      const value = parseW(row[field]);
      if (value !== null && outOfRange(field, value) && (leaving || cleanWeight(row[field]).length === 2)) return { field, text: rangeMessage(field, en), kind: "range" };
    }
    if (leaving && weightFilter === "all" && (row.wd || row.wa) && (cleanWeight(row.wd).length !== 2 || cleanWeight(row.wa).length !== 2)) return {
      field: cleanWeight(row.wd).length !== 2 ? "wd" : "wa",
      text: en ? INCOMPLETE_MESSAGE_EN : INCOMPLETE_MESSAGE_FR,
      kind: "incomplete",
    };
    return null;
  };
  const readiness = useMemo(() => weighingReadiness(deferredRows, rapidMode), [deferredRows, rapidMode]);
  const resultsReady = readiness.ready && canEnterWeights;
  const lockReason = !canEnterWeights
    ? en ? "Complete the piano information first." : "Complétez d’abord les informations du piano."
    : weighingLockMessage(readiness.issue, rapidMode, en);
  useEffect(() => {
    setGateReady(resultsReady);
    setTopbarState({ measuresReady: resultsReady, weighingMode: true, serialFilled: Boolean(info["sn_num"]?.trim()) });
  }, [resultsReady, info]);
  const readyChimeRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!loaded) return;
    if (weightSoundArmed.current && readyChimeRef.current === false && resultsReady) { playReadyChime(); weightSoundArmed.current = false; }
    readyChimeRef.current = resultsReady;
  }, [resultsReady, loaded]);
  const formGuard = (cell: Cell) => {
    if (canEnterWeights) return true;
    showFeedback(cell, en ? "⚠️ First complete Brand, Piano type, Model, Serial number, Manufacturing date and Usage intensity." : "⚠️ Complétez d'abord Marque, Type de piano, Modèle, N° de série, Date fabrication et Intensité d'usage.", "form", false);
    return false;
  };
  const navigateCell = (origin: Cell, target: Cell | null, automatic = false) => {
    if (!target) return;
    const value = parseW(rowsRef.current[origin.index]?.[origin.field] ?? "");
    if (alertRef.current?.kind === "pedal" && alertRef.current.index === origin.index && alertRef.current.field === origin.field) { focusCell(origin); return; }
    if (value !== null && outOfRange(origin.field, value)) { showFeedback(origin, rangeMessage(origin.field, en), "range"); return; }
    const problem = pairProblem(origin.index, target.index !== origin.index);
    if (target.index !== origin.index && problem) { showFeedback({ index: origin.index, field: problem.field }, problem.text, problem.kind); goTo({ index: origin.index, field: problem.field }); return; }
    goTo(target);
    scheduleCommit();
    if (automatic && origin.index !== target.index) playWeighingSound("key");
  };
  const octaveDelay = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelOctaveDelay = () => { if (octaveDelay.current) { clearTimeout(octaveDelay.current); octaveDelay.current = null; } };
  useEffect(() => cancelOctaveDelay, []);
  const validateAndAdvance = (index: number, field: Cell["field"], v: string) => {
    const cell = { index, field };
    setAlert(null);
    if (v.length < 2) return;
    const problem = pairProblem(index);
    if (problem?.kind === "mechanical") { showFeedback(cell, problem.text, problem.kind); return; }
    const value = parseW(v);
    if (value !== null && outOfRange(field, value)) { showFeedback(cell, rangeMessage(field, en), "range"); return; }
    let suppressed = hidePedal.current;
    try { suppressed ||= window.sessionStorage.getItem("ptw_hide_pedal_alert") === "1"; } catch { /* indisponible */ }
    if (isPedalValue(field, value) && !suppressed) {
      showFeedback(cell, en ? PEDAL_MESSAGE_EN : PEDAL_MESSAGE_FR, "pedal");
      scheduleCommit(); return;
    }
    if (!getPreferences().autoAdvance || problem) return;
    if (!fullLayout && canEnterWeights && weighingReadiness(rowsRef.current, rapidMode).ready) {
      cancelOctaveDelay(); scheduleCommit(); return;
    }
    const target = nextCell(index, field);
    const octOf = (i: number) => OCTAVES.findIndex(([a, b]) => i + 1 >= a && i + 1 <= b);
    if (!fullLayout && target && octOf(target.index) !== octOf(index)) {
      // Dernière case : 0,5 s de relecture avant le saut automatique.
      scheduleCommit();
      if (octaveDelay.current) clearTimeout(octaveDelay.current);
      octaveDelay.current = setTimeout(() => {
        octaveDelay.current = null;
        // Simule l'enfoncement de la flèche correspondant au saut automatique.
        const dir = octOf(target.index) > octOf(index) ? "next" : "prev";
        setPressedArrow(dir); setTimeout(() => setPressedArrow((p) => (p === dir ? null : p)), 200);
        navigateCell(cell, target, true);
      }, OCTAVE_ADVANCE_MS);
      return;
    }
    navigateCell(cell, target, true);
  };
  // Un seul chemin pour saisie physique et pavé : nettoyage, contrôles, avance.
  const firstDigitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelFirstDigitRender = () => { if (firstDigitTimer.current) { clearTimeout(firstDigitTimer.current); firstDigitTimer.current = null; } };
  const flushFirstDigitRender = () => { if (firstDigitTimer.current) { cancelFirstDigitRender(); setRows(rowsRef.current); } };
  const scheduleFirstDigitRender = () => { cancelFirstDigitRender(); firstDigitTimer.current = setTimeout(() => { firstDigitTimer.current = null; setRows(rowsRef.current); }, 600); };
  useEffect(() => cancelFirstDigitRender, []);
  const advanceFrame = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelAdvance = () => { if (advanceFrame.current !== null) { clearTimeout(advanceFrame.current); advanceFrame.current = null; setRows(rowsRef.current); } };
  useEffect(() => {
    const discardDemo = () => {
      cancelOctaveDelay();
      cancelFirstDigitRender();
      if (advanceFrame.current !== null) { clearTimeout(advanceFrame.current); advanceFrame.current = null; }
      if (commitTimer.current !== null) { clearTimeout(commitTimer.current); commitTimer.current = null; }
      if (backupTimer !== null) { clearTimeout(backupTimer); backupTimer = null; }
      dirty.current = false;
      rowsRef.current = Array.from({ length: 88 }, () => ({ wd: "", wa: "" }));
    };
    window.addEventListener("ptw-demo-clearing", discardDemo);
    return () => window.removeEventListener("ptw-demo-clearing", discardDemo);
  }, []);
  const onTyped = (index: number, field: Cell["field"], value: string, fromPad = false) => {
    unlockWeighingAudio();
    cancelOctaveDelay();
    if (!formGuard({ index, field })) return;
    weightSoundArmed.current = true;
    const cleaned = cleanWeight(value);
    replaceNext.current = false;
    pendingCaret.current = { index, field, position: cleaned.length };
    cancelAdvance();
    const deferRender = fromPad && cleaned.length >= 1;
    onChange(index, field, cleaned, deferRender);
    if (cleaned.length < 2) {
      // 1er chiffre : champ natif seul ; aucun rendu React tant que la saisie continue.
      if (deferRender) { scheduleFirstDigitRender(); if (alertRef.current) setAlert(null); return; }
      validateAndAdvance(index, field, cleaned); return;
    }
    cancelFirstDigitRender();
    playWeighingSound("crystal");
    // 2ᵉ chiffre : seul le champ natif change ; 120 ms visibles, puis rendu, contrôles et saut.
    advanceFrame.current = setTimeout(() => {
      advanceFrame.current = null;
      if (deferRender) setRows(rowsRef.current);
      validateAndAdvance(index, field, cleaned);
    }, 120);
  };
  const onKey = (k: string) => {
    cancelOctaveDelay();
    if (k === "UNDO" || k === "REDO") { cancelAdvance(); flushFirstDigitRender(); }
    if (k === "UNDO") { setAlert(null); undo(); return; }
    if (k === "REDO") { setAlert(null); redo(); return; }
    if (!active) return;
    const cur = rowsRef.current[active.index]?.[active.field] ?? "";
    if (k === "ERASE") { onTyped(active.index, active.field, keypadErase(cur), true); return; }
    if (k === "NEXT") { cancelAdvance(); flushFirstDigitRender(); navigateCell(active, nextCell(active.index, active.field)); return; }
    if (!/^\d$/.test(k)) return;
    const v = keypadEntry(cur, k, replaceNext.current);
    onTyped(active.index, active.field, v, true);
  };
  const onFocusField = (index: number, field: Cell["field"]) => {
    const cell = { index, field };
    flushFirstDigitRender();
    cancelOctaveDelay();
    unlockWeighingAudio();
    rememberWeighingCell(cell);
    if (!focusing.current && active && active.index !== index) {
      const pedal = alertRef.current;
      if (pedal?.kind === "pedal" && pedal.index === active.index) { goTo(active); return; }
      const problem = pairProblem(active.index, true);
      if (problem) { const target = { index: active.index, field: problem.field }; showFeedback(target, problem.text, problem.kind); goTo(target); return; }
    }
    replaceNext.current = true;
    setActive(cell);
    if (!formGuard(cell)) return;
    if (!focusing.current) setAlert(null);
  };
  const onBlurField = (index: number, field: Cell["field"]) => {
    if (focusing.current || !canEnterWeights) return;
    const value = parseW(rowsRef.current[index]?.[field] ?? "");
    if (value !== null && outOfRange(field, value)) { showFeedback({ index, field }, rangeMessage(field, en), "range"); return; }
    // Vérifier la sortie après le changement réel de focus, sans temporisation.
    queueMicrotask(() => {
      // Le pavé tactile prend le focus : seule une AUTRE case de pesée signifie une sortie de touche.
      const focused = document.activeElement;
      const onOtherCell = focused instanceof HTMLInputElement && focused.classList.contains("weight-input");
      const samePair = !onOtherCell || (["wd", "wa"] as const).some((f) => inputs.current.get(`${index}-${f}`) === focused);
      const problem = pairProblem(index, !samePair);
      if (problem && !samePair) { const cell = { index, field: problem.field }; showFeedback(cell, problem.text, problem.kind); goTo(cell); }
    });
  };
  const onNavigate = (e: React.KeyboardEvent<HTMLInputElement>, index: number, field: Cell["field"]) => {
    if (e.key === "Escape") { e.preventDefault(); clearSelection(); return; }
    if (!formGuard({ index, field })) { e.preventDefault(); return; }
    if (/^\d$/.test(e.key) && replaceNext.current && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); onTyped(index, field, e.key); return; }
    if (!["Tab", "Enter", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    if (e.repeat) return;
    const origin = { index, field };
    if (e.altKey && e.key === "Tab") {
      const keys = [...(viewFilter === "black" && !rapidMode ? new Set([...C_KEYS].map((k) => k + 1).filter((k) => k <= 88)) : C_KEYS)];
      const next = keys.find((k) => k > index + 1 && isVisible(k - 1));
      if (next !== undefined) navigateCell(origin, { index: next - 1, field: weightFilter === "wa" ? "wa" : "wd" });
      return;
    }
    if (pairProblem(index) && ["Tab", "Enter", "ArrowUp", "ArrowDown"].includes(e.key) && weightFilter === "all") {
      navigateCell(origin, { index, field: field === "wd" ? "wa" : "wd" }); return;
    }
    const direction = e.key === "ArrowLeft" || e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey) ? -1 : 1;
    navigateCell(origin, nextCell(index, field, direction));
  };
  const closePedal = () => {
    const origin = alertRef.current;
    setAlert(null);
    if (origin) { onCommit(); goTo(nextCell(origin.index, origin.field)); }
  };
  const clearSelection = () => {
    cancelOctaveDelay();
    focusing.current = true;
    if (document.activeElement instanceof HTMLInputElement && document.activeElement.classList.contains("weight-input")) document.activeElement.blur();
    focusing.current = false;
    setActive(null); setFocusRequest(null); pendingCaret.current = null;
    rememberWeighingCell(null); setAlert(null); onCommit();
  };
  const clearSelectionRef = useRef(clearSelection);
  clearSelectionRef.current = clearSelection;
  useEffect(() => {
    const clearSelection = () => clearSelectionRef.current();
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); clearSelection(); } };
    const outside = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(".weight-input, .tablet-keypad, .weighing-view-toggle, .tablet-commands, .tablet-mini-map, [role=alert], [role=dialog], [role=alertdialog]")) return;
      clearSelection();
    };
    document.addEventListener("keydown", escape, true);
    document.addEventListener("pointerdown", outside, true);
    return () => { document.removeEventListener("keydown", escape, true); document.removeEventListener("pointerdown", outside, true); };
  }, []);
  // Vue Complète : gestionnaires stables lisant toujours l'état courant (demi-claviers mémorisés).
  const liveHandlers = useRef({ onTyped, onCommit: scheduleCommit, onFocusField, onBlurField, onNavigate, isVisible });
  liveHandlers.current = { onTyped, onCommit: scheduleCommit, onFocusField, onBlurField, onNavigate, isVisible };
  const stable = useMemo(() => ({
    onTyped: (i: number, f: Cell["field"], v: string) => liveHandlers.current.onTyped(i, f, v),
    onCommit: () => liveHandlers.current.onCommit(),
    onFocusField: (i: number, f: Cell["field"]) => liveHandlers.current.onFocusField(i, f),
    onBlurField: (i: number, f: Cell["field"]) => liveHandlers.current.onBlurField(i, f),
    onNavigate: (e: React.KeyboardEvent<HTMLInputElement>, i: number, f: Cell["field"]) => liveHandlers.current.onNavigate(e, i, f),
    isVisible: (i: number) => liveHandlers.current.isVisible(i),
  }), []);
  const fullGeo = useMemo(() => [geometry(1, 44, NATIVE_WHITE), geometry(45, 88, NATIVE_WHITE)], []);
  const [fullRowRef, fullRowW] = useWidth("full");
  const fullLabelsW = 30;
  const fullWidest = Math.max(fullGeo[0]!.width, fullGeo[1]!.width);
  const fullScale = fullRowW > 0 ? Math.round(Math.max(0.4, (fullRowW - fullLabelsW) / fullWidest) * 1000) / 1000 : 0.8;
  const cmdBtn = "tablet-command shrink-0 font-bold text-foreground";
  const arrowBtn = "h-auto w-7 min-w-7 shrink-0 cursor-pointer px-1 text-2xl leading-none !text-black transition-transform duration-100 hover:opacity-70 active:scale-75 disabled:cursor-default disabled:opacity-20";

  return (
    <main data-full-weighing={fullLayout ? "true" : undefined} className="tablet-weighing mx-auto w-full max-w-[1400px] px-6 pb-3 pt-6">
      <input ref={importInput} type="file" accept="*/*" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void importFile(file); }} />
      <div className={`relative rounded-md border-2 border-foreground bg-card p-4 pt-5 ${(fullLayout ? fullRowW > 0 : rowW > 0 && miniW > 0) ? "" : "invisible"}`}>
        <div className="absolute -top-3.5 left-4 flex max-w-[calc(100%-2rem)] items-baseline gap-2 whitespace-nowrap bg-card px-2 text-lg font-bold text-black">
          <span className="shrink-0">{en ? "Static touch weight measurements" : "Mesures poids statiques"}</span>
          <span className="shrink-0 text-muted-foreground">-</span>
          <span className="summary-text block min-w-0 flex-1 truncate" title={summaryLine}>{summaryLine}</span>
        </div>

        {fullLayout ? (
          <>
            <div ref={fullRowRef} className="mt-1 w-full">
              {([[1, 44], [45, 88]] as const).map(([a, b]) => (
                <div key={a} className="flex items-start" style={{ height: nativeH * fullScale + 2, marginTop: a === 45 ? 2 : 0 }}>
                  <div className="relative shrink-0 font-bold text-muted-foreground" style={{ width: fullLabelsW, height: nativeH * fullScale + 2, fontSize: Math.min(13, Math.max(9, 13 * fullScale)) }} aria-hidden="true">
                    {([[5.255, "wd"], [6.935, "wa"], [9.53, "wd"], [11.21, "wa"]] as const).filter(([, f]) => weightFilter === "all" || weightFilter === f).map(([top, f]) => (
                      <div key={top} className="absolute right-1 -translate-y-1/2" style={{ top: top * 16 * fullScale }}>{label(f)}</div>
                    ))}
                  </div>
                  <div className="relative shrink-0 overflow-visible" style={{ width: fullGeo[a === 1 ? 0 : 1]!.width * fullScale, height: nativeH * fullScale + 2 }}>
                    <div className="tablet-keyboard absolute left-0 top-0 origin-top-left" style={{ transform: `scale(${fullScale})` }}>
                      <div className="technical-sheet" style={{ width: fullGeo[a === 1 ? 0 : 1]!.width, gridTemplateColumns: `${fullGeo[a === 1 ? 0 : 1]!.width}px` }}>
                        <div style={{ marginLeft: -fullGeo[a === 1 ? 0 : 1]!.left }}>
                          <FullHalf from={a} to={b} rows={rows} editable active={active} alertKeys={alertKeys} onChange={stable.onTyped} onCommit={stable.onCommit} onFocusField={stable.onFocusField} onBlurField={stable.onBlurField} onNavigate={stable.onNavigate} isVisible={stable.isVisible} weightFilter={weightFilter} registerInput={registerInput} numberFontPx={(Math.min(12, Math.max(8.8, (typeof window !== "undefined" ? window.innerWidth : 1000) * 0.011)) * 0.85) / fullScale} sig={`${viewFilter}|${rapidMode}|${weightFilter}|${[...alertKeys].filter((i) => i + 1 >= a && i + 1 <= b).join(",")}`} />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {/* Centré verticalement entre le bas des touches et le bord bas du cadre (p-4). */}
            <div className="-mb-2 mt-2"><LinePad onKey={onKey} en={en} /></div>
          </>
        ) : (<>
        {/* Numéros des Do au-dessus de la mini-map (taille réelle, police de l'appli) */}
        <div className="relative mt-1 h-3 w-full font-sans text-[clamp(0.55rem,1.1vw,0.75rem)] font-medium leading-none text-foreground select-none" aria-hidden="true">
          {[...C_KEYS].map((k) => {
            const c = full.cols[k - 1];
            if (!c) return null;
            const center = ((c.start + c.end) / 2 - full.left) * miniScale;
            return <span key={k} className="absolute bottom-0 -translate-x-1/2 whitespace-nowrap" style={{ left: center }}>{`${en ? "C" : "Do"}${octaveNumber(k, octaveBase)}`}</span>;
          })}
        </div>
        {/* Mini-map 88 touches + viseur glissable */}
        <div
          ref={miniRef}
          className="tablet-mini-map relative mt-0 w-full cursor-pointer touch-none overflow-hidden select-none"
          style={{ height: 11.55 * 16 * miniScale + 2 }}
          onPointerDown={onMiniDown}
          onPointerMove={onMiniMove}
          onPointerUp={onMiniUp}
          onPointerCancel={() => { dragging.current = false; setDragLeft(null); }}
          onTouchStart={(e) => onMiniTouch(e, true)}
          onTouchMove={(e) => onMiniTouch(e, false)}
          onTouchEnd={() => { dragging.current = false; setDragLeft(null); }}
        >
          <div className="pointer-events-none absolute left-0 top-0 origin-top-left" style={{ transform: `scale(${miniScale})`, width: full.width }}>
            <div style={{ marginLeft: -full.left }}>
              {miniGrid}
            </div>
          </div>
          <div
            className={`pointer-events-none absolute rounded-sm border-2 ${dragLeft === null ? "transition-all duration-300" : ""}`}
            style={{ borderColor: "rgb(128, 128, 128)", backgroundColor: "rgba(128, 128, 128, 0.25)", top: 0, left: viewLeft * miniScale, width: seg.width * miniScale, height: 11.55 * 16 * miniScale }}
          />
        </div>

        {/* Octave zoomée + pavé numérique : [étiquettes] ◀ [octave] ▶ centrés à gauche du pavé */}
        <div ref={rowRef} className="mt-1 flex items-center gap-0 pr-10">
          <div aria-hidden="true" className="flex shrink-0 items-center justify-center self-stretch overflow-visible" style={{ width: octaveNumberW }}>
            {octave > 0 && <span className="pointer-events-none select-none font-sans font-black leading-none text-octave-number" style={{ fontSize: Math.round(83.2 * Math.min(1.4, Math.max(0.8, octScale))) }}>{octave + 1}</span>}
          </div>
          <div
            className="flex min-w-0 flex-1 items-start justify-center gap-1 overflow-visible"
            style={{ height: nativeH * octScale + 2 }}
            onTouchStart={(e) => { touchX.current = e.touches[0]?.clientX ?? null; }}
            onTouchEnd={(e) => {
              const start = touchX.current; touchX.current = null;
              const end = e.changedTouches[0]?.clientX;
              if (start === null || end === undefined || Math.abs(end - start) < 50) return;
              setOctave((o) => (end < start ? Math.min(OCTAVES.length - 1, o + 1) : Math.max(0, o - 1)));
            }}
          >
            <div className="octave-labels relative shrink-0" style={{ width: labelsW, height: nativeH * octScale + 2 }}>
              <Button variant="ghost" type="button" aria-label={en ? "Previous octave" : "Octave précédente"} disabled={octave === 0} onClick={() => { unlockWeighingAudio(); cancelOctaveDelay(); setOctave((o) => Math.max(0, o - 1)); }} style={{ top: 1.05 * 16 * octScale + 4 }} className={`${arrowBtn} absolute right-2 ${pressedArrow === "prev" ? "scale-75 opacity-60" : ""}`}><svg viewBox="0 0 10 12" width="14" height="16" aria-hidden="true"><polygon points="10,0 10,12 0,6" fill="#000000" /></svg></Button>
              <div className="octave-label-content grid w-max text-right font-bold text-muted-foreground" style={{ fontSize: Math.min(13, Math.max(9, 13 * octScale)) }}>
                <span className="invisible">{label("wd")}</span>
                {weightFilter !== "wa" && <div className="absolute right-0 -translate-y-1/2" style={{ top: 5.255 * 16 * octScale }}>{label("wd")}</div>}
                {weightFilter !== "wd" && <div className="absolute right-0 -translate-y-1/2" style={{ top: 6.935 * 16 * octScale }}>{label("wa")}</div>}
                {weightFilter !== "wa" && <div className="absolute right-0 -translate-y-1/2" style={{ top: 9.53 * 16 * octScale }}>{label("wd")}</div>}
                {weightFilter !== "wd" && <div className="absolute right-0 -translate-y-1/2" style={{ top: 11.21 * 16 * octScale }}>{label("wa")}</div>}
              </div>
            </div>
            <div className="relative shrink-0 overflow-hidden" style={{ width: seg.width * octScale, height: nativeH * octScale + 2 }}>
              <div className="tablet-keyboard absolute left-0 top-0 origin-top-left" style={{ transform: `scale(${octScale})` }}>
                <div className="technical-sheet" style={{ width: seg.width, gridTemplateColumns: `${seg.width}px` }}>
                <div style={{ marginLeft: -seg.left }}>
                  <KeyGrid key={octave} from={from} to={to} rows={rows} editable active={active} alertKeys={alertKeys} onChange={stable.onTyped} onCommit={stable.onCommit} onFocusField={stable.onFocusField} onBlurField={stable.onBlurField} onNavigate={stable.onNavigate} isVisible={stable.isVisible} weightFilter={weightFilter} registerInput={registerInput} numberFontPx={Math.min(12, Math.max(8.8, (typeof window !== "undefined" ? window.innerWidth : 1000) * 0.011)) / (octScale)} />
                </div>
                </div>
              </div>
            </div>
            
            <Button variant="ghost" type="button" aria-label={en ? "Next octave" : "Octave suivante"} disabled={octave === OCTAVES.length - 1} onClick={() => { unlockWeighingAudio(); cancelOctaveDelay(); setOctave((o) => Math.min(OCTAVES.length - 1, o + 1)); }} style={{ marginTop: 1.05 * 16 * octScale + 4 }} className={`${arrowBtn} ml-2 ${pressedArrow === "next" ? "scale-75 opacity-60" : ""}`}><svg viewBox="0 0 10 12" width="14" height="16" aria-hidden="true"><polygon points="0,0 0,12 10,6" fill="#000000" /></svg></Button>
            <div aria-hidden="true" className="shrink-0" style={{ width: labelsW - 28 }} />
          </div>
          {showKeypad && (
            // Pavé calé sur la hauteur des touches blanches (sous la rangée des numéros) ; largeur inchangée.
            <div className="shrink-0" style={{ height: nativeH * octScale + 2, paddingTop: Math.round(1.05 * 16 * octScale) + 1 }}>
              <Keypad height={Math.round(11.55 * 16 * octScale)} width={Math.round((nativeH * octScale + 2) * 0.75)} onKey={onKey} en={en} canUndo={undoStack.current.length > 0} canRedo={redoStack.current.length > 0} />
            </div>
          )}
        </div>
        </>)}
        {alert && (
          <div ref={alertPanelRef} className={`fixed z-[99999] max-h-[calc(100vh-1rem)] w-[min(22rem,calc(100vw-1rem))] overflow-y-auto ${alertAnchor ? "" : "invisible"}`} style={{ left: alertAnchor?.x ?? 8, top: alertAnchor?.y ?? 8 }}>
            {alert.kind === "pedal" ? (
              <div role="alert" className="rounded-md border border-border bg-popover p-3 text-xs font-semibold leading-4 text-popover-foreground shadow-md">
                {alert.text}
                <label className="mt-2 flex items-center gap-2 font-normal">
                  <input type="checkbox" onChange={(e) => { hidePedal.current = e.target.checked; try { if (e.target.checked) window.sessionStorage.setItem("ptw_hide_pedal_alert", "1"); } catch { /* indisponible */ } if (e.target.checked) closePedal(); }} />
                  {en ? "Do not show this message again" : "Ne plus afficher ce message"}
                </label>
                <div className="mt-2 flex justify-end"><Button variant="outline" size="sm" onClick={closePedal}>OK</Button></div>
              </div>
            ) : (
              <AutoDismissAlert show resetKey={alert.tick} className="block rounded-md border border-border bg-popover px-3 py-2 text-xs font-semibold leading-4 text-popover-foreground shadow-md">{alert.text}</AutoDismissAlert>
            )}
          </div>
        )}

        {confirmReset && (
          <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-foreground/15 p-4" onClick={() => setConfirmReset(false)}>
            <div role="alertdialog" aria-modal="true" aria-label={en ? "Reset weighings" : "Effacer les pesées"} className="flex max-w-full flex-wrap items-center justify-center gap-3 rounded-md border border-border bg-background p-4 text-sm text-foreground shadow-lg" onClick={(e) => e.stopPropagation()}>
              <span>{!isDemoActive() && !isKwUpToDate() && <strong>{en ? "Changes not saved to a .kw file. " : "Modifications non enregistrées dans un fichier .kw. "}</strong>}{en ? "What do you want to erase?" : "Que voulez-vous effacer ?"}</span>
              {!fullLayout && <Button variant="outline" onClick={doResetOctave}>{en ? `Octave ${octave + 1}` : `L'octave ${octave + 1}`}</Button>}
              <Button variant="outline" onClick={doReset}>{en ? "Whole keyboard" : "Tout le clavier"}</Button>
              <Button variant="outline" onClick={() => setConfirmReset(false)}>{en ? "Cancel" : "Annuler"}</Button>
            </div>
          </div>
        )}

      </div>

        {/* Actions : sous le cadre, comme en Vue Complète */}
        <div className={`tablet-commands ${fullLayout ? "tablet-commands-full" : ""} mt-3 flex items-center justify-between overflow-x-auto pb-2`}>
          <Button variant="outline"
            type="button"
            onClick={() => openDesktop(false)}
            className="tablet-command min-w-0 rounded-md border border-input bg-background font-semibold text-foreground hover:bg-accent"
          >
            <span className="tablet-label-long">{en ? "← Edit Piano Info" : "← Modifier Infos piano"}</span>
            <span className="tablet-label-short">{en ? "← Piano info" : "← Infos piano"}</span>
          </Button>
          <div className="tablet-commands flex shrink-0 flex-nowrap items-center justify-center">
            <Button type="button" variant="outline" onClick={() => { if (fullLayout) { onCommit(); rememberWeighingCell(active); onOctaveView?.(); } else openDesktop(true); }} className={`${cmdBtn} weighing-view-toggle`}>
              <CycleLabel title={en ? "View" : "Vue"} value={fullLayout ? "Octave" : (en ? "Full" : "Complète")} />
            </Button>
            <TooltipProvider delayDuration={50}>
              <Tooltip>
                <TooltipTrigger asChild>
            <Button type="button" variant="outline" onClick={toggleRapid} className={cmdBtn}>
              <CycleLabel title={en ? "Weighing" : "Pesée"} value={rapidMode ? (en ? "Free" : "Libre") : (en ? "C-C#" : "Do-Do#")} />
            </Button>
                </TooltipTrigger>
                <TooltipContent side="top" className="w-[min(29rem,calc(100vw-2rem))] border border-border bg-card p-3 text-left text-foreground shadow-lg">
                  <WeighingModeHelp en={en} />
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <Button type="button" variant="outline" onClick={() => setViewFilter((c) => (c === "all" ? "white" : c === "white" ? "black" : "all"))} className={cmdBtn}>
              <CycleLabel title={en ? "Keys" : "Touches"} value={viewFilter === "all" ? (en ? "All" : "Toutes") : viewFilter === "white" ? (en ? "Whites" : "Blanches") : (en ? "Blacks" : "Noires")} />
            </Button>
            <Button type="button" variant="outline" onClick={() => setWeightFilter((c) => (c === "all" ? "wd" : c === "wd" ? "wa" : "all"))} className={cmdBtn}>
              <CycleLabel title={en ? "DW/UW" : "PD/PR"} value={weightFilter === "all" ? (en ? "All" : "Tous") : weightFilter === "wd" ? (en ? "Down" : "Descendants") : (en ? "Up" : "Remontants")} />
            </Button>
            {hasData && (
              <Button type="button" variant="outline" onClick={() => setAlertsOn((v) => !v)} className={cmdBtn}>
                <CycleLabel title={en ? "Alerts" : "Alertes"} value={alertsOn ? (en ? "Yes" : "Oui") : (en ? "No" : "Non")} />
              </Button>
            )}
            <div className="relative flex items-center">
              <TooltipProvider delayDuration={50}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button type="button" variant="outline" disabled={!hasData} onClick={() => setConfirmReset(true)} className={cmdBtn}>Reset</Button>
                  </TooltipTrigger>
                  {hasData && <TooltipContent side="top">{en ? "Erases all current weighings" : "Efface toutes les pesées en cours"}</TooltipContent>}
                </Tooltip>
              </TooltipProvider>
            </div>
          </div>
          <TooltipProvider delayDuration={50}><Tooltip><TooltipTrigger asChild>
            <Button variant="outline" type="button" aria-disabled={!resultsReady}
              className={`tablet-command tablet-bilan-command min-w-0 border-2 font-bold ${resultsReady ? "weighing-results-ready" : "border-input bg-background text-muted-foreground opacity-60"}`}
              onClick={() => {
                if (!resultsReady) {
                  toast.error(lockReason);
                  setShowProblems(true);
                  const first = Math.min(...weighingProblemKeys(rowsRef.current));
                  if (!fullLayout && Number.isFinite(first)) setOctave(Math.max(0, OCTAVES.findIndex(([a, b]) => first + 1 >= a && first + 1 <= b)));
                  return;
                }
                onCommit(); void navigate({ to: "/resultats" });
              }}>
              {en ? "Dashboard >" : "Bilan >"}
            </Button>
          </TooltipTrigger>{!resultsReady && <TooltipContent side="top" className="max-w-72">{lockReason}</TooltipContent>}</Tooltip></TooltipProvider>
        </div>
    </main>
  );
}
