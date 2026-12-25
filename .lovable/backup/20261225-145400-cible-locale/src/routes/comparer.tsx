import { matchesWeighedKeys, shouldRevealCloud } from "@/lib/cloud-profile-filters";
import { AtelierCurveSwitch } from "@/components/AtelierCurveSwitch";
import { AlertToleranceControl, renderToleranceBand } from "@/components/ChartToleranceControl";
import { KeyBadge } from "@/components/bilan/KeyBadge";
import { toleranceTone } from "@/components/bilan/metrics";
import { BilanDashboard } from "@/components/bilan/BilanDashboard";
import { BilanChartPresentation } from "@/components/bilan/chart-presentation";
import { nextDeltaReference, resolveDeltaReference, type DeltaRef, type DeltaSource } from "@/lib/delta-selection";
import { modelKey, modelRootKey } from "@/data/pianoModels";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  SAMPLE_NOTES, isBlackKey, n1, buildChartData, smoothChartData, makeFactoryStandard, FACTORY_STANDARD,
  type KeyFilter, type RefProfile, type ChartPoint, type SeriesKey,
} from "@/lib/chart-data";
export type { KeyFilter, RefProfile, ChartPoint } from "@/lib/chart-data";
import { forceCollide, forceSimulation, forceX, forceY, type SimulationNodeDatum } from "d3-force";
import { memo, useContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type Dispatch, type SetStateAction, type RefObject, type ComponentProps } from "react";
import { ChartVisibility, ChartDashboard, PersistentChartSlot } from "@/components/PersistentCharts";
import { MeasuredChartContainer } from "@/components/MeasuredChartContainer";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { OctaveKeypad } from "@/components/OctaveKeypad";
import { keypadEntry, keypadErase } from "@/lib/weighing-engine";
import { FloatingPanel } from "@/components/FloatingPanel";
import { useLang, getLang } from "@/data/translations";
import { Info, RefreshCw, Settings, Square, SquareX, Waves } from "lucide-react";
import { BrandTargetInfoIcon } from "@/components/BrandTargetInfo";
import { paddedDomain } from "@/components/PdfReportBlocks";
import { PianoSheetMirror } from "@/components/PianoSheetMirror";
import { generateComparisonReport, type LandscapePage } from "@/lib/pdf-report";
import { setTopbarState, hasPianoConsent, setCompareUnlocked, useTopbarValue } from "@/lib/topbar-store";
import { parseDiagnosticCsv, readCsvFileContent } from "@/lib/import-csv";
import { pianoPdfName, parseKwDocument, readSessionKwDocument, kwSerial, differentSerial, type KwDocument } from "@/lib/kw-file";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { scopeDemo } from "@/lib/demo-scope";
import { isDemoActive, DEMO_LOADED_EVENT } from "@/lib/demo-mode";
import { getPreferences, octaveNumber, usePreferences, setCorridorG, setPdfRedKeys, effectiveTarget, type TargetKind, type TargetRamp } from "@/lib/preferences";
import { DRAFT_EDITED_EVENT, canUndoZoomEdit, undoZoomEdit, readDraftPair, validatePair, writeDraftPair } from "@/lib/zoom-edit";
import {
  buildCurrentPiano,
  loadCurrentPiano,
  CURRENT_PIANO_BUFFER_UUID,
  fromPgArray,
  parseMeasureDateTime,
  type CurrentPiano,
} from "@/lib/current-piano";
import {
  externalSupabase,
  type ExternalPianoProfileRow,
} from "@/integrations/external-supabase/client";
import {
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  ReferenceArea,
  Customized,
} from "recharts";


const DO_POSITIONS = [4, 16, 28, 40, 52, 64, 76, 88];
const PROFILE_FIELDS = "id,serial_number,brand,model,type_piano,measurement_date,manufacture_year,climate_zone,maintenance_type,city,country,remarks,wa_values,wd_values,friction_values,balance_values,usage_level,created_at";

type SourceMode = "none" | "cloud";
type UsageLevel = "all" | "low" | "medium" | "intensive";
/** Auteur de la pesée : particulier ou professionnel. */
// Filtre modifications importantes : incluses, exclues, ou uniquement celles-ci.
type ChangesFilter = "included" | "excluded" | "only";
type ModelScope = "versions" | "exact";


type ProfileRecord = RefProfile & {
  serialNumber: string;
  brand: string;
  model: string;
  typePiano: string;
  year: number | null;
  climate: string | null;
  maintenance: string | null;
  usageLevel: string | null;
  measureDate: string | null;
  measureTime: string | null;
};

// Ligne de spécifications constructeur (table externe piano_specs_usine).
type FactorySpecRow = {
  brand: string;
  model: string;
  type_piano: string;
  wa_bass: number;
  wa_treble: number;
  friction_cible: number;
};




function seriesAverage(data: ChartPoint[], key: SeriesKey): string {
  const values = data
    .map((point) => point[key])
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0);
  if (values.length === 0) return "—";
  return (values.reduce<number>((sum, value) => sum + value, 0) / values.length).toFixed(1);
}


function averageProfiles(profiles: ProfileRecord[]): RefProfile | null {
  if (profiles.length === 0) return null;
  const average = (key: keyof RefProfile) => {
    const length = Math.max(...profiles.map((profile) => profile[key].length));
    return Array.from({ length }, (_, index) => {
      const values = profiles
        .map((profile) => profile[key][index])
        .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
      return values.length > 0
        ? n1(values.reduce<number>((sum, value) => sum + value, 0) / values.length)
        : Number.NaN;
    });
  };
  return { wd: average("wd"), wa: average("wa"), balance: average("balance"), friction: average("friction") };
}

function profileValues(value: number[] | string): number[] {
  // Accepte les tableaux natifs, les littéraux PostgreSQL {1,2,3} et le JSON [1,2,3].
  return fromPgArray(value);
}

/** Priorité au brouillon local (même source que Résultats) : touches actives de la session. */
function withDraftMeasures(profile: ProfileRecord): ProfileRecord {
  if (typeof window === "undefined") return profile;
  let rows: { wd: string; wa: string }[] | null = null;
  try {
    const raw = window.localStorage.getItem("ptw_draft_rows");
    const parsed = raw ? (JSON.parse(raw) as { wd: string; wa: string }[]) : null;
    if (Array.isArray(parsed) && parsed.length === 88) rows = parsed;
  } catch {
    rows = null;
  }
  if (!rows) return profile;
  const num = (v: string) => {
    const n = Number(String(v ?? "").trim().replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const wd: number[] = [];
  const wa: number[] = [];
  rows.forEach((r) => {
    const d = num(r.wd);
    const a = num(r.wa);
    const ok = d !== null && a !== null && d > a;
    wd.push(ok ? d : Number.NaN);
    wa.push(ok ? a : Number.NaN);
  });
  if (!wd.some((v) => Number.isFinite(v))) return profile;
  return {
    ...profile,
    wd,
    wa,
    friction: wd.map((d, i) => (Number.isFinite(d) ? (d - (wa[i] ?? 0)) / 2 : Number.NaN)),
    balance: wd.map((d, i) => (Number.isFinite(d) ? (d + (wa[i] ?? 0)) / 2 : Number.NaN)),
  };
}

/** Secours au rafraîchissement : fiche locale, sinon brouillon seul (ptw_draft_info + ptw_draft_rows). */
function localAtelierProfile(): ProfileRecord | null {
  const piano = loadCurrentPiano();
  if (piano) return withDraftMeasures(profileFromCurrentPiano(piano));
  try {
    const info = JSON.parse(window.localStorage.getItem("ptw_draft_info") ?? "null") as Record<string, string> | null;
    const empty = Array.from({ length: 88 }, () => Number.NaN);
    const base: ProfileRecord = { wd: empty, wa: empty, friction: empty, balance: empty, serialNumber: `${info?.["sn_prefix"] ?? ""}${info?.["sn_num"] ?? ""}${info?.["sn_suffix"] ?? ""}`, brand: info?.["marque"] ?? "", model: info?.["modele"] ?? "", typePiano: info?.["type_piano"] ?? "", year: info?.["fabrication"] ? Number(info["fabrication"]) || null : null, climate: null, maintenance: null, usageLevel: null, measureDate: info?.["date_mesure"] ?? null, measureTime: null };
    const withDraft = withDraftMeasures(base);
    return withDraft === base ? null : withDraft;
  } catch { return null; }
}

function profileFromCurrentPiano(piano: CurrentPiano): ProfileRecord {
  // Même règle que Résultats : seule une paire complète et cohérente est pesée.
  // Les tableaux du tampon peuvent contenir des zéros pour les cases vides.
  const wd = piano.wa_values.map((value, index) => {
    const wa = piano.wd_values[index];
    return Number.isFinite(value) && value > 0 && typeof wa === "number" && Number.isFinite(wa) && wa > 0 && value > wa ? value : Number.NaN;
  });
  const wa = piano.wd_values.map((value, index) => Number.isFinite(wd[index]) ? value : Number.NaN);
  return {
    wd,
    wa,
    friction: wd.map((value, index) => (Number.isFinite(value) && Number.isFinite(wa[index]) ? (value - (wa[index] ?? 0)) / 2 : Number.NaN)),
    balance: wd.map((value, index) => (Number.isFinite(value) && Number.isFinite(wa[index]) ? (value + (wa[index] ?? 0)) / 2 : Number.NaN)),
    serialNumber: piano.serial_number,
    brand: piano.brand,
    model: piano.model,
    typePiano: piano.type_piano ?? "",

    year: piano.manufacture_year,
    climate: piano.climate_zone,
    maintenance: piano.maintenance_type,
    usageLevel: piano.usage_level ?? null,
    measureDate: piano.measurement_date,
    measureTime: localMeasureTime(piano.created_at) ?? parseMeasureDateTime(piano.measurement_date).time,
  };
}

/** Convertit un timestamp cloud (timestamptz, UTC) en heure locale "hh:mm" de l'écran. */
function localMeasureTime(createdAt: string | null | undefined): string | null {
  if (!createdAt) return null;
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return null;
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function profileFromRow(row: ExternalPianoProfileRow): ProfileRecord {
  return {
    wd: profileValues(row.wa_values),
    wa: profileValues(row.wd_values),
    friction: profileValues(row.friction_values),
    balance: profileValues(row.balance_values),
    serialNumber: row.serial_number,
    brand: row.brand ?? "",
    model: row.model ?? "",
    typePiano: row.type_piano ?? "",

    year: row.manufacture_year ?? null,
    climate: row.climate_zone ?? null,
    maintenance: row.maintenance_type ?? null,
    usageLevel: row.usage_level ?? null,
    measureDate: row.measurement_date ?? null,
    measureTime: localMeasureTime(row.created_at) ?? parseMeasureDateTime(row.measurement_date).time,
  };
}

function normalizeValue(value: string | null | undefined) {
  return (value ?? "").trim().toLocaleLowerCase();
}

/** Numéros de série « voisins » (chiffres seuls, l'un contenu dans l'autre) = même piano. */
function isSameSerial(a: string | null | undefined, b: string | null | undefined) {
  const x = String(a ?? "").replace(/\D+/g, "");
  const y = String(b ?? "").replace(/\D+/g, "");
  if (!x || !y || x.length < 4 || y.length < 4) return false;
  return x === y || x.includes(y) || y.includes(x);
}

/** Deux séries de mesures strictement identiques (clone du piano actuel). */
function sameSeries(a: Array<number | null>, b: Array<number | null>) {
  if (!a.length || a.length !== b.length) return false;
  return a.every((value, index) => value === b[index]);
}

function databaseClimate(value: string | null) {
  const normalized = normalizeValue(value);
  if (normalized.includes("humid")) return "Humid";
  if (normalized.includes("dry") || normalized.includes("sec")) return "Dry";
  return value?.trim() || null;
}

function databaseUsage(value: Exclude<UsageLevel, "all">) {
  return value === "low" ? "Low" : value === "medium" ? "Medium" : "Intensive";
}


// Convertit une ligne de spécifications usine en 88 valeurs théoriques :
// pente linéaire continue de wa_bass (touche 1) à wa_treble (touche 88),
// friction cible constante, Wa = Wd - 2*friction, Balance = Wd - friction.
function profileFromSpec(spec: FactorySpecRow): RefProfile {
  const wd = Array.from({ length: 88 }, (_, index) =>
    n1(spec.wa_bass + ((spec.wa_treble - spec.wa_bass) * index) / 87),
  );
  const friction = wd.map(() => n1(spec.friction_cible));
  const wa = wd.map((value) => n1(value - 2 * spec.friction_cible));
  const balance = wd.map((value) => n1(value - spec.friction_cible));
  return { wd, wa, friction, balance };
}


// Pastilles permanentes : un point sur CHAQUE touche réellement mesurée,
// à la couleur de sa courbe. Le survol agrandit le point (activeDot).
const makeSampleDot = (radius: number) => {
  const Dot = (props: { cx?: number; cy?: number; stroke?: string; value?: number | null; payload?: Record<string, unknown>; tol?: number | null; stdKey?: string | null; onEdit?: (note: number, x: number, y: number) => void; onHover?: () => void; enlarge?: boolean }) => {
    const { cx, cy, stroke, value, payload, tol, stdKey, onEdit } = props;
    const [hovered, setHovered] = useState(false);
    if (typeof cx !== "number" || typeof cy !== "number") return null;
    if (value === null || value === undefined || !Number.isFinite(value as number)) return null;
    const std = stdKey && payload ? Number(payload[stdKey]) : NaN;
    const out = typeof tol === "number" && Number.isFinite(std) && Math.abs((value as number) - std) > tol;
    const note = Number(payload?.["key"]);
    return <g onMouseEnter={() => { setHovered(true); props.onHover?.(); }} onMouseLeave={() => setHovered(false)} onPointerDown={props.onHover} onClick={onEdit ? (event) => { event.stopPropagation(); if (Number.isFinite(note)) onEdit(note, cx, cy); } : undefined}>
      {onEdit && <circle cx={cx} cy={cy} r={10} fill="transparent" stroke="none" />}
      <circle cx={cx} cy={cy} r={props.enlarge && hovered ? 9 : out ? radius * 1.25 : radius} fill={out ? "#dc2626" : stroke ?? "#000000"} stroke="none" />
    </g>;
  };
  return Dot;
};
const SampleDot = makeSampleDot(2.2);
const ZoomDot = makeSampleDot(3);
// Bouton Tolérance : toujours actif ; icône seule ; 0 = alerte désactivée.
// Clé de la Cible standard associée à une courbe du piano actuel.
const stdKeyFor = (dataKey: string): string | null =>
  dataKey.startsWith("wdCur") ? "tolWd" : dataKey.startsWith("waCur") ? "tolWa" : dataKey.startsWith("fricCur") ? "tolFric" : dataKey.startsWith("balCur") ? "tolBal" : null;



type EndLabelNode = SimulationNodeDatum & { id: string; x: number; y: number; anchorY: number; average: number; labelX: number; endX: number; text: string; color: string };

// Confinement « containLabel » : mesure fiable de la largeur rendue des
// étiquettes de fin pour qu'aucun texte ne franchisse les bordures du cadre.
let endLabelMeasureCtx: CanvasRenderingContext2D | null | undefined;
function estimateEndLabelWidth(text: string) {
  if (endLabelMeasureCtx === undefined) {
    try {
      endLabelMeasureCtx = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
    } catch {
      endLabelMeasureCtx = null;
    }
  }
  if (endLabelMeasureCtx) {
    endLabelMeasureCtx.font = "600 11px system-ui, sans-serif";
    return endLabelMeasureCtx.measureText(text).width;
  }
  return text.length * 6.6;
}

// Recharts 2 ne fournit ni `containLabel`, ni `labelLayout`, ni `labelLine`.
// Équivalent natif : d3-force place les étiquettes SVG sur les vraies échelles
// Recharts ; la collision ne modifie jamais les courbes, le repli vertical
// (`shiftY`) et le confinement horizontal (distance 25 verrouillée, alignement
// gauche, ligne de rappel de la couleur du fond,
// solide, largeur 2, donc invisible sur le fond) garantissent
// qu'aucune moyenne ni aucun nom ne déborde, ne soit coupé par les bordures ou
// ne se confonde avec le croisement des tracés.
function EndLabels({ lines, data, domainX, colors, offset, xAxisMap, yAxisMap, rightMargin = 0, layer = "labels", onToggle }: GuideChartProps & {
  lines: LineDef[]; data: ChartPoint[]; domainX: [number, number]; colors: Map<SeriesKey, string>; rightMargin?: number; layer?: "connectors" | "labels"; onToggle?: (key: SeriesKey) => void;
}) {
  const xScale = xAxisMap?.["main"]?.scale;
  const yScale = Object.values(yAxisMap ?? {}).find((axis) => typeof axis?.scale === "function")?.scale;
  if (!xScale || !yScale || typeof offset?.top !== "number" || typeof offset.height !== "number" || typeof offset.left !== "number" || typeof offset.width !== "number") return null;
  const plotTop = offset.top;
  const plotHeight = offset.height;
  // Bornes horizontales visibles : aire de tracé + marge droite réservée, moins
  // la translation du bloc hors zoom (le bord gauche du SVG sort du cadre).
  const svgRight = offset.left + offset.width + rightMargin - 2;
  // L'axe Y est à offset.left : réserver ses chiffres et leur halo.
  const leftLabelEnd = offset.left - 32;
  const renderSide = (side: "left" | "right") => {
    const nodes: EndLabelNode[] = lines.filter((line) => !line.hidden || (side === "left" && layer === "labels" && onToggle)).flatMap((line) => {
      const index = side === "left"
        ? firstDefinedIndexIn(data, line.dataKey, ...domainX)
        : lastDefinedIndexIn(data, line.dataKey, ...domainX);
      const point = data[index];
      const value = point?.[line.dataKey];
      if (!point || typeof value !== "number" || !Number.isFinite(value)) return [];
      const avg = seriesAverage(data, line.dataKey);
      if (side === "right" && avg === "—") return [];
      const anchorY = yScale(value);
      const endX = xScale(point.key);
      // distance: 25 verrouillée des deux côtés : les textes sont déportés
      // hors de la zone de croisement des courbes, texte aligné vers le point.
      const labelX = endX + (side === "left" ? -25 : 25);
      if (!Number.isFinite(anchorY) || !Number.isFinite(labelX)) return [];
      const text = side === "left" ? line.shortName : `${getLang() === "en" ? "Avg" : "Moy"}: ${avg}g`;
      // Confinement horizontal strict : le texte entier reste dans le cadre.
      const clampedX = side === "left"
        ? leftLabelEnd
        : Math.min(labelX, svgRight - estimateEndLabelWidth(text));
      return [{ id: line.dataKey, x: 0, y: anchorY, anchorY, average: Number(avg), labelX: clampedX, endX, text,
        color: colors.get(line.dataKey) ?? line.color }];
    });
    const top = plotTop + 9;
    const bottom = plotTop + plotHeight - 9;
    // Deux couloirs distincts (noms à gauche, moyennes à droite). Les nœuds
    // restent attachés à leur extrémité X et se repoussent uniquement en Y.
    const simulation = forceSimulation(nodes)
      .force("centerX", forceX<EndLabelNode>(0).strength(1))
      .force("anchorY", forceY<EndLabelNode>((node) => Math.max(top, Math.min(bottom, node.anchorY))).strength(0.18))
      .force("avoidOverlap", forceCollide<EndLabelNode>(9).strength(1).iterations(3))
      .stop();
    for (let tick = 0; tick < 30; tick += 1) {
      simulation.tick();
      for (const node of nodes) {
        node.y = Math.max(top, Math.min(bottom, node.y));
        node.vy = 0;
      }
    }
    const placed: { y: number; x: number; width: number }[] = [];
    for (const node of nodes) {
      const width = estimateEndLabelWidth(node.text);
      const x = side === "left" ? node.labelX - width : node.labelX;
      const collides = (y: number) => placed.some(other => Math.abs(other.y - y) < 16 && x < other.x + other.width && x + width > other.x) || lines.some(line => {
        if (line.hidden) return false;
        let previous: { x: number; y: number } | null = null;
        for (const point of data) {
          const value = point[line.dataKey];
          if (point.key < domainX[0] || point.key > domainX[1] || typeof value !== "number" || !Number.isFinite(value)) continue;
          const current = { x: xScale(point.key), y: yScale(value) };
          if (previous) {
            const left = Math.max(x - 3, Math.min(previous.x, current.x));
            const right = Math.min(x + width + 3, Math.max(previous.x, current.x));
            if (left <= right) {
              const at = (px: number) => previous!.y + (current.y - previous!.y) * (px - previous!.x) / (current.x - previous!.x || 1);
              const y1 = at(left); const y2 = at(right);
              if (Math.min(y1, y2) <= y + 9 && Math.max(y1, y2) >= y - 9) return true;
            }
          }
          previous = current;
        }
        return false;
      });
      if (collides(node.y)) {
        for (let distance = 2; distance < plotHeight; distance += 2) {
          const candidates = [node.y - distance, node.y + distance];
          const free = candidates.find(y => y >= top && y <= bottom && !collides(y));
          if (free !== undefined) { node.y = free; break; }
        }
      }
      placed.push({ x, y: node.y, width });
    }
    // Extrémités confondues : conserver les emplacements anticollision,
    // mais attribuer le plus haut à la moyenne la plus élevée.
    if (side === "right") {
      const byAnchor = [...nodes].sort((a, b) => a.anchorY - b.anchorY);
      for (let i = 0; i < byAnchor.length;) {
        const first = byAnchor[i];
        if (!first) break;
        const tied: EndLabelNode[] = [];
        while (i < byAnchor.length && Math.abs((byAnchor[i]?.anchorY ?? Infinity) - first.anchorY) <= 1) {
          const node = byAnchor[i++];
          if (node) tied.push(node);
        }
        const positions = tied.map(node => node.y).sort((a, b) => a - b);
        tied.sort((a, b) => b.average - a.average).forEach((node, index) => { node.y = positions[index] ?? node.y; });
      }
    }
    return nodes.map((node) => (
      <g key={`${side}-${node.id}`}>
        {layer === "connectors" ? <line
          x1={node.endX} y1={node.anchorY}
          x2={side === "left" ? node.labelX + 4 : node.labelX - 4} y2={node.y}
          stroke="var(--chart-label-surface, #ffffff)" strokeWidth={2}
        /> : <text x={node.labelX} y={node.y}
          role={side === "left" && onToggle ? "button" : undefined} tabIndex={side === "left" && onToggle ? 0 : undefined}
          aria-pressed={side === "left" && onToggle ? !lines.find(line => line.dataKey === node.id)?.hidden : undefined}
          style={side === "left" && onToggle ? { pointerEvents: "auto", cursor: "pointer", opacity: lines.find(line => line.dataKey === node.id)?.hidden ? 0.4 : 1 } : undefined}
          onPointerDown={event => event.stopPropagation()}
          onClick={side === "left" && onToggle ? event => { event.stopPropagation(); onToggle(node.id as SeriesKey); } : undefined}
          onKeyDown={side === "left" && onToggle ? event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); onToggle(node.id as SeriesKey); } } : undefined}
          textAnchor={side === "left" ? "end" : "start"} dominantBaseline="middle"
          fontSize={11} fontWeight={600} fill={node.color} stroke="var(--chart-label-surface, #ffffff)" strokeWidth={4} strokeLinejoin="round" paintOrder="stroke fill">{node.text}</text>}
      </g>
    ));
  };
  return <g pointerEvents="none">{renderSide("left")}{renderSide("right")}</g>;
}


function CustomTickTop(props: { x?: number; y?: number; dy?: number; payload?: { value: number } }) {
  const { x = 0, y = 0, dy = 0, payload } = props;
  const value = payload?.value ?? 0;
  // Touche 4 = Do1 … touche 88 = Do8 par défaut ; base 0 selon les Préférences.
  const octave = octaveNumber(Math.round(value));
  const label = `${getLang() === "en" ? "C" : "Do"}${octave}`;
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={dy} dy={6} textAnchor="middle" fontSize={10} fontWeight={600} fill="var(--technical-border)">{label}</text>
    </g>
  );
}

type TooltipEntry = { name?: string; value?: number; color?: string; dataKey?: string };
function tooltipColorFor(name: string) {
  const lower = name.toLowerCase();
  // Identité bleue exclusive de l'import CSV.
  const isWhite = lower.includes("blanches") || lower.includes("whites");
  const isBlack = lower.includes("noires") || lower.includes("blacks");
  if (lower.startsWith("import csv") || lower.startsWith("point d'historique") || lower.startsWith("history point")) return isWhite ? "#93c5fd" : "#2563EB";
  const isReference = lower.startsWith("cloud") || lower.startsWith("référence");
  if (isReference) return "#f97316";
  if (isBlack) return "#000000";
  if (isWhite) return "#6b7280";
  if (lower.includes("piano actuel") || lower.includes("current piano") || lower.trim() === "") return "#000000";
  return "#10b981";
}

// Fenêtre flottante native (trigger "axis") : une seule bulle listant toutes les
// courbes actives de la touche survolée. L'ordre suit la valeur de chaque courbe
// à la touche 1 (premier pixel), du plus haut au plus bas.
function isCurrentKey(dataKey?: string) {
  return String(dataKey ?? "").includes("Cur");
}

// Nom de la note pour une touche 1..88 (touche 1 = La0 / A0).
const NOTE_NAMES_FR = ["Do", "Do#", "Ré", "Ré#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"];
const NOTE_NAMES_EN = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
function noteName(keyIndex: number, en: boolean) {
  if (!Number.isFinite(keyIndex)) return "";
  const names = en ? NOTE_NAMES_EN : NOTE_NAMES_FR;
  const midi = Math.round(keyIndex) + 20;
  return `${names[((midi % 12) + 12) % 12] ?? ""} • ${en ? "Key" : "Touche"} ${Math.round(keyIndex)}`;
}

function CustomTooltipContent(props: { active?: boolean; payload?: TooltipEntry[]; label?: number; chartData?: ChartPoint[]; rawChartData?: ChartPoint[]; familyId?: string; hoveredKey?: string | null; rich?: boolean }) {
  const { active, payload, label, chartData, rawChartData, familyId } = props;
  const dashboard = useContext(ChartDashboard);
  const rich = props.rich && !dashboard;
  const lang = useLang();
  const en = lang === "en";
  if (!active || ["stdWd", "stdWa", "factoryFric", "factoryBal"].includes(props.hoveredKey ?? "")) return null;
  const first = chartData?.[0];
  const rankOf = (dataKey?: string) => {
    const value = first && dataKey ? first[dataKey as SeriesKey] : undefined;
    return typeof value === "number" && Number.isFinite(value) ? value : -Infinity;
  };
  const valid = [...(payload ?? [])]
    .filter((entry) => typeof entry.value === "number" && Number.isFinite(entry.value))
    .filter((entry) => !String(entry.dataKey ?? "").endsWith("Mid"))
    .filter((entry) => !["stdWd", "stdWa", "factoryFric", "factoryBal", "tolWd", "tolWa", "tolFric", "tolBal"].includes(String(entry.dataKey ?? "")))
    // "Piano actuel" (blanches puis noires) toujours en tête, le reste trié par la valeur à la touche 1.
    .sort((a, b) => {
      const aCur = isCurrentKey(a.dataKey) ? 1 : 0;
      const bCur = isCurrentKey(b.dataKey) ? 1 : 0;
      if (aCur !== bCur) return bCur - aCur;
      return rankOf(b.dataKey) - rankOf(a.dataKey);
    });
  if (valid.length === 0) return null;
  // PD et PR : entiers stricts (jamais de décimale) ; Friction et Poids d'équilibre : une décimale.
  const whole = familyId === "wd" || familyId === "wa";
  const fmt = (v: number) => whole ? String(Math.round(v)) : (Math.round(v * 10) / 10).toFixed(1).replace(".", en ? "." : ",");
  const header = <div className="mb-1 font-bold !text-black">{noteName(Number(label), en)}</div>;
  if (rich) {
    // Analyse : Piano actuel en vedette, autres sources avec leur écart.
    const cur = valid.find((entry) => isCurrentKey(entry.dataKey));
    const others = valid.filter((entry) => entry !== cur);
    return (
      <div className="pointer-events-none !z-50 rounded-md border border-black bg-white px-3 py-2 text-xs">
        {header}
        {cur && (
          <div className="mb-1 flex items-baseline justify-between gap-4 whitespace-nowrap !text-black">
            <span className={props.hoveredKey === cur.dataKey ? "font-bold" : ""}>{cur.name || (en ? "Current piano" : "Piano actuel")}</span>
            <span className="text-lg font-bold tabular-nums">{fmt(Number(cur.value))} g</span>
          </div>
        )}
        {(familyId === "fric" || familyId === "bal") && (() => {
          const point = rawChartData?.find((p) => p.key === Number(label));
          return typeof point?.wdCur === "number" && Number.isFinite(point.wdCur) && typeof point.waCur === "number" && Number.isFinite(point.waCur) ? <div className="mb-2 text-foreground tabular-nums">{en ? "DW" : "PD"} {Math.round(point.wdCur)} g • {en ? "UW" : "PR"} {Math.round(point.waCur)} g</div> : null;
        })()}
        {others.map((entry) => {
          const color = entry.color ?? tooltipColorFor(entry.name ?? "");
          const delta = cur ? Number(cur.value) - Number(entry.value) : NaN;
          return (
            <div key={entry.dataKey} className="flex items-center justify-between gap-4 whitespace-nowrap" style={{ color }}>
              <span className={props.hoveredKey === entry.dataKey ? "font-bold" : ""}>{entry.name}</span>
              <span className="tabular-nums">
                {fmt(Number(entry.value))} g
                {Number.isFinite(delta) && <span className="ml-2 font-semibold">({delta >= 0 ? "+" : "−"}{fmt(Math.abs(delta))})</span>}
              </span>
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <div className="pointer-events-none !z-50 rounded-md border border-black bg-white px-3 py-2 text-xs">
      {header}
      {valid.slice(0, 1).map((entry) => {
        const color = entry.color ?? tooltipColorFor(entry.name ?? "");
        return (
          <div key={entry.dataKey} className="whitespace-nowrap text-base font-semibold tabular-nums" style={{ color }}>
            {fmt(Number(entry.value))} g
          </div>
        );
      })}
    </div>
  );
}

type LineDef = { dataKey: SeriesKey; name: string; shortName: string; color: string; real?: boolean; hidden?: boolean; dashed?: boolean };
const FAMILIES: Array<{ id: string; title: string; domain: [number, number]; lines: LineDef[] }> = [
  { id: "wd", title: "Poids descendant", domain: [55, 85], lines: [{ dataKey: "sameWd", name: "Cloud", shortName: "Cloud", color: "#f97316" }, { dataKey: "stdWd", name: "Cible standard", shortName: "Cible standard", color: "#10b981" }] },
  { id: "wa", title: "Poids remontant", domain: [50, 70], lines: [{ dataKey: "sameWa", name: "Cloud", shortName: "Cloud", color: "#f97316" }, { dataKey: "stdWa", name: "Cible standard", shortName: "Cible standard", color: "#10b981" }] },
  { id: "fric", title: "Friction", domain: ["dataMin - 1.5", "dataMax + 1.5"] as unknown as [number, number], lines: [{ dataKey: "sameFric", name: "Cloud", shortName: "Cloud", color: "#f97316" }, { dataKey: "factoryFric", name: "Cible standard", shortName: "Cible standard", color: "#10b981" }] },
  { id: "bal", title: "Poids d'équilibre", domain: [55, 75], lines: [{ dataKey: "sameBal", name: "Cloud", shortName: "Cloud", color: "#f97316" }, { dataKey: "factoryBal", name: "Cible standard", shortName: "Cible standard", color: "#10b981" }] },
];

// Terminologie bilingue stricte des quatre cadres graphiques.
const FAMILY_TITLES: Record<string, { fr: string; en: string }> = {
  wd: { fr: "Poids descendant", en: "Downweight" },
  wa: { fr: "Poids remontant", en: "Upweight" },
  bal: { fr: "Poids d'équilibre", en: "Balance Weight" },
  fric: { fr: "Friction", en: "Friction" },
};
function familyTitle(id: string, lang: string, fallback: string) {
  const entry = FAMILY_TITLES[id];
  if (!entry) return fallback;
  return lang === "en" ? entry.en : entry.fr;
}

function currentLinesFor(familyId: string, keyFilter: KeyFilter, baseName = "Piano actuel"): LineDef[] {
  const metrics: Record<string, [SeriesKey, SeriesKey, SeriesKey, SeriesKey]> = { wd: ["wdCur", "wdCurW", "wdCurB", "wdMid"], wa: ["waCur", "waCurW", "waCurB", "waMid"], bal: ["balCur", "balCurW", "balCurB", "balMid"], fric: ["fricCur", "fricCurW", "fricCurB", "fricMid"] };
  const metric = metrics[familyId];
  if (!metric) return [];
  const whiteWord = getLang() === "en" ? "whites" : "blanches";
  const blackWord = getLang() === "en" ? "blacks" : "noires";
  const white = baseName ? `${baseName} ${whiteWord}` : whiteWord;
  const black = baseName ? `${baseName} ${blackWord}` : blackWord;
  // Blanches = pointillés « 5 5 », noires = trait continu ; couleurs d'origine inchangées.
  const whiteLine: LineDef = { dataKey: metric[1], name: white, shortName: white, color: "#1a1a1a", real: true, dashed: true };
  const blackLine: LineDef = { dataKey: metric[2], name: black, shortName: black, color: "#000000", real: true };
  if (keyFilter === "split") return [whiteLine, blackLine];
  if (keyFilter === "white") return [whiteLine];
  if (keyFilter === "black") return [blackLine];
  const groupedSuffix = getLang() === "en" ? "B+W" : "N+B";
  return [{ dataKey: metric[0], name: `${baseName} ${groupedSuffix}`, shortName: `${baseName} ${groupedSuffix}`, color: "#000000", real: true }];
}

// La vue clavier pilote aussi la courbe de référence (Cloud ou CSV) : en vue éclatée
// elle est scindée en blanches / noires exactement comme la courbe Live noire.
function comparisonLinesFor(familyId: string, keyFilter: KeyFilter, name: string, short: string, isCsv = false): LineDef[] {
  const metrics: Record<string, [SeriesKey, SeriesKey, SeriesKey]> = { wd: ["sameWd", "sameWdW", "sameWdB"], wa: ["sameWa", "sameWaW", "sameWaB"], bal: ["sameBal", "sameBalW", "sameBalB"], fric: ["sameFric", "sameFricW", "sameFricB"] };
  const metric = metrics[familyId];
  if (!metric) return [];
  // Bleu intense pour l'import CSV, orange pour la moyenne Cloud.
  const strong = isCsv ? "#2563EB" : "#f97316";
  const light = isCsv ? "#93c5fd" : strong;
  const whiteWord = getLang() === "en" ? "whites" : "blanches";
  const blackWord = getLang() === "en" ? "blacks" : "noires";
  const whiteLine: LineDef = { dataKey: metric[1], name: `${name} ${whiteWord}`, shortName: `${short} ${whiteWord}`, color: light, dashed: true };
  const blackLine: LineDef = { dataKey: metric[2], name: `${name} ${blackWord}`, shortName: `${short} ${blackWord}`, color: strong };
  if (keyFilter === "split") return [whiteLine, blackLine];
  if (keyFilter === "white") return [whiteLine];
  if (keyFilter === "black") return [blackLine];
  const groupedSuffix = getLang() === "en" ? "B+W" : "N+B";
  return [{ dataKey: metric[0], name: `${name} ${groupedSuffix}`, shortName: `${short} ${groupedSuffix}`, color: strong }];
}


function firstDefinedIndex(data: ChartPoint[], key: SeriesKey) {
  return data.findIndex((point) => typeof point[key] === "number" && Number.isFinite(point[key] as number));
}
function lastDefinedIndex(data: ChartPoint[], key: SeriesKey) {
  for (let index = data.length - 1; index >= 0; index -= 1) {
    const value = data[index]?.[key];
    if (typeof value === "number" && Number.isFinite(value)) return index;
  }
  return -1;
}


const ZOOM_STEPS = [22, 44, 66, 88] as const;

// Index du premier / dernier point défini À L'INTÉRIEUR de la fenêtre affichée.
// En mode zoom, sans cette borne toutes les étiquettes retombaient sur le même
// point (hors fenêtre) et se chevauchaient en haut du graphique.
function firstDefinedIndexIn(data: ChartPoint[], key: SeriesKey, min: number, max: number) {
  for (let index = 0; index < data.length; index += 1) {
    const point = data[index];
    if (!point || point.key < min || point.key > max) continue;
    const value = point[key];
    if (typeof value === "number" && Number.isFinite(value)) return index;
  }
  return -1;
}
function lastDefinedIndexIn(data: ChartPoint[], key: SeriesKey, min: number, max: number) {
  for (let index = data.length - 1; index >= 0; index -= 1) {
    const point = data[index];
    if (!point || point.key < min || point.key > max) continue;
    const value = point[key];
    if (typeof value === "number" && Number.isFinite(value)) return index;
  }
  return -1;
}

// Libellé bilingue cyclique de la bascule N/B (4 états).
function bwLabelFor(keyFilter: KeyFilter, lang: string) {
  if (lang === "en") {
    return keyFilter === "all" ? "B/W: grouped" : keyFilter === "split" ? "B/W: separated" : keyFilter === "white" ? "B/W: whites only" : "B/W: blacks only";
  }
  return keyFilter === "all" ? "N/B : groupées" : keyFilter === "split" ? "N/B : séparées" : keyFilter === "white" ? "N/B : blanches seules" : "N/B : noires seules";
}
function nextKeyFilter(keyFilter: KeyFilter): KeyFilter {
  return keyFilter === "all" ? "split" : keyFilter === "split" ? "white" : keyFilter === "white" ? "black" : "all";
}

function MagnifyIcon() {
  return (
    <svg aria-hidden="true" className="h-[1.69rem] w-[1.69rem]" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <circle cx="9" cy="9" r="5.5" />
      <path d="m13.5 13.5 3.5 3.5M7 9h4M9 7v4" />
    </svg>
  );
}
function CloseIcon() {
  return (
    <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="m5 5 10 10M15 5 5 15" />
    </svg>
  );
}
/** Données de géométrie injectées par Recharts dans un enfant `Customized`. */
type GuideChartProps = {
  offset?: { left?: number; top?: number; width?: number; height?: number };
  xAxisMap?: Record<string, { scale?: (value: number) => number }>;
  yAxisMap?: Record<string, { scale?: (value: number) => number }>;
};

/**
 * Lignes de repère horizontales à géométrie brute : elles démarrent 5 px à
 * droite de l'axe vertical gradué (translaté de `axisShift`) et s'arrêtent
 * 5 px avant le repère vertical de la touche 88. Aucun débordement possible.
 */
function HorizontalGuides({
  ticks,
  axisShift,
  offset,
  xAxisMap,
  yAxisMap,
}: GuideChartProps & { ticks: number[]; axisShift: number }) {
  const left = offset?.left ?? 0;
  const width = offset?.width ?? 0;
  const yScale = Object.values(yAxisMap ?? {}).find((axis) => typeof axis?.scale === "function")?.scale;
  const xScale = Object.values(xAxisMap ?? {}).find((axis) => typeof axis?.scale === "function")?.scale;
  if (!yScale) return null;
  const rightEdge = xScale ? xScale(88) : left + width;
  // À gauche : la ligne touche exactement l'axe vertical, sans le dépasser.
  const x1 = left - axisShift;
  const x2 = rightEdge - 5;
  if (!(x2 > x1)) return null;
  return (
    <g>
      {ticks.map((tick) => {
        const y = yScale(tick);
        if (!Number.isFinite(y)) return null;
        return <line key={`guide-${tick}`} x1={x1} x2={x2} y1={y} y2={y} stroke="#9ca3af" strokeWidth={1} />;
      })}
    </g>
  );
}

type SubChartCtx = {
  chartData: ChartPoint[];
  rawChartData: ChartPoint[];
  keyFilter: KeyFilter;

  comparisonLabel: string;
  comparisonShort: string;
  currentBaseName: string;
  autoDomain: boolean;
  sideMargin: number;
  csvActive: boolean;
  targetLabel: string;
  onCycleKeyFilter: (() => void) | undefined;
  smoothMode: "real" | "smooth" | "smoothPlus";
  /** Miroir PDF grand angle : cadre étiré à pleine hauteur de page. */
  tall?: boolean;
  cycleSmoothMode: () => void;
  showSourceControls: boolean;
  simple: boolean;
  filters: Record<string, KeyFilter>;
  cycleFor: (familyId: string) => void;
  lang: string;
  zoomStart: number;
  zoomWindow: number;
  setZoomWindow: Dispatch<SetStateAction<number>>;
  setZoomStart: Dispatch<SetStateAction<number>>;
  setZoomId: Dispatch<SetStateAction<string | null>>;
  hoveredFamily: string | null;
  setHoveredFamily: Dispatch<SetStateAction<string | null>>;
  keyboardMode: boolean;
  plotRef: RefObject<HTMLDivElement | null>;
  lastMouseY: RefObject<number | null>;
  keyboardModeRef: RefObject<boolean>;
  lastMouseNote: RefObject<number | null>;
  // Reprise de main par la souris : écrit la note active partagée et efface l'état clavier.
  onMouseTakeover: (note: number | null) => void;
};

// SubChart est déclaré au niveau module (et non imbriqué dans ComparisonChart) pour
// éviter que React ne le démonte/remonte à chaque changement d'état clavier : un
// remontage détruit le SVG Recharts au moment exact du dispatch synthétique, ce qui
// empêchait les flèches ◄ ► d'allumer la pastille.
// Only direct measurements of the current piano can be edited.
function ZoomEditPanel({ note, familyId, lang, x, y, target, targetLabel, onClose }: { note: number; familyId: string; lang: string; x: number; y: number; target?: number | undefined; targetLabel: string; onClose: () => void }) {
  const en = lang === "en";
  const initial = readDraftPair(note);
  const [value, setValue] = useState(initial ? (familyId === "wa" ? initial.wa : initial.wd) : "");
  const [error, setError] = useState<string | null>(null);
  const replaceNext = useRef(true);
  const undoValues = useRef<string[]>([]);
  const redoValues = useRef<string[]>([]);
  const [position, setPosition] = useState({ left: x + 28, top: Math.max(4, y - 100) });
  const boxRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = boxRef.current;
    const parent = box?.parentElement;
    if (!box || !parent) return;
    const place = () => {
      const width = box.getBoundingClientRect().width;
      const height = box.getBoundingClientRect().height;
      const availableRight = parent.clientWidth - x - 28;
      const availableLeft = x - 28;
      const right = availableRight >= width || availableRight >= availableLeft;
      setPosition({
        left: right ? x + 28 : x - width - 28,
        top: Math.max(4, Math.min(y - height / 2, parent.clientHeight - height - 4)),
      });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(box);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [x, y]);
  useEffect(() => {
    const outside = (event: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(event.target as Node)) onClose(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("mousedown", outside, true);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", outside, true); document.removeEventListener("keydown", escape); };
  }, [onClose]);
  if (!initial) return null;
  const commit = (candidate = value) => {
    const wd = familyId === "wa" ? initial.wd : candidate.trim();
    const wa = familyId === "wa" ? candidate.trim() : initial.wa;
    const msg = validatePair(Number(wd.replace(",", ".")), Number(wa.replace(",", ".")), en);
    if (msg) { setError(msg); replaceNext.current = true; return false; }
    if (!writeDraftPair(note, wd.replace(",", "."), wa.replace(",", "."))) {
      setError(en ? "Unable to save this measurement." : "Impossible d'enregistrer cette pesée."); return false;
    }
    return true;
  };
  const onPadKey = (key: string) => {
    setError(null);
    if (key === "NEXT") { if (commit()) onClose(); return; }
    if (key === "UNDO" || key === "REDO") {
      const source = key === "UNDO" ? undoValues : redoValues;
      const destination = key === "UNDO" ? redoValues : undoValues;
      const previous = source.current.pop();
      if (previous === undefined) return;
      destination.current.push(value);
      setValue(previous);
      replaceNext.current = true;
      return;
    }
    const next = key === "ERASE" ? keypadErase(value) : keypadEntry(value, key, replaceNext.current);
    if (next !== value) { undoValues.current.push(value); redoValues.current = []; }
    setValue(next);
    replaceNext.current = false;
    if (/^\d{2}$/.test(next) && key !== "ERASE" && commit(next)) onClose();
  };
  return (
    <div ref={boxRef} data-pdf-hide role="dialog" aria-label={en ? "Edit measurement" : "Modifier la pesée"}
      onClick={(e) => e.stopPropagation()}
      style={position}
      className="absolute z-[1100] w-[190px] rounded-md border-2 border-foreground bg-background px-3 py-2 text-xs text-foreground shadow-lg">
      <div className="mb-1 text-sm font-bold">{familyId === "wa" ? (en ? "UW (upweight)" : "PR (remontant)") : (en ? "DW (downweight)" : "PD (descendant)")}</div>
      <div className="mb-1 font-semibold" style={{ color: familyId === "wa" ? "#1f8f8b" : "#7149ab" }}><strong className="chart-tooltip-key">{noteName(note, en)}</strong> {familyId === "wa" ? "PR" : "PD"} {value} g</div>
      <div className="flex items-center gap-2">
        <span className="font-bold">{familyId === "wa" ? (en ? "UW" : "PR") : (en ? "DW" : "PD")}</span>
        <input autoFocus readOnly aria-label={familyId === "wa" ? (en ? "Upweight" : "Poids remontant") : (en ? "Downweight" : "Poids descendant")} inputMode="none" value={value}
          onFocus={() => { replaceNext.current = true; }}
          onPointerDown={(e) => { e.preventDefault(); e.currentTarget.focus(); replaceNext.current = true; }}
          onKeyDown={(e) => { e.stopPropagation(); if (/^[0-9]$/.test(e.key)) { e.preventDefault(); onPadKey(e.key); } else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); onPadKey("ERASE"); } else if (e.key === "Enter") { e.preventDefault(); if (commit()) onClose(); } else if (e.key === "Escape") onClose(); }}
          className="w-16 select-none rounded border border-input bg-background px-1 text-center text-lg font-bold text-foreground caret-transparent [-webkit-user-select:none] [-webkit-touch-callout:none]" />
        <span>g</span><Button variant="outline" size="sm" onClick={() => { if (commit()) onClose(); }}>OK</Button>
      </div>
      <div className="relative mt-2 h-[168px] w-[162.4px]"><div className="absolute left-0 top-0 origin-top-left scale-[0.7]"><OctaveKeypad onKey={onPadKey} en={en} width={232} height={240} canUndo={undoValues.current.length > 0} canRedo={redoValues.current.length > 0} /></div></div>
      {typeof target === "number" && Number.isFinite(target) && <div className="mt-2 text-chart-2">{targetLabel} : {Math.round(target)} g</div>}
      {error && <div role="alert" className="mt-2 rounded bg-[#1a1a1a] px-3 py-2 font-semibold !text-white">{error}</div>}
    </div>
  );
}

type CalculatedPoint = { family: string; x: number; y: number };
function CalculatedPointNotice({ point, lang, onClose }: { point: CalculatedPoint; lang: string; onClose: () => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [position, setPosition] = useState({ left: point.x + 12, top: point.y + 12 });
  useLayoutEffect(() => {
    const box = boxRef.current;
    const parent = box?.parentElement;
    if (!box || !parent) return;
    const place = () => {
      const width = box.offsetWidth, height = box.offsetHeight;
      const left = point.x + 12 + width <= parent.clientWidth ? point.x + 12 : point.x - width - 12;
      const top = point.y + 12 + height <= parent.clientHeight ? point.y + 12 : point.y - height - 12;
      setPosition({ left: Math.max(4, left), top: Math.max(4, top) });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(box);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [point.x, point.y]);
  useEffect(() => {
    const timer = window.setTimeout(() => closeRef.current(), 3000);
    const outside = (event: PointerEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) closeRef.current();
    };
    document.addEventListener("pointerdown", outside, true);
    return () => { window.clearTimeout(timer); document.removeEventListener("pointerdown", outside, true); };
  }, [point]);
  return <div ref={boxRef} data-pdf-hide role="tooltip" className="chart-standard-help absolute z-50" style={position}>
    {lang === "en" ? "Calculated quantity (not editable)" : "Grandeur calculée (non éditable)"}<br />
    {point.family === "fric" ? "F = (PD − PR) / 2" : "PE = (PD + PR) / 2"}
  </div>;
}

function usePostEditTooltipPause(enabled: boolean) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!enabled) { setPaused(false); return; }
    let lastMouse: { x: number; y: number } | null = null;
    let blocked = false;
    const move = (event: MouseEvent) => {
      const changed = lastMouse === null || event.clientX !== lastMouse.x || event.clientY !== lastMouse.y;
      lastMouse = { x: event.clientX, y: event.clientY };
      if (blocked && changed) { blocked = false; setPaused(false); }
    };
    const edited = (event: Event) => {
      const detail = (event as CustomEvent<{ recorded: boolean } | undefined>).detail;
      if (detail?.recorded && lastMouse !== null) { blocked = true; setPaused(true); }
    };
    const pointer = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") {
        lastMouse = null;
        if (blocked) { blocked = false; setPaused(false); }
      }
    };
    document.addEventListener("mousemove", move, true);
    document.addEventListener("pointerdown", pointer, true);
    window.addEventListener(DRAFT_EDITED_EVENT, edited);
    return () => {
      document.removeEventListener("mousemove", move, true);
      document.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener(DRAFT_EDITED_EVENT, edited);
    };
  }, [enabled]);
  return paused;
}

function ZoomUndoControl({ lang, onUndo, onPending }: { lang: string; onUndo: () => void; onPending: (note: number | null) => void }) {
  const visible = useContext(ChartVisibility);
  const [note, setNote] = useState<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoRef = useRef(onUndo);
  undoRef.current = onUndo;
  const pendingRef = useRef(onPending);
  pendingRef.current = onPending;
  const undo = () => { if (undoZoomEdit()) undoRef.current(); setNote(null); pendingRef.current(null); };
  useEffect(() => {
    const refresh = (event: Event) => {
      const detail = (event as CustomEvent<{ note: number; recorded: boolean } | undefined>).detail;
      if (detail?.recorded && visible && canUndoZoomEdit()) {
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        setNote(detail.note);
        pendingRef.current(detail.note);
        timerRef.current = setTimeout(() => { setNote(null); pendingRef.current(null); timerRef.current = null; }, 5000);
      } else if (!detail?.recorded || !canUndoZoomEdit()) {
        setNote(null);
        pendingRef.current(null);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (!visible || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== "z") return;
      event.preventDefault(); event.stopPropagation();
      if (undoZoomEdit()) undoRef.current();
      setNote(null);
      pendingRef.current(null);
    };
    window.addEventListener(DRAFT_EDITED_EVENT, refresh);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener(DRAFT_EDITED_EVENT, refresh);
      window.removeEventListener("keydown", onKey, true);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      pendingRef.current(null);
    };
  }, [visible]);
  if (!visible || note === null) return null;
  const midi = Math.round(note) + 20;
  const names = lang === "en" ? NOTE_NAMES_EN : NOTE_NAMES_FR;
  const name = `${names[midi % 12] ?? ""}${Math.floor(midi / 12) - 1}`;
  return <Button data-pdf-hide variant="outline" type="button" className="absolute left-1/2 top-2 z-[1100] -translate-x-1/2 bg-card" aria-label={lang === "en" ? `Undo ${name}` : `Annuler la retouche ${name}`} title={lang === "en" ? "Undo last edit (Ctrl+Z)" : "Annuler la dernière retouche (Ctrl+Z)"} onPointerDown={event => event.stopPropagation()} onTouchStart={event => event.stopPropagation()} onTouchEnd={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); undo(); }}>Undo {name}</Button>;
}

function SelectedZoomDot({ note, lines, data, tolerance, xAxisMap, yAxisMap }: GuideChartProps & { note: number; lines: LineDef[]; data: ChartPoint[]; tolerance: number | null }) {
  const xScale = xAxisMap?.["main"]?.scale;
  const yScale = Object.values(yAxisMap ?? {}).find(axis => typeof axis?.scale === "function")?.scale;
  const point = data.find(p => p.key === note);
  if (!point || !xScale || !yScale) return null;
  return <g pointerEvents="none">{lines.filter(line => !line.hidden).map(line => {
    const value = point[line.dataKey];
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    const x = xScale(note), y = yScale(value);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const key = stdKeyFor(line.dataKey);
    const target = key ? Number((point as Record<string, unknown>)[key]) : NaN;
    const out = typeof tolerance === "number" && Number.isFinite(target) && Math.abs(value - target) > tolerance;
    return <circle key={line.dataKey} cx={x} cy={y} r={9} fill={out ? "#dc2626" : line.color} stroke="#ffffff" strokeWidth={2} />;
  })}</g>;
}

function FirstZoomDots({ lines, data, domainX, xAxisMap, yAxisMap, tolerance, onHover, onSelect }: GuideChartProps & {
  lines: LineDef[]; data: ChartPoint[]; domainX: [number, number]; tolerance: number | null;
  onHover: (key: SeriesKey) => void; onSelect: (key: SeriesKey, note: number, x: number, y: number) => void;
}) {
  const xScale = xAxisMap?.["main"]?.scale;
  const yScale = Object.values(yAxisMap ?? {}).find(axis => typeof axis?.scale === "function")?.scale;
  if (!xScale || !yScale) return null;
  return <g>{lines.filter(line => !line.hidden && line.real).map(line => {
    const point = data[firstDefinedIndexIn(data, line.dataKey, ...domainX)];
    const value = point?.[line.dataKey];
    if (!point || typeof value !== "number") return null;
    const x = xScale(point.key), y = yScale(value);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return <ZoomDot enlarge={line.dataKey.startsWith("wdCur") || line.dataKey.startsWith("waCur")} key={line.dataKey} cx={x} cy={y} value={value} payload={point} stroke={line.color}
      tol={tolerance} stdKey={stdKeyFor(line.dataKey)} onHover={() => onHover(line.dataKey)}
      onEdit={(note, px, py) => onSelect(line.dataKey, note, px, py)} />;
  })}</g>;
}

function chartGeometry(lines: LineDef[], data: ChartPoint[], domainX: [number, number], keyFilter: KeyFilter, zoomed: boolean) {
  const groupedShift = !zoomed && keyFilter === "all" ? 30 : 0;
  const chartShift = zoomed ? 0 : keyFilter === "all" ? -30 : -10;
  const nameWidth = Math.ceil(Math.max(0, ...lines.filter(line => firstDefinedIndexIn(data, line.dataKey, ...domainX) >= 0).map(line => estimateEndLabelWidth(line.shortName))));
  // Six pixels au bord, le nom complet, puis 32 px pour les graduations Y.
  // Les 44 px de YAxis sont déjà ajoutés par Recharts à la marge.
  const chartLeftMargin = Math.max(0, nameWidth + 6 + 32 - chartShift - 44);
  return { groupedShift, chartShift, chartLeftMargin, axisShift: 0 };
}

function ChartHelpLines({ text }: { text: string }) {
  return <ul className="m-0 list-disc space-y-1 pl-4 whitespace-normal">{text.split("\n").map(line => <li key={line}>{line}</li>)}</ul>;
}

function CurveNameHelp({ lang }: { lang: string }) {
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen}><PopoverTrigger asChild><button type="button" data-pdf-hide aria-label={lang === "en" ? "Curve visibility help" : "Aide à l’affichage des courbes"} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} className="zoom-info bg-white p-2"><Info size={17} /></button></PopoverTrigger><PopoverContent align="end" onOpenAutoFocus={event => event.preventDefault()} className="chart-standard-help z-[150]"><ChartHelpLines text={lang === "en" ? "Click a curve name left of the Y axis to show or hide it.\nSwitch to Zoom mode to edit" : "Cliquez sur un nom à gauche de l’axe Y pour afficher ou masquer sa courbe.\nPassez en mode Zoom pour éditer"} /></PopoverContent></Popover>;
}

function CombinedChart({ data, lang, smoothMode, onSmooth, keyFilter, sideMargin }: { data: ChartPoint[]; lang: string; smoothMode: string; onSmooth: () => void; keyFilter: KeyFilter; sideMargin: number }) {
  const [off, setOff] = useState<Record<string, boolean>>({});
  const [showZoomHelp, setShowZoomHelp] = useState(false);
  const [alertsOn, setAlertsOn] = useState(true);
  const [hoveredCurve, setHoveredCurve] = useState<string | null>(null);
  const { corridorG } = usePreferences();
  // Même règle que les graphiques individuels : pastille rouge au-delà de la tolérance autour de la cible.
  const outOfTolerance = (key: string, point: ChartPoint) => {
    const stdKey = stdKeyFor(key);
    const value = Number((point as Record<string, unknown>)[key]);
    const std = stdKey ? Number((point as Record<string, unknown>)[stdKey]) : NaN;
    return alertsOn && corridorG > 0 && Number.isFinite(value) && Number.isFinite(std) && Math.abs(value - std) > corridorG;
  };
  const [zoomed, setZoomed] = useState(false);
  const [windowSize, setWindowSize] = useState(44);
  const zoomContainerRef = useRef<HTMLDivElement>(null);
  const chartVisible = useContext(ChartVisibility);
  const [start, setStart] = useState(1);
  useEffect(() => {
    const node = zoomContainerRef.current;
    if (!node || !zoomed || !chartVisible) return;
    const move = (step: number) => {
      setShowZoomHelp(false);
      setStart(value => Math.max(1, Math.min(89 - windowSize, value + step)));
    };
    const onWheel = (event: WheelEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      event.preventDefault();
      move((event.deltaY !== 0 ? event.deltaY : event.deltaX) * 0.05);
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      move(event.key === "ArrowRight" ? 1 : -1);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      node.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
    };
  }, [zoomed, windowSize, chartVisible]);
  const [calculated, setCalculated] = useState<CalculatedPoint | null>(null);
  const [edit, setEdit] = useState<{ note: number; x: number; y: number; family: string } | null>(null);
  const [undoPoint, setUndoPoint] = useState<{ note: number; family: string } | null>(null);
  const selectedPoint = edit ?? undoPoint;
  const tooltipPaused = usePostEditTooltipPause(zoomed);
  const selectPoint = (id: string, note: number, x: number, y: number) => {
    setCalculated(null); setEdit(null);
    if (id === "fric" || id === "bal") setCalculated({ family: id, x, y });
    else if (zoomed) setEdit({ note, x, y, family: id });
  };
  const curves = [
    { id: "wd", key: "wdCur", label: lang === "en" ? "DW (downweight)" : "PD (descendant)", color: "#7149ab" },
    { id: "wa", key: "waCur", label: lang === "en" ? "UW (upweight)" : "PR (remontant)", color: "#1f8f8b" },
    { id: "fric", key: "fricCur", label: lang === "en" ? "F (friction)" : "F (friction)", color: "#b7791f" },
    { id: "bal", key: "balCur", label: lang === "en" ? "BW (balance weight)" : "PE (équilibre)", color: "#2563eb" },
  ];
  const domainX: [number, number] = zoomed ? [Math.min(start, 89 - windowSize), Math.min(start, 89 - windowSize) + windowSize - 1] : [-3, 88];
  const labelLines: LineDef[] = curves.map(c => ({ dataKey: c.key as SeriesKey, name: c.label, shortName: c.label, color: c.color, hidden: !!off[c.id] }));
  const { groupedShift, chartShift, chartLeftMargin, axisShift } = chartGeometry(labelLines, data, domainX, keyFilter, zoomed);
  return <div ref={zoomContainerRef} className={zoomed ? "fixed inset-0 z-[110] overflow-hidden bg-card p-6" : undefined}><Frame title={lang === "en" ? "Current piano" : "Piano actuel"} dataFrame="combined" className={zoomed ? "chart-zoom-frame h-[calc(100vh-140px)] !pt-2 [@media(pointer:fine)]:xl:mx-auto [@media(pointer:fine)]:xl:w-3/4" : "h-[400px] !pt-2"}>
    {zoomed && <ZoomUndoControl lang={lang} onUndo={() => setEdit(null)} onPending={note => setUndoPoint(note !== null && edit ? { note, family: edit.family } : null)} />}
    <div className="zoom-command-bar absolute right-3 top-2 z-50 flex gap-2">{zoomed ? <><Popover open={showZoomHelp} onOpenChange={setShowZoomHelp}><PopoverTrigger asChild><button type="button" aria-label={lang === "en" ? "Zoom navigation help" : "Aide à la navigation du zoom"} onMouseEnter={() => setShowZoomHelp(true)} onMouseLeave={() => setShowZoomHelp(false)} className="zoom-info bg-white p-2"><Info size={17} /></button></PopoverTrigger><PopoverContent align="end" onOpenAutoFocus={event => event.preventDefault()} className="chart-standard-help z-[150]"><ChartHelpLines text={lang === "en" ? "Click a curve name left of the Y axis to show or hide it.\nClick a PD or PR point to edit.\nThe left/right arrows or mouse wheel move the displayed keys.\n+ and − change the zoom width." : "Cliquez sur un nom à gauche de l’axe Y pour afficher ou masquer sa courbe.\nCliquez sur une pastille PD ou PR pour retoucher la mesure.\nLes flèches ◄ ► du clavier ou la molette déplacent les touches affichées.\n+ et − règlent la largeur du zoom."} /></PopoverContent></Popover><Button variant="outline" onClick={() => setWindowSize(n => Math.min(88, n + 22))}>−</Button><Button variant="outline" onClick={() => setWindowSize(n => Math.max(22, n - 22))}>+</Button><Button variant="outline" aria-label={lang === "en" ? "Close zoom" : "Quitter le zoom"} onClick={() => { setZoomed(false); setEdit(null); setCalculated(null); }}><CloseIcon /></Button></> : <><CurveNameHelp lang={lang} /><button type="button" aria-label={lang === "en" ? "Zoom 4 IN 1" : "Zoom 4 EN 1"} className="rounded-full border border-black bg-white p-1" onClick={() => setZoomed(true)}><MagnifyIcon /></button></>}</div>
    <div className="relative h-[300px] w-full lg:h-[calc(100%_-_2.5rem)]" style={zoomed ? undefined : { left: chartShift, width: `calc(100% + ${-chartShift}px)` }}>
      {calculated && <CalculatedPointNotice point={calculated} lang={lang} onClose={() => setCalculated(null)} />}
      {edit && <ZoomEditPanel key={`${edit.family}-${edit.note}`} note={edit.note} x={edit.x} y={edit.y} familyId={edit.family} lang={lang} targetLabel="" onClose={() => setEdit(null)} />}
      <MeasuredChartContainer><ComposedChart data={data} margin={{ top: zoomed ? 36 : 22, right: Math.max(sideMargin, 85) + groupedShift, bottom: 15, left: chartLeftMargin }}>
      <Customized component={(props: unknown) => <EndLabels {...(props as GuideChartProps)} lines={labelLines} data={data} domainX={domainX} colors={new Map(labelLines.map(line => [line.dataKey, line.color]))} rightMargin={Math.max(sideMargin, 85) + groupedShift} layer="connectors" />} />
      {alertsOn && corridorG > 0 && curves.filter(c => !off[c.id]).map(c => {
        const targetKey = stdKeyFor(c.key);
        return targetKey ? renderToleranceBand(targetKey as keyof ChartPoint, corridorG, smoothMode) : null;
      })}
      <XAxis xAxisId="main" type="number" dataKey="key" domain={domainX} allowDataOverflow hide allowDuplicatedCategory={false} />
      <XAxis xAxisId="topAxis" type="number" dataKey="key" domain={domainX} allowDataOverflow orientation="top" height={15} axisLine={false} tickLine={false} ticks={zoomed ? DO_POSITIONS.filter(k => k >= domainX[0] && k <= domainX[1]) : DO_POSITIONS} tick={<CustomTickTop dy={-6} />} allowDuplicatedCategory={false} />
      <YAxis width={44} tickMargin={8} allowDataOverflow domain={[0, 65]} ticks={Array.from({ length: 14 }, (_, i) => i * 5)} allowDecimals={false} tick={{ fontSize: 10, fill: "var(--technical-border)", dx: -axisShift }} axisLine={{ stroke: "#111827", transform: `translate(${-axisShift},0)` }} tickLine={{ stroke: "#111827", transform: `translate(${-axisShift},0)` }} />
      <Customized component={(props: unknown) => <HorizontalGuides {...(props as GuideChartProps)} ticks={Array.from({ length: 12 }, (_, i) => (i + 1) * 5)} axisShift={axisShift} />} />
      {DO_POSITIONS.map(n => <ReferenceLine xAxisId="main" key={n} x={n} stroke="#9ca3af" strokeWidth={1.4} />)}
      <Tooltip isAnimationActive={false} cursor={{ stroke: "#000" }} content={({ active, payload, label }) => {
        const valid = (payload ?? []).filter(entry => typeof entry.value === "number" && Number.isFinite(entry.value) && curves.some(curve => curve.key === entry.dataKey && !off[curve.id]));
        if (edit || calculated || tooltipPaused || !active || valid.length === 0) return null;
        return <div className="chart-standard-help"><b className="chart-tooltip-key">{noteName(Number(label), lang === "en")}</b>{valid.map(entry => <div key={String(entry.dataKey)} style={{ color: entry.color, fontWeight: entry.dataKey === hoveredCurve ? 800 : 400 }}>{entry.name} : {entry.dataKey === "wdCur" || entry.dataKey === "waCur" ? Math.round(Number(entry.value)) : Number(entry.value).toFixed(1)} g</div>)}</div>;
      }} allowEscapeViewBox={{ x: true, y: true }} wrapperStyle={{ pointerEvents: "none", zIndex: 1000 }} />
      {curves.map(c => <Line xAxisId="main" key={c.id} dataKey={c.key} name={c.label} type={smoothMode === "real" ? "linear" : "monotone"} stroke={c.color} hide={!!off[c.id]} strokeWidth={2} dot={(props: { cx?: number; cy?: number; payload?: ChartPoint }) => typeof props.cx === "number" && typeof props.cy === "number" && props.payload ? <circle cx={props.cx} cy={props.cy} r={(zoomed ? 4 : 2) * (outOfTolerance(c.key, props.payload) ? 1.25 : 1)} fill={outOfTolerance(c.key, props.payload) ? "#dc2626" : c.color} onMouseEnter={() => setHoveredCurve(c.key)} onMouseLeave={() => setHoveredCurve(null)} onPointerDown={() => setHoveredCurve(c.key)} onClick={e => { e.stopPropagation(); selectPoint(c.id, props.payload!.key, props.cx!, props.cy!); }} /> : <g />} activeDot={c.id === "fric" || c.id === "bal" ? false : (props: { cx?: number; cy?: number; payload?: ChartPoint }) => typeof props.cx === "number" && typeof props.cy === "number" && props.payload ? <circle cx={props.cx} cy={props.cy} r={zoomed ? 9 : 6} fill={outOfTolerance(c.key, props.payload) ? "#dc2626" : c.color} onMouseEnter={() => setHoveredCurve(c.key)} onMouseLeave={() => setHoveredCurve(null)} onPointerDown={() => setHoveredCurve(c.key)} onClick={e => { e.stopPropagation(); selectPoint(c.id, props.payload!.key, props.cx!, props.cy!); }} /> : <g />} connectNulls isAnimationActive={false} />)}
      {zoomed && <Customized component={(props: unknown) => <FirstZoomDots {...(props as GuideChartProps)} lines={labelLines.map(line => ({ ...line, real: true }))} data={data} domainX={domainX} tolerance={alertsOn ? corridorG : null} onHover={setHoveredCurve} onSelect={(key, note, x, y) => { const curve = curves.find(c => c.key === key); if (curve) selectPoint(curve.id, note, x, y); }} />} />}
      <Customized component={(props: unknown) => <EndLabels {...(props as GuideChartProps)} lines={labelLines} data={data} domainX={domainX} colors={new Map(labelLines.map(line => [line.dataKey, line.color]))} rightMargin={Math.max(sideMargin, 85) + groupedShift} layer="labels" onToggle={key => { const curve = curves.find(c => c.key === key); if (curve) setOff(previous => ({ ...previous, [curve.id]: !previous[curve.id] })); }} />} />
      {zoomed && selectedPoint && <Customized component={(props: unknown) => <SelectedZoomDot {...(props as GuideChartProps)} note={selectedPoint.note} lines={labelLines.filter(line => line.dataKey === (selectedPoint.family === "wa" ? "waCur" : "wdCur"))} data={data} tolerance={alertsOn ? corridorG : null} />} />}
    </ComposedChart></MeasuredChartContainer></div>

    {zoomed && (["left", "right"] as const).map(side => (side === "left" ? domainX[0] > 1 : domainX[1] < 88) && <Button key={side} variant="ghost" type="button" aria-label={side === "left" ? (lang === "en" ? "Scroll left" : "Défiler à gauche") : (lang === "en" ? "Scroll right" : "Défiler à droite")} onClick={() => setStart(n => Math.max(1, Math.min(89 - windowSize, n + (side === "left" ? -11 : 11))))} className={`zoom-side-arrow absolute ${side === "left" ? "left-1" : "right-1"} top-1/2 z-50 h-11 w-9 -translate-y-1/2 p-0 text-chart-ink [&_svg]:!h-[21.6px] [&_svg]:!w-[19.2px]`}><svg aria-hidden="true" width="19.2" height="21.6" viewBox="0 0 16 18"><polygon points={side === "left" ? "15,1 15,17 1,9" : "1,1 1,17 15,9"} fill="currentColor" /></svg></Button>)}
    <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2">
      <AlertToleranceControl on={alertsOn} onToggle={() => setAlertsOn(v => !v)} zoomed={zoomed} lang={lang} />
      <button type="button" className="app-command rounded-full border border-black bg-command-surface px-3 py-2 text-xs font-semibold !text-black" onClick={onSmooth}>{lang === "en" ? "Mode: " : "Mode : "}<span className="chart-command-value">{smoothMode === "real" ? (lang === "en" ? "Raw" : "Réel") : smoothMode === "smooth" ? (lang === "en" ? "Smoothed" : "Lissé") : (lang === "en" ? "Smoothed+" : "Lissé+")}</span></button>
    </div>
  </Frame></div>;
}

function SubChart({ family, zoomed = false, ctx }: { family: (typeof FAMILIES)[number]; zoomed?: boolean; ctx: SubChartCtx }) {
  const { chartData, rawChartData, keyFilter: baseKeyFilter, comparisonLabel, comparisonShort, currentBaseName, autoDomain, sideMargin, csvActive, targetLabel, onCycleKeyFilter, smoothMode, cycleSmoothMode, showSourceControls, simple, filters, cycleFor, lang, zoomStart, setZoomStart, setZoomId, hoveredFamily, setHoveredFamily, keyboardMode, plotRef, lastMouseY, keyboardModeRef, lastMouseNote, onMouseTakeover, zoomWindow: ZOOM_WINDOW, setZoomWindow } = ctx;
  const dashboard = useContext(ChartDashboard);
  const explicitBilan = useContext(BilanChartPresentation);
  const bilanPresentation = useContext(ChartDashboard) || explicitBilan;
  const presentationSimple = simple || dashboard;
  const [showZoomHelp, setShowZoomHelp] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [calculatedPoint, setCalculatedPoint] = useState<CalculatedPoint | null>(null);
  // Interrupteurs ON/OFF des trois courbes, propres à la session de zoom.
  // Option A : touche ouverte en édition dans le zoom.
  const [editNote, setEditNote] = useState<{ note: number; x: number; y: number } | null>(null);
  const [undoNote, setUndoNote] = useState<number | null>(null);
  const selectedNote = editNote?.note ?? undoNote;
  const tooltipPaused = usePostEditTooltipPause(zoomed);
  const closeEdit = useCallback(() => setEditNote(null), []);
  const [curveOff, setCurveOff] = useState<Partial<Record<SeriesKey, boolean>>>({});
  // Réglage N/B strictement indépendant pour chaque cadre graphique.
  const keyFilter = filters[family.id] ?? baseKeyFilter;
  const bwLabel = bwLabelFor(keyFilter, lang);
  // Renommage dynamique de la courbe de référence : "Import CSV" (bleu) ou "Cloud" (orange),
  // scindée en blanches / noires quand la vue éclatée est active.
  const referenceLines = comparisonLinesFor(family.id, keyFilter, comparisonLabel, comparisonShort, csvActive);
  const otherLines = family.lines.filter((line) => line.name !== "Cloud")
    .map(line => ({ ...line, name: lang === "en" ? "Standard target" : "Cible standard", shortName: lang === "en" ? "Standard target" : "Cible standard" }));
  const currentLines = currentLinesFor(family.id, keyFilter, currentBaseName);
  const lines = [...currentLines, ...referenceLines, ...otherLines].map(line => ({ ...line, hidden: !!curveOff[line.dataKey] }));
  // Chaque courbe est ancrée sur SON propre premier / dernier point défini
  // (indispensable en vue éclatée où blanches et noires ne partagent pas les mêmes index).
  const start = zoomed ? zoomStart : 1;
  const swipeX = useRef<number | null>(null);
  // Même géométrie sur Résultats et Comparer : hors zoom, le domaine démarre
  // avant la touche 1 afin de préserver l'espace entre l'axe et les courbes.
  const domainX: [number, number] = zoomed ? [start, start + ZOOM_WINDOW - 1] : [-3, 88];
  const DotComp = zoomed ? ZoomDot : SampleDot;
  const { corridorG, bilanRedKeys, handedness } = usePreferences();
  const [touchTooltip, setTouchTooltip] = useState(false);
  const [alertsOn, setAlertsOn] = useState(true);
  const tolOn = alertsOn && (!simple || bilanRedKeys) && corridorG > 0;
  const title = familyTitle(family.id, lang, family.title);
  // Domaine vertical FIGÉ sur le mode groupé : l'échelle et ses graduations ne
  // sont jamais recalculées quand l'artisan bascule N/B (groupé, séparé,
  // blanches seules, noires seules).
  const groupedLines = [
    ...currentLinesFor(family.id, "all", currentBaseName),
    ...comparisonLinesFor(family.id, "all", comparisonLabel, comparisonShort, csvActive),
    ...otherLines,
  ];
  // Zoom : échelle verticale calée sur les seules notes visibles dans la fenêtre.
  const zoomFirst = zoomed ? zoomStart : 1;
  const domainPoints = zoomed
    ? chartData.filter((point) => Number(point.key) >= zoomFirst && Number(point.key) <= zoomFirst + ZOOM_WINDOW - 1)
    : chartData;
  const measuredDomain = paddedDomain(
    (domainPoints.length ? domainPoints : chartData).flatMap((point) =>
      groupedLines.filter((line) => !line.hidden).map((line) => point[line.dataKey] as number | null),
    ),
  );
  // Même graduation de 3 g dans Bilan et Atelier, indépendante de la tolérance.
  const bilanLower = Math.floor(measuredDomain[0] / 3) * 3;
  const bilanUpper = Math.ceil(measuredDomain[1] / 3) * 3;
  const yDomain = [bilanLower, bilanUpper] as [number, number];
  const yTicks = Array.from({ length: Math.round((bilanUpper - bilanLower) / 3) + 1 }, (_, i) => bilanLower + i * 3);
  const guideTicks = yTicks.slice(1, -1);
  // Compenser la translation du bloc dans la marge réservée aux noms.
  const { groupedShift, chartShift, chartLeftMargin, axisShift } = chartGeometry(lines, chartData, domainX, keyFilter, zoomed);

  const canvas = useMemo(() => (
        <MeasuredChartContainer>
          <ComposedChart
            data={chartData}
            onMouseMove={(state: { activeLabel?: string | number }) => {
              // Verrou lu sur le ref (synchrone) et non sur l'état React.
              if (keyboardModeRef.current) return;
              const note = Number(state?.activeLabel);
              if (Number.isFinite(note)) onMouseTakeover(note);
            }}
            onMouseLeave={() => { setHoveredFamily(null); }}
            // Anti-chevauchement : la marge droite garantit toujours la place
            // du libellé « Moy: xx.xg » déporté de 25 px + sa ligne de rappel,
            // la marge gauche celle des noms courts.
            margin={{ top: zoomed ? 36 : 22, right: Math.max(sideMargin, 85) + groupedShift, bottom: 15, left: chartLeftMargin }}
          >
            {bilanPresentation && <>
              <ReferenceArea xAxisId="main" x1={1} x2={28} fill="var(--bilan-panel)" fillOpacity={1} stroke="none" />
              <ReferenceArea xAxisId="main" x1={65} x2={88} fill="var(--bilan-panel)" fillOpacity={1} stroke="none" />
            </>}
            <Customized component={(props: unknown) => (
              <EndLabels {...(props as GuideChartProps)} lines={lines} data={chartData} domainX={domainX}
                colors={new Map(lines.map((line) => [line.dataKey, autoDomain
                  ? line.color === "#1a1a1a" ? "#4b5563" : line.color === "#B45309" ? "#B45309" : "#111827"
                  : line.color]))}
                rightMargin={Math.max(sideMargin, 85) + groupedShift} layer="connectors" />
            )} />
            {alertsOn && corridorG > 0 && !otherLines.every(line => curveOff[line.dataKey]) && renderToleranceBand(
              family.id === "wd" ? "tolWd" : family.id === "wa" ? "tolWa" : family.id === "bal" ? "tolBal" : "tolFric",
              corridorG, smoothMode
            )}
            <XAxis xAxisId="main" dataKey="key" type="number" domain={domainX} allowDataOverflow hide allowDuplicatedCategory={false} />
            <XAxis xAxisId="topAxis" dataKey="key" type="number" domain={domainX} allowDataOverflow orientation="top" height={15} axisLine={false} tickLine={false} ticks={zoomed ? DO_POSITIONS.filter((k) => k >= domainX[0] && k <= domainX[1]) : DO_POSITIONS} tick={<CustomTickTop dy={-6} />} allowDuplicatedCategory={false} />
            {/* Axe commun aux deux pages : même domaine, mêmes graduations et
                même translation que les lignes horizontales. */}
            <YAxis
              width={44}
              allowDataOverflow
              tickMargin={8}
              domain={yDomain}
              ticks={yTicks}
              allowDecimals={false}
              tick={{ fontSize: 10, fill: "var(--technical-border)", dx: -axisShift }}
              axisLine={{ stroke: "#111827", transform: `translate(${-axisShift},0)` }}
              tickLine={{ stroke: "#111827", transform: `translate(${-axisShift},0)` }}
            />

            {/* Lignes de repère horizontales : géométrie brute imposée —
                début à 5 px à droite de l'axe vertical, fin à 5 px à gauche du
                repère vertical de la touche 88. Hors première et dernière
                graduation. */}
            {guideTicks.length > 0 && (
              <Customized
                component={(props: unknown) => (
                  <HorizontalGuides
                    {...(props as GuideChartProps)}
                    ticks={guideTicks}
                    axisShift={axisShift}
                  />
                )}
              />
            )}




            {DO_POSITIONS.map((position) => <ReferenceLine key={position} xAxisId="main" x={position} stroke="#9ca3af" strokeWidth={1.4} />)}

            {/* Fenêtre flottante native : une seule bulle par touche, toutes courbes confondues. */}
            <Tooltip
              trigger="hover"
              content={editNote !== null || calculatedPoint !== null || tooltipPaused ? () => null : <CustomTooltipContent chartData={chartData} rawChartData={rawChartData} familyId={family.id} hoveredKey={hoveredKey} rich={!simple} />}
              cursor={{ stroke: "#000000", strokeWidth: 1.4 }}
              allowEscapeViewBox={{ x: true, y: true }}
              reverseDirection={{ x: touchTooltip && handedness === "right", y: false }}
              wrapperStyle={{ pointerEvents: "none", zIndex: 1000 }}
              isAnimationActive={false}
              offset={24}
            />

            {lines.map((line) => {
              // Page Résultats + captures PDF : rendu strictement noir & blanc
              // (aucune couleur bleue / verte / orange / violette résiduelle).
              const color = autoDomain
                ? line.dashed && line.color === "#B45309"
                  ? "#B45309"
                  : line.color === "#1a1a1a"
                    ? "#4b5563"
                    : "#111827"
                : line.color;
              return (
              <Line
                key={line.dataKey}
                xAxisId="main"
                type={smoothMode === "real" ? "linear" : "monotone"}
                dataKey={line.dataKey}
                name={line.name}
                onMouseEnter={() => setHoveredKey(line.dataKey)}
                onMouseLeave={() => setHoveredKey(null)}
                hide={!!line.hidden}
                stroke={color}
                strokeWidth={2}
                strokeDasharray={line.dashed && !line.hidden ? "5 5" : undefined}
                activeDot={line.hidden || family.id === "fric" || family.id === "bal" ? false : (dotProps: { cx?: number; cy?: number; value?: number | null; payload?: Record<string, unknown> }) => {
                  const sk = tolOn ? stdKeyFor(String(line.dataKey)) : null;
                  const std = sk && dotProps.payload ? Number(dotProps.payload[sk]) : NaN;
                  const out = typeof dotProps.value === "number" && Number.isFinite(std) && Math.abs(dotProps.value - std) > corridorG;
                  if (typeof dotProps.cx !== "number" || typeof dotProps.cy !== "number") return <g />;
                  if (zoomed && !isCurrentKey(line.dataKey)) return <g />;
                  return <circle onMouseEnter={() => setHoveredKey(line.dataKey)} onPointerDown={() => setHoveredKey(line.dataKey)} cx={dotProps.cx} cy={dotProps.cy} r={zoomed ? 9 : 5} fill={out ? "#dc2626" : color} stroke="#ffffff" strokeWidth={2}
                    onClick={zoomed && isCurrentKey(line.dataKey) ? (event) => {
                      event.stopPropagation();
                      const note = Number(dotProps.payload?.["key"]);
                      if (!Number.isFinite(note)) return;
                      setCalculatedPoint(null); setEditNote({ note, x: dotProps.cx ?? 0, y: dotProps.cy ?? 0 });
                    } : undefined} />;
                }}
                dot={line.real ? <DotComp enlarge={zoomed && isCurrentKey(line.dataKey) && (family.id === "wd" || family.id === "wa")} onHover={() => setHoveredKey(line.dataKey)} tol={tolOn ? corridorG : null} stdKey={stdKeyFor(String(line.dataKey))} {...(zoomed && isCurrentKey(line.dataKey) ? { onEdit: (note: number, x: number, y: number) => { if (family.id === "fric" || family.id === "bal") { setEditNote(null); setCalculatedPoint({ family: family.id, x, y }); } else { setCalculatedPoint(null); setEditNote({ note, x, y }); } } } : {})} /> : false}
                connectNulls={true}
                isAnimationActive={false}
              />
              );
            })}
            {zoomed && <Customized component={(props: unknown) => <FirstZoomDots {...(props as GuideChartProps)} lines={lines} data={chartData} domainX={domainX} tolerance={tolOn ? corridorG : null} onHover={setHoveredKey} onSelect={(key, note, x, y) => {
              if (!isCurrentKey(key)) return;
              if (family.id === "fric" || family.id === "bal") { setEditNote(null); setCalculatedPoint({ family: family.id, x, y }); }
              else { setCalculatedPoint(null); setEditNote({ note, x, y }); }
            }} />} />}
            <Customized component={(props: unknown) => (
              <EndLabels {...(props as GuideChartProps)} lines={lines} data={chartData} domainX={domainX}
                colors={new Map(lines.map((line) => [line.dataKey, autoDomain
                  ? line.color === "#1a1a1a" ? "#4b5563" : line.color === "#B45309" ? "#B45309" : "#111827"
                  : line.color]))}
                rightMargin={Math.max(sideMargin, 85) + groupedShift} layer="labels"
                onToggle={key => setCurveOff(previous => ({ ...previous, [key]: !previous[key] }))} />
            )} />
            {zoomed && selectedNote !== null && (family.id === "wd" || family.id === "wa") && <Customized component={(props: unknown) => <SelectedZoomDot {...(props as GuideChartProps)} note={selectedNote} lines={lines.filter(line => isCurrentKey(line.dataKey))} data={chartData} tolerance={tolOn ? corridorG : null} />} />}

          </ComposedChart>
        </MeasuredChartContainer>
  ), [chartData, rawChartData, keyFilter, comparisonLabel, comparisonShort, currentBaseName, autoDomain, sideMargin, csvActive, targetLabel, smoothMode, simple, zoomed, start, ZOOM_WINDOW, curveOff, editNote, selectedNote, calculatedPoint, tooltipPaused, tolOn, alertsOn, corridorG, touchTooltip, handedness, lang, bilanPresentation, hoveredKey]);




  return (
    <Frame
      dataFrame={family.id}
      title={title}
      onClick={zoomed && showZoomHelp ? () => setShowZoomHelp(false) : undefined}
      onWheelCapture={zoomed && showZoomHelp ? () => setShowZoomHelp(false) : undefined}
      onTouchStart={zoomed ? (e) => { swipeX.current = e.touches[0]?.clientX ?? null; } : undefined}
      onTouchEnd={zoomed ? (e) => {
        const x0 = swipeX.current; swipeX.current = null;
        const x1 = e.changedTouches[0]?.clientX;
        if (x0 == null || x1 == null || Math.abs(x1 - x0) < 40) return;
        const steps = Math.max(1, Math.round(Math.abs(x1 - x0) / 25));
        setZoomStart((v) => Math.min(88 - ZOOM_WINDOW + 1, Math.max(1, Math.round(v) + (x1 < x0 ? steps : -steps))));
      } : undefined}
      className={`${zoomed ? "chart-zoom-frame h-[calc(100vh-140px)] !pt-2 [@media(pointer:fine)]:xl:mx-auto [@media(pointer:fine)]:xl:w-3/4" : ctx.tall ? "h-[720px] !pt-2" : "h-[300px] !pt-2"} ${!zoomed && hoveredFamily === family.id ? "z-20" : "z-0"}`}
    >
      {zoomed && <ZoomUndoControl lang={lang} onUndo={closeEdit} onPending={setUndoNote} />}
      {zoomed && (
        <div data-pdf-hide className="zoom-command-bar absolute right-3 top-2 z-50 flex items-center gap-3" onPointerDown={(event) => event.stopPropagation()} onTouchStart={(event) => event.stopPropagation()} onTouchEnd={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
          <Popover open={showZoomHelp} onOpenChange={setShowZoomHelp}><PopoverTrigger asChild><button type="button" aria-label={lang === "en" ? "Zoom navigation help" : "Aide à la navigation du zoom"} onMouseEnter={() => setShowZoomHelp(true)} onMouseLeave={() => setShowZoomHelp(false)} className="zoom-info bg-white p-2"><Info size={17} /></button></PopoverTrigger><PopoverContent align="end" onOpenAutoFocus={event => event.preventDefault()} className="chart-standard-help z-[150]"><ChartHelpLines text={lang === "en" ? "Click a curve name left of the Y axis to show or hide it.\nClick a curve point to edit.\nThe left/right arrows or mouse wheel move the displayed keys.\n+ and − change the zoom width." : "Cliquez sur un nom à gauche de l’axe Y pour afficher ou masquer sa courbe.\nCliquez sur une pastille pour retoucher la mesure.\nLes flèches ◄ ► du clavier ou la molette déplacent les touches affichées.\n+ et − règlent la largeur du zoom."} /></PopoverContent></Popover>
          {(["-", "+"] as const).map((sign) => {
            const idx = ZOOM_STEPS.indexOf(ZOOM_WINDOW as (typeof ZOOM_STEPS)[number]);
            const nextIdx = sign === "-" ? idx + 1 : idx - 1;
            const next = ZOOM_STEPS[nextIdx];
            return (
              <Button variant="outline" key={sign} type="button" disabled={next === undefined} aria-label={sign === "+" ? (lang === "en" ? "Zoom in" : "Resserrer") : (lang === "en" ? "Zoom out" : "Élargir")}
                onClick={() => { if (next === undefined) return; const mid = start + (ZOOM_WINDOW - 1) / 2; setZoomWindow(next); setZoomStart(Math.min(88 - next + 1, Math.max(1, Math.round(mid - (next - 1) / 2)))); }}
                className="flex h-[36px] min-h-[36px] w-[36px] items-center justify-center rounded-full border border-technical-border bg-card p-0 text-xl font-bold leading-none text-chart-ink hover:bg-muted disabled:opacity-30">{sign === "-" ? "−" : "+"}</Button>
            );
          })}
          <Button variant="outline" type="button" aria-label={lang === "en" ? "Close zoom" : "Quitter le zoom"} onClick={() => setZoomId(null)} className="ml-4 flex h-[36px] min-h-[36px] w-[36px] items-center justify-center rounded-full border border-technical-border bg-card p-0 text-chart-ink hover:bg-muted [&_svg]:h-[24px] [&_svg]:w-[24px]"><CloseIcon /></Button>
        </div>
      )}
      {!zoomed && !presentationSimple && (
        <div data-pdf-hide className="zoom-command-bar absolute right-3 top-2 z-50" onClick={event => event.stopPropagation()}>
          <button type="button" aria-label={`Zoom sur ${title}`} onClick={() => { setZoomStart(1); setZoomId(family.id); }} className="rounded-full border border-black bg-white p-[5px] !text-black hover:bg-gray-100"><MagnifyIcon /></button>
          <CurveNameHelp lang={lang} />
        </div>
      )}
      {(onCycleKeyFilter || bilanPresentation) && (
        <div className="absolute bottom-2 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2">
          {onCycleKeyFilter && <>
          <button
            type="button"
            aria-label={bwLabel}
            onClick={() => cycleFor(family.id)}
            className={`app-command flex items-center rounded-full [border-width:1.6px] !border-black bg-command-surface font-medium !text-black hover:bg-muted active:bg-accent ${zoomed ? "gap-[0.35rem] px-[0.65rem] py-[0.32rem] text-[0.85rem]" : "gap-1 px-2 py-[7px] text-[0.68rem]"}`}
          >
            <RefreshCw size={zoomed ? 17 : 14} strokeWidth={2.5} className="shrink-0" />
            <span className="!text-black">{bwLabel.split(":")[0]}: <span className="chart-command-value">{bwLabel.split(":")[1]?.trim()}</span></span>
          </button>
          <button
            type="button"
            aria-label={`${lang === "en" ? "Mode" : "Mode"} : ${smoothMode === "real" ? (lang === "en" ? "Raw" : "Réel") : smoothMode === "smooth" ? (lang === "en" ? "Smoothed" : "Lissé") : (lang === "en" ? "Smoothed+" : "Lissé+")}`}
            onClick={(event) => {
              event.stopPropagation();
              cycleSmoothMode();
            }}
            className={`app-command flex items-center rounded-full [border-width:1.6px] !border-black bg-command-surface font-medium !text-black hover:bg-muted active:bg-accent ${zoomed ? "gap-[0.35rem] px-[0.65rem] py-[0.32rem] text-[0.85rem]" : "gap-1 px-2 py-[7px] text-[0.68rem]"}`}
          >
            <Waves size={zoomed ? 17 : 14} strokeWidth={2.5} className="shrink-0" />
            <span className="!text-black">
              {lang === "en" ? "Mode: " : "Mode : "}<span className="chart-command-value">{smoothMode === "real" ? (lang === "en" ? "Raw" : "Réel") : smoothMode === "smooth" ? (lang === "en" ? "Smoothed" : "Lissé") : (lang === "en" ? "Smoothed+" : "Lissé+")}</span>
            </span>
          </button>
          </>}
          <AlertToleranceControl on={alertsOn} onToggle={() => setAlertsOn(v => !v)} zoomed={zoomed} lang={lang} />
        </div>
      )}
      <div
        ref={zoomed ? plotRef : undefined}
        className={ctx.tall ? "relative h-[calc(100%_-_2.5rem)] w-full" : "relative h-[300px] w-full lg:h-[calc(100%_-_2.5rem)]"}
        // Décalage par position relative, sans transform ni z-index :
        // les infobulles restent au-dessus des commandes du même cadre. En mode « N/B groupées »,
        // le décalage total est de 30 px. Les boutons ne bougent pas (frères).
        style={zoomed ? undefined : { left: chartShift, width: `calc(100% + ${-chartShift}px)` }}
        onPointerDown={(event) => setTouchTooltip(event.pointerType !== "mouse")}
        onTouchStart={() => { setTouchTooltip(true); setHoveredFamily(family.id); }}

        onMouseEnter={() => setHoveredFamily(family.id)}
        onMouseMove={(event) => {
          if (!event.nativeEvent.isTrusted) return;
          // En mode clavier, la hauteur Y est figée : on ignore les micro-mouvements.
          if (keyboardModeRef.current) return;
          const rect = event.currentTarget.getBoundingClientRect();
          lastMouseY.current = Math.round(event.clientY - rect.top);
          // La souris reprend la main : l'état clavier est effacé pour que la
          // prochaine flèche reparte de la note réellement survolée.
          onMouseTakeover(null);
        }}
      >
        {zoomed && calculatedPoint && <CalculatedPointNotice point={calculatedPoint} lang={lang} onClose={() => setCalculatedPoint(null)} />}
        {zoomed && editNote !== null && <ZoomEditPanel key={editNote.note} note={editNote.note} x={editNote.x} y={editNote.y} familyId={family.id} lang={lang} target={rawChartData.find((p) => p.key === editNote.note)?.[family.id === "wa" ? "tolWa" : "tolWd"]} targetLabel={targetLabel} onClose={closeEdit} />}
        {canvas}
        {/* Témoins de défilement : touches masquées à gauche / à droite de la fenêtre de 44. */}
        {zoomed && start > 1 && (
          <Button variant="ghost" type="button" data-pdf-hide aria-label={lang === "en" ? "Scroll left" : "Défiler à gauche"} onClick={(event) => { event.stopPropagation(); setZoomStart((value) => Math.max(1, Math.round(value) - 11)); }} className="zoom-side-arrow absolute left-1 top-1/2 z-20 h-11 w-9 -translate-y-1/2 p-0 text-chart-ink hover:opacity-70 [&_svg]:!h-[21.6px] [&_svg]:!w-[19.2px]"><svg aria-hidden="true" width="19.2" height="21.6" viewBox="0 0 16 18"><polygon points="15,1 15,17 1,9" fill="currentColor" /></svg></Button>
        )}
        {zoomed && start + ZOOM_WINDOW - 1 < 88 && (
          <Button variant="ghost" type="button" data-pdf-hide aria-label={lang === "en" ? "Scroll right" : "Défiler à droite"} onClick={(event) => { event.stopPropagation(); setZoomStart((value) => Math.min(88 - ZOOM_WINDOW + 1, Math.round(value) + 11)); }} className="zoom-side-arrow absolute right-1 top-1/2 z-20 h-11 w-9 -translate-y-1/2 p-0 text-chart-ink hover:opacity-70 [&_svg]:!h-[21.6px] [&_svg]:!w-[19.2px]"><svg aria-hidden="true" width="19.2" height="21.6" viewBox="0 0 16 18"><polygon points="1,1 1,17 15,9" fill="currentColor" /></svg></Button>
        )}
      </div>
    </Frame>
  );
}

export const ComparisonChart = memo(ComparisonChartBase);
/** Live SVG stays mounted at the root; PDF mirrors remain isolated and export-only. */
export function PaintFirstComparisonChart(props: ComponentProps<typeof ComparisonChartBase>) {
  const signature = JSON.stringify(props.chartData.map((point) => [point.wdCur, point.waCur]));
  return <PersistentChartSlot signature={signature} dashboard={props.simple === true}><ComparisonChart {...props} simple={false} autoDomain={false} sideMargin={60} comparisonLabel={props.comparisonLabel || "Cloud"} comparisonShort={props.comparisonShort || "Cloud"} currentBaseName={getLang() === "en" ? "Current piano" : "Piano actuel"} smoothDefault={false} /></PersistentChartSlot>;
}
function ComparisonChartBase({ chartData: rawChartData, keyFilter, comparisonLabel, comparisonShort, currentBaseName = "Piano actuel", autoDomain = false, sideMargin = 60, csvActive = false, targetLabel = "Cible standard", onCycleKeyFilter, smoothDefault = true, showSourceControls = false, allowRealMode = true, simple = false, tall = false, forceSmooth, onSmoothModeChange, activeFamily, familyOrder }: { chartData: ChartPoint[]; keyFilter: KeyFilter; comparisonLabel: string; comparisonShort: string; currentBaseName?: string; autoDomain?: boolean; sideMargin?: number; csvActive?: boolean; targetLabel?: string; onCycleKeyFilter?: () => void; smoothDefault?: boolean; showSourceControls?: boolean; allowRealMode?: boolean; simple?: boolean; tall?: boolean; forceSmooth?: "real" | "smooth" | "smoothPlus"; onSmoothModeChange?: (mode: "real" | "smooth" | "smoothPlus") => void; activeFamily?: string; familyOrder?: string[] }) {
  const lang = useLang();
  // Lissage global : brut, trois notes, ou cinq notes. Purement local.
  // `smoothDefault` permet au Mode Rapide d'imposer le rendu « Réel ».
  // `allowRealMode={false}` (page Comparer) supprime définitivement le mode
  // « Réel » : seuls les rendus lissés (3 ou 5 points) restent disponibles.
  const visible = useContext(ChartVisibility);
  const dashboard = useContext(ChartDashboard);
  const explicitBilan = useContext(BilanChartPresentation);
  const bilanPresentation = useContext(ChartDashboard) || explicitBilan;
  const presentationSimple = simple || dashboard;
  const prefsLive = usePreferences();
  const prefSmooth = simple ? prefsLive.smoothDefault : prefsLive.smoothAnalyse;
  const initialSmooth = (): "real" | "smooth" | "smoothPlus" => {
    if (forceSmooth) return forceSmooth;
    if (!smoothDefault) return allowRealMode ? "real" : "smooth";
    if (prefSmooth === "real") return allowRealMode ? "real" : "smooth";
    return prefSmooth;
  };
  const [smoothMode, setSmoothMode] = useState<"real" | "smooth" | "smoothPlus">(initialSmooth);
  const cycleSmoothMode = useCallback(() => setSmoothMode((mode) => !allowRealMode
    ? (mode === "smooth" ? "smoothPlus" : "smooth")
    : mode === "real" ? "smooth" : mode === "smooth" ? "smoothPlus" : "real"), [allowRealMode]);
  // Bascule automatique quand la valeur par défaut change (Mode Rapide activé/coupé).
  useEffect(() => {
    setSmoothMode(initialSmooth());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smoothDefault, allowRealMode, prefSmooth, forceSmooth]);
  // Remonte le mode choisi (miroir PDF grand angle : même rendu que l'écran).
  useEffect(() => { onSmoothModeChange?.(smoothMode); }, [smoothMode, onSmoothModeChange]);
  const chartData = useMemo(
    () => smoothMode === "real" ? rawChartData : smoothChartData(rawChartData, smoothMode === "smoothPlus" ? 5 : 3),
    [smoothMode, rawChartData],
  );
  // Chaque cadre graphique garde son propre réglage N/B (4 états cycliques).
  const [modeFilters, setModeFilters] = useState<Record<string, Record<string, KeyFilter>>>({});
  const mode = presentationSimple ? "bilan" : "atelier";
  const filters = modeFilters[mode] ?? {};
  const setFilters = useCallback((value: SetStateAction<Record<string, KeyFilter>>) => {
    setModeFilters((previous) => ({ ...previous, [mode]: typeof value === "function" ? value(previous[mode] ?? {}) : value }));
  }, [mode]);
  const cycleFor = (familyId: string) => {
    const next = nextKeyFilter(filters[familyId] ?? keyFilter);
    setFilters({ wd: next, wa: next, bal: next, fric: next });
    onCycleKeyFilter?.();
  };
  const [hoveredFamily, setHoveredFamily] = useState<string | null>(null);

  // Export PDF : les 4 cadres passent d'office en « N/B séparées » avant capture.
  useEffect(() => {
    const force = () =>
      setFilters({ wd: "split", wa: "split", bal: "split", fric: "split" });
    window.addEventListener("piano-pdf-force-split", force);
    return () => window.removeEventListener("piano-pdf-force-split", force);
  }, [setFilters]);

  const [zoomId, setZoomId] = useState<string | null>(null);
  const [zoomStart, setZoomStart] = useState(1);
  const [zoomWindow, setZoomWindow] = useState(44);
  const zoomWindowRef = useRef(44);
  zoomWindowRef.current = zoomWindow;
  const [kbNote, setKbNote] = useState<number | null>(null);
  const [keyboardMode, setKeyboardMode] = useState(false);
  const keyboardModeRef = useRef(false);
  const kbNoteRef = useRef<number | null>(null);
  const zoomStartRef = useRef(1);
  // Le verrou clavier et la note clavier vivent EXCLUSIVEMENT dans les refs :
  // les réécrire pendant le rendu relâchait le verrou lors d'un rendu externe
  // (molette, changement de filtre) et désynchronisait les deux entrées.
  zoomStartRef.current = zoomStart;
  // Filtres N/B courants, lus par la navigation clavier du mode zoom.
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const keyFilterRef = useRef(keyFilter);
  keyFilterRef.current = keyFilter;
  

  // Dernière hauteur (Y) décidée par la souris : la FF pilotée au clavier y reste figée.
  const lastMouseY = useRef<number | null>(null);
  // Note active PARTAGÉE (source unique) : écrite par la souris comme par le clavier.
  const lastMouseNote = useRef<number | null>(null);

  // Reprise de main par la souris : met à jour la note active partagée et efface
  // l'état clavier, pour que la prochaine flèche reparte de la note survolée.
  const onMouseTakeover = useCallback((note: number | null) => {
    if (note !== null) lastMouseNote.current = note;
    if (kbNoteRef.current !== null) {
      kbNoteRef.current = null;
      setKbNote(null);
    }
  }, []);
  const containerRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<HTMLDivElement>(null);
  // Zone de tracé du cadre zoomé : sert à rejouer un survol réel à la note pilotée au clavier.
  const plotRef = useRef<HTMLDivElement>(null);

  // Contexte stable passé au SubChart (déclaré au niveau module) : évite le
  // démontage/remontage du graphique Recharts à chaque changement d'état clavier.
  const subCtx: SubChartCtx = {
    chartData, rawChartData, keyFilter, comparisonLabel, comparisonShort, currentBaseName, autoDomain, sideMargin, csvActive, targetLabel, onCycleKeyFilter, smoothMode, cycleSmoothMode, showSourceControls, simple, filters, cycleFor, lang, tall,
    zoomStart, zoomWindow, setZoomWindow, setZoomStart, setZoomId, hoveredFamily, setHoveredFamily, keyboardMode,
    plotRef, lastMouseY, keyboardModeRef, lastMouseNote, onMouseTakeover,
  };

  // Capture de la molette en mode zoom : glissement continu de la fenêtre de 44 touches.
  useEffect(() => {
    const node = zoomRef.current;
    if (!node || !zoomId || presentationSimple || !visible) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX;
      setZoomStart((value) => Math.min(Math.max(value + delta * 0.05, 1), 88 - zoomWindowRef.current + 1));
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [zoomId, presentationSimple, visible]);

  // ---------------------------------------------------------------------------
  // Arbitrage clavier / souris en mode zoom (logique unique, remise à plat).
  // Règles : une flèche ◄ ► donne le contrôle absolu au clavier à partir de la
  // note active ; la FF reste à la hauteur Y fixée par la souris ; la souris ne
  // reprend la main qu'après un déplacement physique de plus de 30 px, et repart
  // alors de la dernière note du clavier.
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // Verrou clavier / souris en mode zoom (logique de lock brute).
  // Une flèche ◄ ► active le verrou (isKeyboardActive = true) et déplace la
  // pastille de ±1. Tant que le verrou est actif, la souris n'a aucun droit de
  // lecture ni d'écriture (return immédiat dans onMouseMove). Le verrou retombe
  // tout seul après 400 ms sans appui. La FF reste figée à la hauteur Y
  // (lastMouseY) mémorisée par la souris, via le survol synthétique rejoué.
  // ---------------------------------------------------------------------------
  const kbLockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!zoomId || presentationSimple || !visible) {
      setKbNote(null);
      setKeyboardMode(false);
      keyboardModeRef.current = false;
      if (kbLockTimer.current) { clearTimeout(kbLockTimer.current); kbLockTimer.current = null; }
      return;
    }

    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.key === "Escape") { setZoomId(null); return; }
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 1 : -1;
      // Le clavier prend la main : verrou immédiat.
      keyboardModeRef.current = true;
      setKeyboardMode(true);
      // Source unique : la note active partagée (écrite par la souris ET par le
      // clavier). La souris ayant effacé kbNoteRef en reprenant la main, la
      // flèche repart toujours de la dernière position réellement pointée.
      const base = kbNoteRef.current ?? lastMouseNote.current ?? Math.round(zoomStartRef.current + zoomWindowRef.current / 2);
      // Affichage exclusif Blanches/Noires : la navigation saute les touches
      // masquées et passe directement à la note visible suivante.
      const activeFilter = (zoomId ? filtersRef.current[zoomId] : undefined) ?? keyFilterRef.current;
      const visible = (note: number) =>
        activeFilter === "white" ? !isBlackKey(note) : activeFilter === "black" ? isBlackKey(note) : true;
      let candidate = base + step;
      while (candidate >= 1 && candidate <= 88 && !visible(candidate)) candidate += step;
      const next = Math.min(Math.max(visible(candidate) ? candidate : base, 1), 88);
      kbNoteRef.current = next;
      lastMouseNote.current = next;
      setKbNote(next);
      setZoomStart((start) => {
        if (next < start) return Math.max(next, 1);
        if (next > start + zoomWindowRef.current - 1) return Math.min(next - zoomWindowRef.current + 1, 88 - zoomWindowRef.current + 1);
        return start;
      });
      // Minuteur de 400 ms : la souris reste interdite pendant ce délai.
      if (kbLockTimer.current) clearTimeout(kbLockTimer.current);
      kbLockTimer.current = setTimeout(() => {
        keyboardModeRef.current = false;
        setKeyboardMode(false);
        kbLockTimer.current = null;
      }, 400);
    };

    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (kbLockTimer.current) { clearTimeout(kbLockTimer.current); kbLockTimer.current = null; }
    };
  }, [zoomId, presentationSimple, visible]);

  // Pilotage clavier : on rejoue un survol synthétique sur la surface Recharts à la
  // note active, à la hauteur Y mémorisée de la souris. La bulle native suit à ce Y
  // (Recharts positionne la FF sur le clientY du survol) et la pastille s'allume.
  useEffect(() => {
    if (!zoomId || presentationSimple || !visible || !keyboardMode || kbNote === null) return;
    const node = zoomRef.current ?? plotRef.current;
    if (!node) return;
    const surface = node.querySelector(".recharts-surface") as SVGElement | null;
    if (!surface) return;
    const rect = surface.getBoundingClientRect();
    const fraction = Math.min(Math.max((kbNote - zoomStart) / (zoomWindow - 1), 0), 1);
    const x = rect.left + sideMargin + (rect.width - sideMargin * 2) * fraction;
    const mouseY = lastMouseY.current ?? rect.height / 2;
    const y = rect.top + Math.min(Math.max(mouseY, 10), rect.height - 10);
    surface.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true, cancelable: true, view: window }));
  }, [zoomId, presentationSimple, visible, keyboardMode, kbNote, zoomStart, zoomWindow, sideMargin]);







  const zoomFamily = FAMILIES.find((family) => family.id === zoomId);
  // Keep the four normal SVGs mounted even while the zoom overlay is open.
  const zoomOverlay = zoomFamily && !presentationSimple && visible ? (
    <div ref={zoomRef} className="fixed inset-0 z-[110] overflow-hidden bg-card p-6">
      <SubChart family={zoomFamily} zoomed ctx={subCtx} />
    </div>
  ) : null;

  // Largeur normale : 80 % de la page, centrée.
  // Largeur normale : 80 % de la largeur de la page web (et non de la colonne),
  // les cadres sont extraits de la grille via une bande pleine largeur centrée.
  return (
    <div ref={containerRef} className="relative w-full pb-[calc(100vh-127px)] pt-2">
      {zoomOverlay}
      {!bilanPresentation && activeFamily === "combined" && !presentationSimple && <CombinedChart data={chartData} lang={lang} smoothMode={smoothMode} onSmooth={cycleSmoothMode} keyFilter={filters["wd"] ?? keyFilter} sideMargin={sideMargin} />}
      <div className="flex w-full flex-col gap-4" style={{ display: !bilanPresentation && activeFamily === "combined" ? "none" : undefined }}>
        {/* Deux paires : chaque paire est capturée en UNE seule image PDF. */}
        <div data-frame="pair1" className="flex w-full flex-col gap-4" style={{ display: familyOrder ? "contents" : !bilanPresentation && activeFamily && activeFamily !== "all" && activeFamily !== "wd" && activeFamily !== "wa" ? "none" : undefined }}>
          {FAMILIES.slice(0, 2).filter((family) => !bilanPresentation || family.id === "wd").map((family) => <div key={family.id} style={{ order: familyOrder?.indexOf(family.id), display: !bilanPresentation && activeFamily && activeFamily !== "all" && family.id !== activeFamily ? "none" : undefined }}><SubChart family={family} ctx={subCtx} /></div>)}
        </div>
        {!bilanPresentation && <div data-frame="pair2" className="flex w-full flex-col gap-4" style={{ display: familyOrder ? "contents" : !bilanPresentation && activeFamily && activeFamily !== "all" && activeFamily !== "fric" && activeFamily !== "bal" ? "none" : undefined }}>
          {FAMILIES.slice(2).map((family) => <div key={family.id} style={{ order: familyOrder?.indexOf(family.id), display: !bilanPresentation && activeFamily && activeFamily !== "all" && family.id !== activeFamily ? "none" : undefined }}><SubChart family={family} ctx={subCtx} /></div>)}
        </div>}
      </div>
    </div>
  );

}


export const Route = createFileRoute("/comparer")({
  validateSearch: (search: Record<string, unknown>): { curve?: string } => typeof search["curve"] === "string" ? { curve: search["curve"] } : {},
  head: () => ({
    meta: [
      { title: "Atelier — KeyWeight" },
      { name: "description", content: "Confrontation des moyennes de touchweight statique entre le piano actuel et les profils externes correspondant aux critères choisis." },
      { property: "og:title", content: "Atelier — KeyWeight" },
      { property: "og:description", content: "Comparez les mesures de touchweight statique avec les profils externes correspondants." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Comparer,
});

const FRAME_CLASS = "relative rounded-md border-2 border-foreground bg-card p-4 pt-5";
const FRAME_TITLE_CLASS = "absolute -top-3.5 left-4 max-w-[calc(100%-2rem)] bg-card px-2 text-sm xl:text-lg font-bold text-foreground";
export function Frame({ title, className = "", titleClassName, dataFrame, onClick, onWheelCapture, onTouchStart, onTouchEnd, children }: { title: ReactNode; className?: string; titleClassName?: string; dataFrame?: string | undefined; onClick?: (() => void) | undefined; onWheelCapture?: (() => void) | undefined; onTouchStart?: ((e: React.TouchEvent<HTMLElement>) => void) | undefined; onTouchEnd?: ((e: React.TouchEvent<HTMLElement>) => void) | undefined; children: ReactNode }) {
  return <section data-frame={dataFrame} onClick={onClick} onWheelCapture={onWheelCapture} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} className={`${FRAME_CLASS} ${dataFrame && ["wd", "wa", "fric", "bal", "combined"].includes(dataFrame) ? "!px-1" : ""} ${className}`}><h2 className={titleClassName ?? FRAME_TITLE_CLASS}>{title}</h2>{children}</section>;
}

const COLUMNS = [
  { key: "wd", label: "Poids descendant", labelEn: "Downweight" },
  { key: "wa", label: "Poids remontant", labelEn: "Upweight" },
  { key: "friction", label: "Friction", labelEn: "Friction" },
  { key: "balance", label: "Poids d'équilibre", labelEn: "Balance Weight" },
] as const;
type MetricKey = (typeof COLUMNS)[number]["key"];


// Charte couleur stricte : rangée 1 noire, rangée 2 orange, rangée 3 verte.
type Tone = "cur" | "ref" | "csv" | "std";
const TONE_CLASS: Record<Tone, string> = {
  cur: "!text-black",
  ref: "text-comparison-cloud",
  csv: "text-comparison-history",
  std: "text-comparison-target",
};

// Grand chiffre : entier et point à 24 px, décimale à 16 px.
function BigValue({ value, toneClass }: { value: string; toneClass: string }) {
  if (value === "—") return <span className={toneClass}>—</span>;
  const [int, dec] = value.split(".");
  return (
    <span className={`font-bold tabular-nums leading-none ${toneClass}`}>
      <span className="text-[24px]">{int}{dec !== undefined ? "." : ""}</span>
      {dec !== undefined && <span className="text-[16px]">{dec}</span>}
      <span className="!text-xs !font-medium"> g</span>
    </span>
  );
}

function DeltaValue({ delta, toneClass }: { delta: number; toneClass: string }) {
  if (!Number.isFinite(delta)) return null;
  return <span className={`ml-2 inline-flex items-center gap-1 text-xs font-semibold ${toneClass}`} aria-label={`${getLang() === "en" ? "Delta" : "Écart"} : ${delta > 0 ? "+" : delta < 0 ? "−" : ""}${Math.abs(delta).toFixed(1)} g`}>{delta !== 0 && <svg width="10" height="9" viewBox="0 0 10 9" aria-hidden="true"><path d={delta > 0 ? "M5 1l4 7H1z" : "M5 8l4-7H1z"} fill="currentColor" stroke="currentColor" /></svg>}{Math.abs(delta).toFixed(1)} g</span>;
}

function AverageBlock({ label, global, white, black, tone, delta, deltaToneClass = TONE_CLASS.std, tolerance = 0 }: { label: string; global: string; white: string; black: string; tone: Tone; alert?: boolean; delta?: number | undefined; deltaToneClass?: string; tolerance?: number }) {
  const lang = useLang();
  const toneClass = TONE_CLASS[tone];
  const [tipOpen, setTipOpen] = useState(false);
  const tipRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!tipOpen) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !tipRef.current?.contains(event.target)) setTipOpen(false); };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [tipOpen]);
  const balanceText = (() => {
    const w = Number(white);
    const b = Number(black);
    if (white === "—" || black === "—" || !Number.isFinite(w) || !Number.isFinite(b)) return null;
    return lang === "en" ? "Blacks/Whites balance" : "Équilibre Noires/Blanches";
  })();
  return (
    <div aria-label={label} className="average-block flex min-w-0 justify-center">
      <div ref={tipRef} className="relative inline-flex flex-col items-center rounded-md bg-slate-100 px-2 pt-0.5 pb-0.5 text-center"
        onMouseEnter={(e) => { if (balanceText && e.nativeEvent instanceof MouseEvent && (e.nativeEvent as PointerEvent).pointerType !== "touch") setTipOpen(true); }}
        onMouseLeave={() => setTipOpen(false)}
        onPointerDown={(event) => { if (event.pointerType !== "mouse" && balanceText) { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); setTipOpen(true); } }}
        onPointerUp={(event) => { if (event.pointerType !== "mouse") setTipOpen(false); }}
        onPointerCancel={() => setTipOpen(false)}
        onPointerLeave={() => setTipOpen(false)}
        onClick={(event) => { if (event.detail === 0 && balanceText) setTipOpen((open) => !open); }}>
        {tipOpen && balanceText && <div role="tooltip" data-pdf-hide className="pointer-events-none absolute bottom-full left-1/2 z-[80] mb-1 -translate-x-1/2 whitespace-nowrap rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-semibold !text-black shadow-md">{balanceText}</div>}
        <div className="whitespace-nowrap"><BigValue value={global} toneClass={toneClass} />{delta !== undefined && <DeltaValue delta={delta} toneClass={toleranceTone(delta, tolerance) === "good" ? "text-green-700" : "text-red-600"} />}</div>
        <div
          className={`-mt-1 flex items-baseline justify-center gap-1 tabular-nums ${toneClass}`}
        >
          <span aria-label={lang === "en" ? "White" : "Blanches"}><KeyBadge value={white} /></span>
          <span className={`!text-xs ${toneClass}`}>/</span>
          <span aria-label={lang === "en" ? "Black" : "Noires"}><KeyBadge value={black} black /></span>
        </div>
      </div>
    </div>
  );
}

// Clés de séries par métrique : globale + blanches/noires pour chaque source.
const AVG_KEYS: Record<MetricKey, { cur: [SeriesKey, SeriesKey, SeriesKey]; ref: [SeriesKey, SeriesKey, SeriesKey] }> = {
  wd: { cur: ["wdCur", "wdCurW", "wdCurB"], ref: ["sameWd", "sameWdW", "sameWdB"] },
  wa: { cur: ["waCur", "waCurW", "waCurB"], ref: ["sameWa", "sameWaW", "sameWaB"] },
  friction: { cur: ["fricCur", "fricCurW", "fricCurB"], ref: ["sameFric", "sameFricW", "sameFricB"] },
  balance: { cur: ["balCur", "balCurW", "balCurB"], ref: ["sameBal", "sameBalW", "sameBalB"] },
};

export type { DeltaRef } from "@/lib/delta-selection";

export function AverageRow({ chartData, source, hasData, csv = false, deltaRef = "none" }: { chartData: ChartPoint[]; source: "cur" | "ref"; hasData: boolean; csv?: boolean; deltaRef?: DeltaRef }) {
  const lang = useLang();
  const { corridorG } = usePreferences();
  return (
    <div className="average-grid grid grid-cols-4 gap-3">
      {COLUMNS.map(({ key, label, labelEn }) => {
        const [globalKey, whiteKey, blackKey] = AVG_KEYS[key][source];
        let delta: number | undefined;
        if (source === "cur" && hasData && deltaRef !== "none") {
          const refKey = deltaRef === "std" ? STD_KEYS.find((s) => s.key === key)!.globalKey : AVG_KEYS[key].ref[0];
          delta = Number(seriesAverage(chartData, globalKey)) - Number(seriesAverage(chartData, refKey));
        }
        return (
          <AverageBlock
            key={key}
            label={lang === "en" ? labelEn : label}
            tone={source === "ref" && csv ? "csv" : source}
            global={hasData ? seriesAverage(chartData, globalKey) : "—"}
            white={hasData ? seriesAverage(chartData, whiteKey) : "—"}
            black={hasData ? seriesAverage(chartData, blackKey) : "—"}
            delta={delta}
            deltaToneClass={deltaRef === "hist" ? TONE_CLASS.csv : deltaRef === "cloud" ? TONE_CLASS.ref : TONE_CLASS.std}
            tolerance={corridorG}
          />
        );
      })}
    </div>
  );
}

// En-tête : 4 cartouches gris des types de mesure.
export function AverageHeaderRow() {
  const lang = useLang();
  return (
    <div className="average-grid relative grid grid-cols-4 gap-3 px-[13px]">
      {COLUMNS.map(({ key, label, labelEn }) => (
        <div key={key} className="mx-[12%] flex min-h-[1.5rem] items-center justify-center rounded-lg bg-neutral-300 px-2 py-0 text-center text-[0.9rem] font-black uppercase leading-tight tracking-wide !text-black">
          {lang === "en" ? labelEn : label}
        </div>
      ))}
    </div>
  );
}

/** Une ligne verticale de 2 px par colonne, derrière les cadres opaques. */
export function AverageGuideLines() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-[1.9rem] bottom-0 grid grid-cols-4 gap-3 px-[13px]">
      {[0, 1, 2, 3].map((i) => <div key={i} className="mx-auto h-full w-[2px] bg-neutral-300" />)}
    </div>
  );
}

/** Cadre fin d'un profil, titre + résumé incrustés dans la bordure. */
export function AverageFrame({ strong = false, name, detail, nameClass = "!text-black", className = "mt-[18px]", children }: { strong?: boolean; name: ReactNode; detail?: ReactNode | undefined; nameClass?: string; className?: string; children?: ReactNode }) {
  return (
    <fieldset className={`relative z-[1] rounded-lg bg-card px-3 pb-1 pt-1.5 ${strong ? "border-[1.5px] border-neutral-800" : "border-[0.5px] border-neutral-500"} ${className}`}>
      <legend className="ml-2 max-w-[calc(100%-1rem)] truncate bg-card px-2 text-[0.7rem] leading-tight">
        <span className={`font-bold uppercase tracking-wide ${nameClass}`}>{name}</span>
        {detail ? <span className="text-[10px] italic font-normal normal-case !text-neutral-400"> · {detail}</span> : null}
      </legend>
      {children}
    </fieldset>
  );
}

// Rangée Standard : valeur globale théorique + Blanches/Noires.
const STD_KEYS: { key: MetricKey; globalKey: SeriesKey }[] = [
  { key: "wd", globalKey: "stdWd" },
  { key: "wa", globalKey: "stdWa" },
  { key: "friction", globalKey: "factoryFric" },
  { key: "balance", globalKey: "factoryBal" },
];
function StandardRow({ chartData }: { chartData: ChartPoint[] }) {
  const lang = useLang();
  const whites = chartData.filter((point) => !point.isBlack);
  const blacks = chartData.filter((point) => point.isBlack);
  return (
    <div className="average-grid grid grid-cols-4 gap-3">
      {STD_KEYS.map(({ key, globalKey }) => {
        const col = COLUMNS.find((c) => c.key === key)!;
        return (
          <AverageBlock key={key} label={lang === "en" ? col.labelEn : col.label} tone="std" global={seriesAverage(chartData, globalKey)} white={seriesAverage(whites, globalKey)} black={seriesAverage(blacks, globalKey)} />
        );
      })}
    </div>
  );
}

/** Pilule Δ incrustée sur la bordure haute : menu Aucun / vs Cible / vs Historique. */
function DeltaPill({ value, onChange, stdAvailable, histAvailable, cloudAvailable }: { value: DeltaRef; onChange: (v: DeltaRef) => void; stdAvailable: boolean; histAvailable: boolean; cloudAvailable: boolean }) {
  const [open, setOpen] = useState(false);
  const en = useLang() === "en";
  const items: { v: DeltaRef; label: string }[] = [
    { v: "none", label: en ? "None" : "Aucun" },
    ...(stdAvailable ? [{ v: "std" as DeltaRef, label: en ? "vs Target" : "vs Cible" }] : []),
    ...(histAvailable ? [{ v: "hist" as DeltaRef, label: en ? "vs History" : "vs Historique" }] : []),
    ...(cloudAvailable ? [{ v: "cloud" as DeltaRef, label: "vs Cloud" }] : []),
  ];
  const sourceCount = Number(stdAvailable) + Number(histAvailable) + Number(cloudAvailable);
  if (sourceCount === 0) return null;
  const active = value !== "none";
  const toneClass = "text-chart-ink";
  return (
    <div data-pdf-hide className="absolute -top-[9px] right-4 z-[60]" onMouseEnter={() => { if (sourceCount > 1) setOpen(true); }} onMouseLeave={() => setOpen(false)}>
      <Button type="button" aria-label="Delta" aria-pressed={active} onClick={() => { if (sourceCount > 1) setOpen((o) => !o); else onChange(active ? "none" : stdAvailable ? "std" : histAvailable ? "hist" : "cloud"); }} className={`inline-flex h-[18px] min-h-0 items-center justify-center rounded-full border bg-card px-2.5 py-0 text-xs font-medium leading-none border-technical-border ${toneClass}`}>
        <svg className="-mt-px h-3 w-3" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1 L11 11 H1 Z" fill="#fff" stroke="#000" strokeWidth="1.2" /></svg>
      </Button>
      {open && sourceCount > 1 && (
        <div className="absolute right-0 top-full pt-1">
          <div className="min-w-[8rem] rounded-lg border bg-card p-1 shadow-md">
            {items.map((it) => (
              <Button variant="ghost" key={it.v} type="button" onClick={() => { onChange(it.v); setOpen(false); }} className={`flex w-full items-center gap-1.5 rounded px-2.5 py-1 text-left text-xs text-chart-ink`}>
                <span className="w-3">{value === it.v ? "✓" : ""}</span>{it.label}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const PILL_BASE = "h-[29px] min-h-[29px] max-h-[29px] min-w-0 flex-none shrink-0 rounded-full border px-1.5 py-0 text-[0.68rem] leading-none transition-colors whitespace-nowrap";
const pillClass = (active: boolean) => `${PILL_BASE} ${active ? "border-black bg-gray-100 font-semibold text-slate-700" : "border-gray-200 bg-white text-gray-400 hover:border-gray-300 hover:text-gray-500"}`;
// Boutons cycliques Oui/Non (CLOUD, CIBLE, IMPORT CSV) : bordure noire quand actif.
const cyclePillClass = (active: boolean) =>
  `${PILL_BASE} flex w-full items-center justify-start gap-2 border-gray-200 bg-white !opacity-100 hover:border-gray-300 [&_svg]:!opacity-100`;

/** Infobulle maison : rapide au 1er survol, délai doublé ensuite, décalée de 30 px du bouton. */
function FastTip({ text, children }: { text: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const seen = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  return (
    <div
      className="relative inline-flex"
      onMouseEnter={() => { const d = 50; timer.current = setTimeout(() => { seen.current = true; setOpen(true); }, d); }}
      onMouseLeave={() => { if (timer.current) clearTimeout(timer.current); setOpen(false); }}
      onPointerDownCapture={() => { if (timer.current) clearTimeout(timer.current); setOpen(false); }}
    >
      {children}
      {open && text && (
        <div className="pointer-events-none absolute left-1/2 top-full z-50 mt-2 w-60 -translate-x-1/2 rounded-md text-center border border-gray-300 bg-white px-2 py-1 text-[0.7rem] font-medium !text-black shadow-lg">{text}</div>
      )}
    </div>
  );
}


export function CycleIcon() {
  return (
    <svg aria-hidden="true" className="h-3.5 w-3.5 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5.1 6.5A6.6 6.6 0 0 1 15.8 5l1.1 1.3" />
      <path d="m14.7 3.8 2.2 2.5-3.2.2" />
      <path d="M14.9 13.5A6.6 6.6 0 0 1 4.2 15l-1.1-1.3" />
      <path d="m5.3 16.2-2.2-2.5 3.2-.2" />
    </svg>
  );
}

/** Petit clavier de piano épuré (touches blanches + noires). */
export function PianoKeysIcon({ bold = false }: { bold?: boolean }) {
  return (
    <svg aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${bold ? "font-bold" : ""}`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={bold ? 2.4 : 1.2} strokeLinejoin="round">
      <rect x="2" y="4" width="16" height="12" rx="1.2" />
      <path d="M6.5 4v12M10 4v12M13.5 4v12" />
      <rect x="5" y="4" width="3" height="6.5" fill="currentColor" stroke="none" />
      <rect x="12" y="4" width="3" height="6.5" fill="currentColor" stroke="none" />
    </svg>
  );
}


type SidebarPanelProps = {
  cloudEnabled: boolean;
  standardEnabled: boolean;
  csvActive: boolean;
  cloudSampleCount: number;
  cloudTotalCount: number;
  brandModel: string;
  cloudLoading: boolean;
  cloudAdvice?: string;
  cloudNotice?: string;
  onToggleCloud: () => void;
  onToggleStandard: () => void;
  onImport: (file: File) => void;
  onOpenHistory: () => void;
  onClearCsv: () => void;
  filtersDisabled: boolean;
  touchesFilter: 0 | 44 | 88;
  cycleTouches: () => void;
  sameClimate: boolean;
  sameYear: boolean;
  importantChanges: ChangesFilter;
  modelScope: ModelScope;
  setModelScope: (value: ModelScope) => void;
  youngOnly: boolean;
  usageLevel: UsageLevel;
  setSameClimate: (value: boolean) => void;
  setSameYear: (value: boolean) => void;
  setImportantChanges: (value: ChangesFilter) => void;
  setYoungOnly: (value: boolean) => void;
  cycleUsage: () => void;
  /** full = panneau complet (miroir PDF) ; bar = 3 boutons en ligne ; filters = filtres Cloud seuls. */
  variant?: "full" | "bar" | "filters";
  onOpenFilters?: () => void;
  /** Fenêtre Filtres Cloud actuellement ouverte (bar uniquement). */
  filtersOpen?: boolean;
};

function SidebarPanel(props: SidebarPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const lang = useLang();
  const en = lang === "en";
  const usageLabel = props.usageLevel === "all" ? (en ? "ALL" : "TOUS") : props.usageLevel === "low" ? "FAIBLE" : props.usageLevel === "medium" ? "MOYEN" : "INTENSIF";
  const changesLabel = props.importantChanges === "included" ? (en ? "ALL" : "TOUS") : props.importantChanges === "excluded" ? "EXCLUS" : "SEULS";
  const tipCloud = en
    ? "Compare your piano with others of the same model."
    : "Comparez votre piano avec d'autres du même modèle.";

  const tipTarget = en
    ? "Generic values generally expected for a piano keyboard."
    : "Valeurs génériques généralement attendues pour un clavier de piano.";
  const tipCsv = en
    ? "Regulation history of this piano"
    : "Historique des régulations de ce piano";
  // Filtres du bas : bascule ON/OFF. Aucune icône, aucune bordure noire.
  // État ON signalé par un "V" majuscule noir juste après le titre en CAPITALES.
  // Gabarit aéré des lignes de filtres : hauteur automatique, texte libre de
  // passer sur deux lignes, case toujours visible à droite.
  const FILTER_ROW =
    "flex w-full min-h-[34px] h-auto max-h-none items-center justify-between gap-2 rounded-full border border-gray-200 bg-white px-2 py-1 text-[0.68rem] leading-snug whitespace-normal text-left !opacity-100 hover:border-gray-300 disabled:!opacity-100";
  const cycleRow = (label: string, checked: boolean, onChange: (value: boolean) => void) => (
    <Button
      type="button"
      variant="outline"
      disabled={props.filtersDisabled}
      aria-pressed={checked}
      onClick={() => onChange(!checked)}
      className={FILTER_ROW}
    >
      <span className="min-w-0 font-bold uppercase text-black">{label}</span>
      {checked
        ? <SquareX size={18} strokeWidth={2.6} className="shrink-0 !text-black" />
        : <Square size={18} strokeWidth={1.4} className="shrink-0 !text-black" />}
    </Button>
  );


  // Menu header : mêmes dimensions, fond blanc au survol/actif, seule la couleur du texte actif change.
  const sourceButtonClass = (active: boolean, activeText: string) =>
    `comparison-source bg-transparent whitespace-nowrap rounded-md px-2 py-1.5 text-sm font-semibold transition-colors hover:bg-background xl:px-3 xl:text-base !opacity-100 ${active ? `bg-background shadow-sm ${activeText}` : "!text-black"}`;

  const buttons = (
    <>
          <FastTip text={tipTarget}><Button type="button" variant="outline" aria-pressed={props.standardEnabled} onClick={props.onToggleStandard} className={sourceButtonClass(props.standardEnabled, "!text-[#2e9e4f]")}><span className="w-full text-center">{en ? "Standard target" : "Cible standard"}</span></Button></FastTip>
           <FastTip text={tipCsv}><Button type="button" variant="outline" aria-pressed={props.csvActive} onClick={() => { if (props.csvActive) props.onClearCsv(); else props.onOpenHistory(); }} className={sourceButtonClass(props.csvActive, "!text-[#2563eb]")}><span className="w-full text-center">{en ? "History point" : "Point d'historique"}</span></Button></FastTip>
          <span data-cloud-anchor className={`relative inline-flex${props.variant === "bar" && props.onOpenFilters ? " pr-6" : ""}`}><FastTip text={props.cloudNotice ? "" : tipCloud}><Button type="button" variant="outline" aria-pressed={props.cloudEnabled} onClick={props.onToggleCloud} className={`relative ${sourceButtonClass(props.cloudEnabled, "!text-[#ea580c]")}`}><span className="w-full text-center">Cloud <span className="text-[0.8em]">({props.cloudLoading ? "…" : props.cloudTotalCount})</span></span></Button>{props.cloudNotice && <div role="status" className="cloud-notice pointer-events-none absolute left-1/2 top-full z-50 mt-2 w-max max-w-60 -translate-x-1/2 rounded border border-gray-300 bg-white px-3 py-2 text-center text-xs font-semibold text-black shadow-md">{props.cloudNotice}</div>}</FastTip>
          {props.variant === "bar" && props.onOpenFilters && <span className="cloud-gear-slot inline-flex w-8 shrink-0 justify-center">{props.cloudTotalCount > 0 && <button type="button" aria-label={en ? "CLOUD filters" : "Filtres CLOUD"} aria-pressed={!!props.filtersOpen} onClick={props.onOpenFilters} className="flex h-8 w-8 items-center justify-center border-0 bg-transparent text-black"><Settings aria-hidden="true" className="h-4 w-4" /></button>}</span>}
          </span>
    </>
  );
  const filters = (
    <>

          <div className="mt-5 border-t border-gray-400 pt-5 text-base font-extrabold" style={{ color: "#f97316" }}>{en ? "CLOUD FILTERS" : "FILTRES CLOUD"}</div>
          <Button type="button" variant="outline" disabled={props.filtersDisabled} onClick={() => props.setModelScope(props.modelScope === "versions" ? "exact" : "versions")} className={`${FILTER_ROW} justify-start [&_svg]:!text-black [&_svg]:!opacity-100`}><RefreshCw size={14} strokeWidth={props.modelScope !== "versions" ? 2.5 : 1.2} className="shrink-0" /><span className="min-w-0 !text-black font-bold uppercase">{en ? "Model name: " : "Nom modèle : "}<span className="!text-black font-semibold uppercase">{props.modelScope === "versions" ? (en ? "All versions" : "Toutes versions") : (en ? "Exact" : "Exact")}</span></span></Button>
          <Button type="button" variant="outline" disabled={props.filtersDisabled} onClick={props.cycleUsage} aria-label={`Usage instrument : ${usageLabel}`} className={`${FILTER_ROW} justify-start [&_svg]:!text-black [&_svg]:!opacity-100`}><RefreshCw size={14} strokeWidth={props.usageLevel !== "all" ? 2.5 : 1.2} className="shrink-0" /><span className="min-w-0 !text-black font-bold uppercase">{en ? "Instrument usage: " : "Usage instrument : "}<span className="!text-black font-semibold uppercase">{usageLabel}</span></span></Button>
          <Button type="button" variant="outline" disabled={props.filtersDisabled} onClick={() => props.setImportantChanges(props.importantChanges === "included" ? "excluded" : props.importantChanges === "excluded" ? "only" : "included")} className={`${FILTER_ROW} justify-start [&_svg]:!text-black [&_svg]:!opacity-100`}><RefreshCw size={14} strokeWidth={props.importantChanges !== "included" ? 2.5 : 1.2} className="shrink-0" /><span className="min-w-0 !text-black font-bold uppercase">{en ? "Major modifications: " : "Modifications importantes : "}<span className="!text-black font-semibold uppercase">{changesLabel}</span></span></Button>


          {cycleRow(en ? "Same climate zone" : "Même zone climatique", props.sameClimate, props.setSameClimate)}
          {cycleRow(en ? "Pianos under 5 years old" : "Pianos de moins de 5 ans", props.youngOnly, props.setYoungOnly)}
          {cycleRow(en ? "Same manufacturing year" : "Même année de fabrication", props.sameYear, props.setSameYear)}
          <Button type="button" variant="outline" disabled={props.filtersDisabled} onClick={props.cycleTouches} className={`${FILTER_ROW} justify-start`}><RefreshCw size={14} /><span className="font-bold uppercase text-black">{en ? "WEIGHED KEYS" : "TOUCHES PESÉES"} : {props.touchesFilter === 0 ? (en ? "ANY" : "PEU IMPORTE") : props.touchesFilter === 44 ? "≥ 44" : "88"}</span></Button>
          <div className="text-center font-bold leading-tight" style={{ color: "#f97316", marginTop: "15px", fontSize: "0.85rem" }}>
            {!props.cloudLoading && !props.cloudAdvice && (
              <div>{en ? `${props.cloudSampleCount}/${props.cloudTotalCount} profile(s) of ${props.brandModel} shared on the Cloud` : `${props.cloudSampleCount}/${props.cloudTotalCount} profil(s) de ${props.brandModel} partagé(s) sur le Cloud`}</div>
            )}
            {!props.cloudLoading && !!props.cloudAdvice && <div>{props.cloudAdvice}</div>}
          </div>
    </>
  );
  if (props.variant === "bar") {
    return (
      <div className="cloud-source-row flex flex-wrap items-center justify-center gap-2 [&>*]:w-auto [&_button]:w-auto [&_button]:min-w-[9rem]">
        <span className="text-xs font-bold uppercase text-black">{en ? "Compare with" : "Comparer à"}</span>
        {buttons}
      </div>
    );
  }
  if (props.variant === "filters") return <div className="flex flex-col gap-2">{filters}</div>;
  return (
    <Frame title={en ? "Settings" : "Réglages"} className="flex flex-1 flex-col">
      <div className="flex h-auto flex-col items-stretch justify-start gap-2 pt-2">
          <div className="text-sm font-bold !text-black">{en ? "Compare current piano with:" : "Comparer piano actuel avec :"}</div>
          {buttons}
          <input ref={inputRef} type="file" accept="*/*" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) props.onImport(file); event.target.value = ""; }} />
          {props.cloudEnabled && filters}
        </div>
      </Frame>
    );
}

function formatMeasureDate(value: string | null | undefined) {
  const raw = (value ?? "").trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}-${match[2]}-${match[1]}`;
  return summaryValue(raw);
}

function summaryValue(value: string | number | null | undefined) {
  return value === null || value === undefined || value === "" ? "-" : String(value);
}

/** Comptage compact des touches mesurées : " - xx Blanches / yy Noires". */
function countKeys(values: number[] | undefined) {
  let white = 0;
  let black = 0;
  (values ?? []).forEach((value, index) => {
    if (typeof value !== "number" || !Number.isFinite(value)) return;
    if (isBlackKey(index + 1)) black += 1;
    else white += 1;
  });
  return getLang() === "en" ? ` - ${white} Whites / ${black} Blacks` : ` - ${white} Blanches / ${black} Noires`;
}

/** Décompte du brouillon actif : une touche compte dès que Wd ou Wa est saisi. */
function countDraftKeys() {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(window.localStorage.getItem("ptw_draft_rows") ?? "null") as Array<{ wd?: string; wa?: string }> | null;
    if (!Array.isArray(parsed) || parsed.length !== 88) return null;
    let white = 0;
    let black = 0;
    parsed.forEach((row, index) => {
      if (!String(row?.wd ?? "").trim() && !String(row?.wa ?? "").trim()) return;
      if (isBlackKey(index + 1)) black += 1;
      else white += 1;
    });
    return { white, black };
  } catch {
    return null;
  }
}

// Stable browser snapshot at navigation time; SSR/hydration starts with null.
let localSnapshotKey = "";
let localSnapshot: ProfileRecord | null = null;
const subscribeInitialPiano = () => () => {};
function initialPianoSnapshot() {
  try {
    const key = `${window.localStorage.getItem("current_piano") ?? ""}|${window.localStorage.getItem("ptw_draft_rows") ?? ""}`;
    if (key !== localSnapshotKey) {
      localSnapshotKey = key;
      localSnapshot = localAtelierProfile();
    }
    return localSnapshot;
  } catch { return null; }
}

let factoryRowsRequest: PromiseLike<FactorySpecRow[]> | null = null;

function Comparer() {
  // Arrivée sur la page : aucune source de comparaison active, seule la courbe
  // noire du piano actuel s'affiche.
  const lang = useLang();
  const en = lang === "en";
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const accepted = useTopbarValue(s => s.compareUnlocked);
  const [accessReady, setAccessReady] = useState(false);
  useEffect(() => { setCompareUnlocked(isDemoActive() || hasPianoConsent()); setAccessReady(true); }, []);
  const activeFamily = ["wd", "wa", "fric", "bal", "combined", "all"].includes(search.curve ?? "") ? search.curve as string : "wd";
  const [sourceMode, setSourceMode] = useState<SourceMode>("none");
  const [standardEnabled, setStandardEnabled] = useState(true);
  const [deltaRef, setDeltaRef] = useState<DeltaRef>("none");
  // Le mode « Réel » est supprimé sur Comparer : le graphique démarre et reste
  // en rendu lissé (Lissé 3 points / Lissé+ 5 points), quel que soit le Mode Rapide.
  // Arrivée sur Comparer : les 4 graphiques démarrent en « N/B : séparées ».
  const [keyFilter, setKeyFilter] = useState<KeyFilter>("all");

  const [sameClimate, setSameClimate] = useState(false);
  const [touchesFilter, setTouchesFilter] = useState<0 | 44 | 88>(0);
  const [sameYear, setSameYear] = useState(false);
  const [importantChanges, setImportantChanges] = useState<ChangesFilter>("included");
  // Filtre « Nom modèle » : racine d'usine + versions (Silent, Aures…) ou modèle exact (tolérant casse/espaces/tirets).
  const [modelScope, setModelScope] = useState<ModelScope>("versions");
  const [youngOnly, setYoungOnly] = useState(false);
  const [usageLevel, setUsageLevel] = useState<UsageLevel>("all");
  // Filtre « QUI » : trie les courbes de la communauté selon l'auteur de la pesée.
  const initialMine = useSyncExternalStore(subscribeInitialPiano, initialPianoSnapshot, () => null);
  const [mine, setMine] = useState<ProfileRecord | null>(initialMine);
  const [draftKeyCounts, setDraftKeyCounts] = useState<{ white: number; black: number } | null>(null);
  const [standard, setStandard] = useState<RefProfile>(FACTORY_STANDARD);
  const [standardLabel, setStandardLabel] = useState("CIBLE (Internet)");
  const targetPrefs = usePreferences();

  const [cloudCandidates, setCloudCandidates] = useState<ExternalPianoProfileRow[]>([]);
  const [cloudProfile, setCloudProfile] = useState<RefProfile | null>(null);
  const [cloudSampleCount, setCloudSampleCount] = useState(0);
  const [cloudTotalCount, setCloudTotalCount] = useState<number | null>(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudAdvice, setCloudAdvice] = useState("");
  const [familyOrder, setFamilyOrder] = useState(["wd", "wa", "fric", "bal"]);
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem("ptw_atelier_curve_order") || "null");
      if (Array.isArray(saved) && saved.length === 4 && new Set(saved).size === 4 && saved.every(id => ["wd", "wa", "fric", "bal"].includes(id))) setFamilyOrder(saved);
    } catch { /* stockage indisponible */ }
  }, []);
  const moveCurve = (id: string, target: string) => {
    const from = familyOrder.indexOf(id); const to = familyOrder.indexOf(target);
    if (from < 0 || to < 0 || from === to) return;
    const next = familyOrder.slice(); next.splice(from, 1); next.splice(to, 0, id);
    setFamilyOrder(next);
    try { window.localStorage.setItem("ptw_atelier_curve_order", JSON.stringify(next)); } catch { /* stockage indisponible */ }
  };
  // Périmètre de lecture Cloud : fiches de démonstration incluses ou non.
  // État indépendant : le CSV importé alimente UNIQUEMENT la courbe orange.
  // current_piano (courbe Live noire) et le buffer PIANO_ACTUEL ne sont jamais touchés.
  const [comparedPiano, setComparedPiano] = useState<ProfileRecord | null>(null);
  const [historyFirst, setHistoryFirst] = useState(false);
  const [historyDocument, setHistoryDocument] = useState<KwDocument | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [pendingHistory, setPendingHistory] = useState<KwDocument | null>(null);
  const historyInputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("ok");
  const averagesRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Miroir hors écran de la page Saisie : pages 1 à 3 du rapport unique.
  const mirrorAveragesRef = useRef<HTMLElement | null>(null);
  const mirrorSheetRef = useRef<HTMLElement | null>(null);
  const mirrorChartsRef = useRef<HTMLDivElement>(null);
  const liveChartsRef = useRef<HTMLDivElement>(null);
  const compactLiveRef = useRef<HTMLDivElement>(null);
  const tallLiveRef = useRef<HTMLDivElement>(null);
  const tallMirrorRef = useRef<HTMLDivElement>(null);
  const [tallExport, setTallExport] = useState(false);
  // Miroirs PDF montés uniquement pendant l'export (allège l'iPad).
  const [pdfMounted, setPdfMounted] = useState(false);
  const [liveSmooth, setLiveSmooth] = useState<"real" | "smooth" | "smoothPlus">("real");

  // Export PDF autonome de la page Comparer : 3 pages A4 portrait en PNG.
  useEffect(() => {
    const onPdf = (event: Event) => {
      if (!hasPianoConsent() && !isDemoActive()) return;
      const wide = Boolean((event as CustomEvent<{ wide?: boolean } | undefined>).detail?.wide);
      window.dispatchEvent(new CustomEvent("piano-pdf-force-split"));
      setTopbarState({ isExporting: true, exportProgress: 0 });
      // 150 ms : « Export en cours... » a le temps d'être peint (10 px sous
      // le bouton Sauver) avant le calcul lourd des captures.
      window.setTimeout(() => {
        void (async () => {
          try {
            flushSync(() => setPdfMounted(true));
            await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
            // Grand angle : miroirs hors écran à pleine hauteur (720 px),
            // montés uniquement le temps de la capture (invisibles à l'écran).
            if (wide) {
              flushSync(() => setTallExport(true));
              await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(r, 120))));
            }
            const inside = (root: HTMLElement | null, id: string) =>
              root?.querySelector<HTMLElement>(`[data-frame="${id}"]`) ?? null;
            const pick = (id: string) => inside(wide ? tallLiveRef.current : compactLiveRef.current, id);
            const mirror = (id: string) => inside(wide ? tallMirrorRef.current : mirrorChartsRef.current, id);
            const keep = (list: Array<HTMLElement | null>) =>
              list.filter((el): el is HTMLElement => el !== null);
            // Cas 1 : rien de coché → 3 pages. Cas 2 : Cible seule → 4 pages
            // (page 1 + les 3 pages comparatives). Cas 3 : Cloud et/ou Import
            // → 6 pages complètes.
            const cloudOrCsv = sourceMode === "cloud" || comparedPiano !== null;
            const comparisonActive = standardEnabled || cloudOrCsv;
            const soloPages: LandscapePage[] = [
              // Pages 1 à 3 : atelier (miroir hors écran de la page Saisie).
              {
                blocks: keep([mirrorAveragesRef.current, mirrorSheetRef.current]),
                layout: "column" as const,
                title: en ? "WORKSHOP REPORT" : "RAPPORT D'ATELIER",
                underline: false,
              },
              { blocks: keep([mirror("wd"), mirror("wa")]), layout: "column" as const },
              { blocks: keep([mirror("bal"), mirror("fric")]), layout: "column" as const },
            ];
            const comparePages: LandscapePage[] = [
              // Page comparative 1 : « Réglages » à gauche et « Moyennes » à droite.
              {
                blocks: keep([settingsRef.current, averagesRef.current]),
                layout: "row" as const,
                title: en ? "COMPARATIVE ANALYSIS" : "ANALYSE COMPARATIVE",
                underline: true,
              },
              // Poids descendant (haut) et Poids remontant (bas).
              { blocks: keep([pick("pair1")]), layout: "column" as const },
              // Poids d'équilibre (haut) et Friction (bas).
              { blocks: keep([pick("pair2")]), layout: "column" as const },
            ];
            // Format grand angle : chaque courbe d'une paire occupe sa propre page.
            const split = (el: HTMLElement | null): LandscapePage[] =>
              el ? Array.from(el.children)
                .filter((c): c is HTMLElement => c instanceof HTMLElement)
                .map((c) => ({ blocks: [c], layout: "column" as const })) : [];
            const chartPages: LandscapePage[] = wide
              ? [...split(pick("pair1")), ...split(pick("pair2"))]
              : comparePages.slice(1);
            const soloCharts: LandscapePage[] = wide
              ? [mirror("wd"), mirror("wa"), mirror("bal"), mirror("fric")].map((el) => ({ blocks: keep([el]), layout: "column" as const }))
              : soloPages.slice(1);
            // Analyse : Page 1 fiche atelier, Page 2 synthèse comparative,
            // puis graphiques comparatifs (2 pages compactes ou 4 en grand angle).
            const selected = !comparisonActive
              ? [soloPages[0]!, ...soloCharts]
              : [soloPages[0]!, comparePages[0]!, ...chartPages];
            const pages = selected.filter((page) => page.blocks.length > 0);
            if (pages.length === 0) return;
            await generateComparisonReport(
              pages,
              pianoPdfName("COMPARATIF"),
              1,
              pages.length,
            );

          } finally {
            setTallExport(false);
            setPdfMounted(false);
            setTopbarState({ isExporting: false, exportProgress: 0 });
          }
        })();
      }, 150);
    };
    window.addEventListener("piano-export-pdf", onPdf);
    return () => window.removeEventListener("piano-export-pdf", onPdf);
  }, [mine, standardEnabled, sourceMode, comparedPiano]);



  useEffect(() => {
    // Source de vérité : le tampon cloud correspondant au mode courant —
    // …0001 (fiche de démonstration) quand le Mode démo est actif,
    // …0000 (piano réel en cours de saisie) sinon.
    // Le LocalStorage n'est qu'un secours hors ligne.
    let cancelled = false;
    const sync = async () => {
      setDraftKeyCounts(countDraftKeys());
      // Source unique : la fiche locale de l'appareil (aucun appel réseau).
      const local = localAtelierProfile();
      if (cancelled) return;
      setMine(local);
      setStatus("ok");
    };
    const onEvent = () => void sync();
    const onDraftEdit = () => {
      setDraftKeyCounts(countDraftKeys());
      setMine((current) => current ? withDraftMeasures(current) : null);
    };
    window.addEventListener("focus", onEvent);
    window.addEventListener("storage", onEvent);
    window.addEventListener(DEMO_LOADED_EVENT, onEvent);
    window.addEventListener(DRAFT_EDITED_EVENT, onDraftEdit);
    document.addEventListener("visibilitychange", onEvent);
    void sync(); // rafraîchissement : l'hydratation part de null, relire le local au montage
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onEvent);
      window.removeEventListener("storage", onEvent);
      window.removeEventListener(DEMO_LOADED_EVENT, onEvent);
      window.removeEventListener(DRAFT_EDITED_EVENT, onDraftEdit);
      document.removeEventListener("visibilitychange", onEvent);
    };
  }, []);

  // Rangée 3 : spécifications d'usine (table externe piano_specs_usine).
  // Recherche marque + type de piano, sinon repli STANDARD / UNIVERSEL.
  useEffect(() => {
    if (!accepted) return;
    let cancelled = false;
    async function loadFactorySpec() {
      // Les types saisis varient ("Droit", "Piano Droit", "À queue"…) :
      // on les ramène aux deux libellés canoniques de la table.
      const rawType = normalizeValue(mine?.typePiano);
      const canonicalType = rawType.includes("queue") || rawType.includes("grand")
        ? "piano à queue"
        : rawType.includes("droit") || rawType.includes("upright")
          ? "piano droit"
          : "";
      const brand = (mine?.brand ?? "").trim();
      // Préférences : cible Droit/Queue selon le type du piano en cours.
      const kind: TargetKind = canonicalType === "piano à queue" ? "grand" : "upright";
      const kindLabel = kind === "grand" ? "QUEUE" : "DROIT";
      if (targetPrefs.targetMode === "custom") {
        setStandard(makeFactoryStandard(effectiveTarget(kind, targetPrefs)));
        setStandardLabel(`CIBLE PERSONNALISÉE (${kindLabel})`);
        return;
      }
      const defaultStd = makeFactoryStandard(effectiveTarget(kind, targetPrefs));
      // Hors ligne : repli immédiat sur la cible standard locale.
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setStandard(defaultStd);
        setStandardLabel(`CIBLE STANDARD (${kindLabel})`);
        return;
      }
      if (!factoryRowsRequest) {
        factoryRowsRequest = externalSupabase.from("piano_specs_usine")
          .select("brand,model,type_piano,wa_bass,wa_treble,friction_cible")
          .then((result) => {
            if (result.error) { factoryRowsRequest = null; return []; }
            return (result.data ?? []) as FactorySpecRow[];
          }, () => { factoryRowsRequest = null; return []; });
      }
      const allRows = (await factoryRowsRequest) ?? [];
      if (cancelled) return;
      const typed = canonicalType
        ? allRows.filter((row) => normalizeValue(row.type_piano) === canonicalType)
        : allRows;
      const rows = typed.length > 0 ? typed : allRows;

      if (rows.length === 0) {
        setStandard(defaultStd);
        setStandardLabel(`CIBLE STANDARD (${kindLabel})`);
        return;
      }
      const match = brand
        ? rows.find((row) => (row.brand ?? "").trim().toLocaleLowerCase() === brand.toLocaleLowerCase())
        : undefined;
      const fallback = rows.find(
        (row) => row.brand === "STANDARD" && row.model === "UNIVERSEL",
      );
      if (!match) {
        setStandard(defaultStd);
        setStandardLabel(`CIBLE STANDARD (${kindLabel})`);
        return;
      }
      void fallback;
      const spec = match;
      setStandard(profileFromSpec(spec));
      setStandardLabel(
        spec.brand === "STANDARD"
          ? "CIBLE (Internet)"
          : `CIBLE : GÉNÉRIQUE ${spec.brand.toLocaleUpperCase()}`,
      );
    }
    void loadFactorySpec();
    return () => { cancelled = true; };
  }, [accepted, mine?.brand, mine?.typePiano, targetPrefs.targetMode, targetPrefs.customTargets]);


  // Load the model family once; filter changes reuse these candidates locally.
  useEffect(() => {
    let cancelled = false;
    async function loadCloudAverage() {
      if (!accepted || !mine) {
        setCloudCandidates([]);
        setCloudTotalCount(0);
        setCloudProfile(null);
        setCloudSampleCount(0);
        setCloudLoading(false);
        return;
      }
      setCloudLoading(true);
      setCloudCandidates([]); setCloudTotalCount(null);
      setCloudProfile(null); setCloudSampleCount(0); setCloudAdvice("");
      // Exclut aussi le serial du piano local (catche les doublons démo/réels
      // dont le numéro diffère d'un chiffre du tampon DB mais les wa_values sont identiques).
      const localPiano = loadCurrentPiano();
      const localSerial = localPiano?.serial_number ?? "";
      let query = scopeDemo(
        externalSupabase
          .from("piano_profiles")
          .select(PROFILE_FIELDS)
          .ilike("model", `${modelKey(mine.model).charAt(0) || "%"}%`)
          .neq("serial_number", mine.serialNumber)
          // Exclusion de la ligne tampon (état écran) de la moyenne globale.
          .neq("id", CURRENT_PIANO_BUFFER_UUID)
          .neq("is_buffer", true),
      );
      if (localSerial && localSerial !== mine.serialNumber) {
        query = query.neq("serial_number", localSerial);
      }
      // One paginated model-family request, reused to explain secondary filters.
      const loaded: ExternalPianoProfileRow[] = [];
      let offset = 0;
      while (!cancelled) {
        const result = await query.order("id", { ascending: true }).range(offset, offset + 199);
        if (cancelled) return;
        if (result.error || !result.data) {
          setCloudLoading(false); setCloudTotalCount(null); setCloudCandidates([]); setCloudProfile(null); setCloudSampleCount(0);
          setCloudAdvice(en ? "Cloud unavailable. Try again when connected." : "Cloud indisponible. Réessayez une fois connecté.");
          return;
        }
        if (result.data.length === 0) break;
        loaded.push(...result.data as ExternalPianoProfileRow[]);
        offset += result.data.length;
      }
      setCloudLoading(false);
      // Filtre QUI : appliqué sur l'auteur de la pesée lorsque la donnée existe.
      const rows = loaded.filter((row) => {
        // Bannissement des clones du piano actuel (doublons enregistrés avec un
        // numéro de série tronqué ou voisin) : mesures identiques => même piano.
        const rowKey = modelKey(row.model ?? "");
        if (normalizeValue(row.brand) !== normalizeValue(mine.brand)) return false;
        const root = modelRootKey(mine.brand, mine.model);
        if (!rowKey.startsWith(root)) return false;
        const next = rowKey.charAt(root.length);
        if (next && /\d/.test(next) && /\d/.test(root.charAt(root.length - 1))) return false;
        if (isSameSerial(row.serial_number, mine.serialNumber) || isSameSerial(row.serial_number, localSerial)) return false;
        if (sameSeries(profileValues(row.wa_values), mine.wd) && sameSeries(profileValues(row.wd_values), mine.wa)) return false;
        return true;
      });
      const candidates = rows.filter(row => profileFromRow(row).wd.some(Number.isFinite));
      setCloudCandidates(candidates);
      setCloudTotalCount(candidates.length);
    }
    void loadCloudAverage();
    return () => { cancelled = true; };
  }, [accepted, mine, en]);

  useEffect(() => {
    if (!mine || cloudLoading) return;
    const candidates = cloudCandidates;
      const climate = databaseClimate(mine.climate);
      const rules = [
        { id: "model", label: en ? "Exact model → All versions" : "Modèle exact → Toutes versions", test: (r: ExternalPianoProfileRow) => modelScope !== "exact" || modelKey(r.model ?? "") === modelKey(mine.model) },
        { id: "climate", label: en ? "Same climate zone" : "Même zone climatique", test: (r: ExternalPianoProfileRow) => !sameClimate || !climate || r.climate_zone === climate },
        { id: "year", label: en ? "Same manufacturing year" : "Même année de fabrication", test: (r: ExternalPianoProfileRow) => !sameYear || mine.year === null || Number(r.manufacture_year) === mine.year },
        { id: "changes", label: en ? "Major modifications → All" : "Modifications importantes → Tous", test: (r: ExternalPianoProfileRow) => importantChanges === "included" || (importantChanges === "only" ? r.maintenance_type === "Major modifications" : r.maintenance_type !== null && r.maintenance_type !== "Major modifications") },
        { id: "young", label: en ? "Pianos under 5 years old" : "Pianos de moins de 5 ans", test: (r: ExternalPianoProfileRow) => !youngOnly || (r.manufacture_year !== null && Number(r.manufacture_year) >= new Date().getFullYear() - 5) },
        { id: "usage", label: en ? "Instrument usage → All" : "Usage instrument → Tous", test: (r: ExternalPianoProfileRow) => usageLevel === "all" || r.usage_level === databaseUsage(usageLevel) },
      ];
      const matching = candidates.filter(row => rules.every(rule => rule.test(row))).map(profileFromRow).filter(profile => matchesWeighedKeys(profile.wd, profile.wa, touchesFilter));
      setCloudSampleCount(matching.length);
      setCloudProfile(averageProfiles(matching));
  }, [mine, cloudCandidates, cloudLoading, sameClimate, sameYear, importantChanges, youngOnly, usageLevel, modelScope, touchesFilter, en]);

  // Arbitrage de la courbe orange : CSV importé en priorité, sinon moyenne Cloud.
  const comparisonProfile = comparedPiano ?? (sourceMode === "cloud" ? cloudProfile : null);
  const comparedTime = comparedPiano?.measureTime ? ` - ${comparedPiano.measureTime}` : "";
  // Résumé IMPORT CSV scindé : identité du fichier puis portion statistique/temporelle
  // formatée exactement comme la première ligne (casse normale).
  // Identité du CSV : aucun tiret vide, aucune mention "SN" orpheline.
  const csvIdentity = comparedPiano
    ? [
        [comparedPiano.brand, comparedPiano.model].filter(Boolean).join(" "),
        comparedPiano.year ? String(comparedPiano.year) : "",
        comparedPiano.serialNumber ? `SN ${comparedPiano.serialNumber}` : "",
      ]
        .filter(Boolean)
        .join(" - ")
    : "";
  const csvStats = comparedPiano
    ? ` - ${en ? "Measurement" : "Mesure"} ${formatMeasureDate(comparedPiano.measureDate)}${comparedTime}${countKeys(comparedPiano.wd)}`
    : "";

  const historyLabel = en ? "History point" : "Point d'historique";
  const chartData = useMemo(() => buildChartData(mine, comparisonProfile, standardEnabled ? standard : null, standard), [mine, comparisonProfile, standard, standardEnabled]);

  function selectHistory(src: { info: Record<string, string>; rows: { wd: string; wa: string }[]; date: string }, first = false) {
    const inf = src.info;
    const d = new Date(src.date);
    const p2 = (n: number) => String(n).padStart(2, "0");
    const year = Number(inf["fabrication"]);
    const piano = buildCurrentPiano({
      brand: inf["marque"] ?? "", model: inf["modele"] ?? "", serial_number: kwSerial(inf),
      type_piano: inf["type_piano"] ?? "", manufacture_year: Number.isFinite(year) && year > 0 ? year : null,
      climate_zone: inf["climate_zone"] ?? "", maintenance_type: inf["entretien"] ?? "", usage_level: inf["usage_level"] ?? "",
      city: inf["city"] ?? "", country: inf["country"] ?? "", remarks: inf["remarques"] ?? "",
      wd: src.rows.map((r) => r.wd), wa: src.rows.map((r) => r.wa),
      mesureDateRaw: Number.isFinite(d.getTime()) ? `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}` : undefined,
    });
    setComparedPiano(profileFromCurrentPiano(piano));
    setHistoryFirst(first);
    setStatus("ok"); setHistoryOpen(false);
  }

  function openHistory() {
    const doc = readSessionKwDocument();
    setHistoryError(null);
    setHistoryDocument(doc);
    if (doc) setHistoryOpen(true);
    else historyInputRef.current?.click();
  }

  async function handleImport(file: File) {
    if (/\.kw$/i.test(file.name)) {
      try {
        const doc = parseKwDocument(await file.text());
        if (!doc) { setHistoryError(en ? "Invalid .kw file." : "Fichier .kw invalide."); setHistoryOpen(true); return; }
        let current = mine?.serialNumber ?? "";
        try {
          const info = JSON.parse(window.localStorage.getItem("ptw_draft_info") ?? "null");
          if (info && typeof info === "object") current = kwSerial(info);
        } catch { /* current profile fallback */ }
        if (differentSerial(current, kwSerial(doc.info))) { setPendingHistory(doc); return; }
        setHistoryDocument(doc); setHistoryError(null); setHistoryOpen(true);
      } catch { setHistoryError(en ? "Unable to read this file." : "Impossible de lire ce fichier."); setHistoryOpen(true); }
      return;
    }
    try {
      const parsed = parseDiagnosticCsv(await readCsvFileContent(file));
      const year = Number(parsed.fields["manufacture_year"]);
      const piano = buildCurrentPiano({
        brand: parsed.fields["brand"] ?? "",
        model: parsed.fields["model"] ?? "",
        serial_number: parsed.fields["serial_number"] ?? "",
        type_piano: parsed.fields["type_piano"] ?? "",
        manufacture_year: Number.isFinite(year) ? year : null,
        climate_zone: parsed.fields["climate_zone"] ?? "",
        maintenance_type: parsed.fields["maintenance_type"] ?? "",
        usage_level: parsed.fields["usage_level"] ?? "",
        city: parsed.fields["city"] ?? "",
        country: parsed.fields["country"] ?? "",
        remarks: parsed.fields["remarks"] ?? "",
        wd: parsed.rows.map((row) => row.wd),
        wa: parsed.rows.map((row) => row.wa),
        mesureDateRaw: parsed.fields["measurement_date"] || undefined,
      });
      // Aucun accès à current_piano ni au buffer PIANO_ACTUEL :
      // le CSV devient seulement la référence orange de comparaison.
      setComparedPiano(profileFromCurrentPiano(piano));
      setHistoryFirst(false);
      setStatus("ok");
    } catch {
      setComparedPiano(null);
    }
  }

  function resetComparison() {
    setComparedPiano(null);
    setSourceMode("cloud");
  }



  function cycleUsage() {
    setUsageLevel((value) => value === "all" ? "low" : value === "low" ? "medium" : value === "medium" ? "intensive" : "all");
  }

  function cycleKeyFilter() {
    setKeyFilter(nextKeyFilter);
  }

  const mineTime = mine?.measureTime ? ` - ${mine.measureTime}` : "";
  const keyCounts = draftKeyCounts
    ? en
      ? ` - ${draftKeyCounts.white} Whites / ${draftKeyCounts.black} Blacks`
      : ` - ${draftKeyCounts.white} Blanches / ${draftKeyCounts.black} Noires`
    : countKeys(mine?.wd);
  const summary = `${summaryValue(mine?.brand)}\u00A0\u00A0${summaryValue(mine?.model)} - ${summaryValue(mine?.year)} - SN ${summaryValue(mine?.serialNumber)} - ${en ? "Measurement" : "Mesure"} ${formatMeasureDate(mine?.measureDate)}${mineTime}${keyCounts}`;
  const cloudActive = !comparedPiano && sourceMode === "cloud";
  // Intitulé dynamique de l'option « Exporter » du header.
  useEffect(() => {
    setTopbarState({ comparisonActive: standardEnabled || sourceMode === "cloud" || comparedPiano !== null });
    return () => setTopbarState({ comparisonActive: false });
  }, [standardEnabled, sourceMode, comparedPiano]);
  const brandModel = `${(mine?.brand ?? "").trim()} ${(mine?.model ?? "").trim()}`.trim();
  const cloudCounterText = cloudLoading
    ? en ? "Computing cloud average…" : "Calcul de la moyenne cloud…"
    : cloudSampleCount === 0
      ? (en ? "Sample too small to generate an average" : "Échantillon trop faible pour générer une moyenne")
      : en
        ? `${cloudSampleCount} profile(s) of ${brandModel} shared by users`
        : `${cloudSampleCount} profil(s) de ${brandModel} partagé(s) par les utilisateurs`;

  const [cloudNotice, setCloudNotice] = useState("");
  useEffect(() => {
    if (!cloudNotice) return;
    const dismiss = () => setCloudNotice("");
    const timer = window.setTimeout(dismiss, 5000);
    // Survol d'un autre élément de l'interface : le message disparaît comme une infobulle.
    const leave = (event: MouseEvent) => { if (!(event.target instanceof Element) || !event.target.closest("[data-cloud-anchor]")) dismiss(); };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("mouseover", leave, true);
    return () => { window.clearTimeout(timer); document.removeEventListener("pointerdown", dismiss, true); document.removeEventListener("mouseover", leave, true); };
  }, [cloudNotice]);
  const pendingCloudActivation = useRef(false);
  const revealCloudOnce = () => {
    const serial = mine?.serialNumber.trim();
    if (!serial) return;
    try {
      if (shouldRevealCloud(window.localStorage, serial, cloudTotalCount ?? 0)) setSettingsOpen(true);
    } catch { /* stockage indisponible : ouverture à la demande via la roue */ }
  };
  const toggleCloud = () => {
    setCloudNotice("");
    if (sourceMode === "cloud" && !comparedPiano) { pendingCloudActivation.current = false; setSourceMode("none"); setSettingsOpen(false); return; }
    if (cloudLoading) { pendingCloudActivation.current = true; return; }
    if (cloudAdvice) { setCloudNotice(cloudAdvice); return; }
    if (!cloudTotalCount) { setCloudNotice(en ? "No shared profile for this model" : "Aucun profil partagé pour ce modèle"); return; }
    if (comparedPiano) resetComparison();
    setSourceMode("cloud");
    revealCloudOnce();
  };
  useEffect(() => {
    if (!cloudLoading && pendingCloudActivation.current) { pendingCloudActivation.current = false; toggleCloud(); }
  }, [cloudLoading, cloudTotalCount]);
  const closeCloudFilters = () => setSettingsOpen(false);
  const atelierInfo = {
    marque: mine?.brand ?? "", modele: mine?.model ?? "", fabrication: mine?.year == null ? "" : String(mine.year),
    sn_num: mine?.serialNumber ?? "", type_piano: mine?.typePiano ?? "",
  };

  // Étiquette de la cible constructeur, traduite à l'affichage (marque conservée).
  const deltaSources: DeltaSource[] = [
    ...(standardEnabled ? ["std" as const] : []),
    ...(comparedPiano !== null ? ["hist" as const] : []),
    ...(comparedPiano === null && sourceMode === "cloud" && cloudSampleCount > 0 ? ["cloud" as const] : []),
  ];
  const previousSources = useRef<DeltaSource[]>([]);
  const effectiveDeltaRef = resolveDeltaReference(deltaSources, deltaRef);
  const sourceSignature = deltaSources.join(",");
  useEffect(() => {
    const next = nextDeltaReference(deltaSources, previousSources.current, deltaRef);
    if (next !== deltaRef) setDeltaRef(next);
    previousSources.current = deltaSources;
  }, [sourceSignature, deltaRef, effectiveDeltaRef]);


  const sourceControls = (<div data-pdf-hide data-source-bar className="relative z-[49] flex py-3">
                  <div data-floating-keep className="w-full"><SidebarPanel variant="bar" filtersOpen={settingsOpen} onOpenFilters={() => { if (settingsOpen) closeCloudFilters(); else setSettingsOpen(true); }} cloudEnabled={sourceMode === "cloud" && !comparedPiano} standardEnabled={standardEnabled} csvActive={comparedPiano !== null} cloudSampleCount={cloudSampleCount} cloudTotalCount={cloudTotalCount ?? 0} brandModel={brandModel} cloudLoading={cloudLoading} cloudAdvice={cloudAdvice} cloudNotice={cloudNotice} onToggleCloud={toggleCloud} onToggleStandard={() => setStandardEnabled((value) => !value)} onImport={(file) => void handleImport(file)} onOpenHistory={openHistory} onClearCsv={resetComparison} touchesFilter={touchesFilter} cycleTouches={() => setTouchesFilter(v => v === 0 ? 44 : v === 44 ? 88 : 0)} filtersDisabled={false} sameClimate={sameClimate} sameYear={sameYear} importantChanges={importantChanges} modelScope={modelScope} setModelScope={setModelScope} youngOnly={youngOnly} usageLevel={usageLevel} setSameClimate={setSameClimate} setSameYear={setSameYear} setImportantChanges={setImportantChanges} setYoungOnly={setYoungOnly} cycleUsage={cycleUsage} /></div>
                  <FloatingPanel open={settingsOpen} onClose={closeCloudFilters} title={en ? "CLOUD FILTERS" : "FILTRES CLOUD"}>
                    <SidebarPanel variant="filters" cloudEnabled={sourceMode === "cloud" && !comparedPiano} standardEnabled={standardEnabled} csvActive={comparedPiano !== null} cloudSampleCount={cloudSampleCount} cloudTotalCount={cloudTotalCount ?? 0} brandModel={brandModel} cloudLoading={cloudLoading} cloudAdvice={cloudAdvice} onToggleCloud={toggleCloud} onToggleStandard={() => setStandardEnabled((value) => !value)} onImport={(file) => void handleImport(file)} onOpenHistory={openHistory} onClearCsv={resetComparison} touchesFilter={touchesFilter} cycleTouches={() => setTouchesFilter(v => v === 0 ? 44 : v === 44 ? 88 : 0)} filtersDisabled={false} sameClimate={sameClimate} sameYear={sameYear} importantChanges={importantChanges} modelScope={modelScope} setModelScope={setModelScope} youngOnly={youngOnly} usageLevel={usageLevel} setSameClimate={setSameClimate} setSameYear={setSameYear} setImportantChanges={setImportantChanges} setYoungOnly={setYoungOnly} cycleUsage={cycleUsage} />
                  </FloatingPanel>
                </div>);

  // Pages 1 à 3 du rapport : profil du piano actuel seul, courbes séparées.
  const mirrorChartData = useMemo(() => buildChartData(mine, null, null, standard), [mine, standard]);

  if (!accessReady || !accepted) return <main className="mx-auto max-w-[1120px] px-6 pt-1.5">{accessReady && <div className="rounded border border-black bg-white p-6 text-center"><p>{en ? "Accept this piano’s sharing agreement on Dashboard before opening Workbench." : "Acceptez le partage de ce piano sur Bilan avant d’ouvrir l’Atelier."}</p><Link to="/resultats" className="font-bold underline">{en ? "Dashboard" : "Bilan"}</Link></div>}</main>;

  return (
    <main className="atelier-page mx-auto w-full max-w-[1120px] px-6 pb-10 pt-1.5">
      {/* Miroir hors écran (jamais visible) : cadre Mesures + graphiques
          d'atelier, source des pages 1 à 3 du rapport PDF unique. */}
      {pdfMounted && <PianoSheetMirror
        wd={mine?.wd ?? []}
        wa={mine?.wa ?? []}
        summary={summary}
        averagesRef={(node) => {
          mirrorAveragesRef.current = node;
        }}
        sheetRef={(node) => {
          mirrorSheetRef.current = node;
        }}
      />}
      <div aria-hidden="true" className="absolute -left-[9999px] top-0 pointer-events-none">
        <div ref={mirrorChartsRef} className="!w-[1250px] !min-w-[1250px] !max-w-[1250px] bg-white">
          {pdfMounted && <ComparisonChart
            chartData={mirrorChartData}
            keyFilter="split"
            comparisonLabel=""
            comparisonShort=""
            currentBaseName=""
            autoDomain
            sideMargin={60}
          />}
        </div>
        {pdfMounted && <div ref={compactLiveRef} className="!visible !w-[1250px] !min-w-[1250px] !max-w-[1250px] bg-white">
          <ComparisonChart chartData={chartData} keyFilter="split" comparisonLabel={comparedPiano ? "Histo" : "Cloud"} comparisonShort={comparedPiano ? "Histo" : "Cloud"} csvActive={comparedPiano !== null} targetLabel={en ? "Standard target" : "Cible standard"} currentBaseName={en ? "Current piano" : "Piano actuel"} forceSmooth={liveSmooth} />
        </div>}
        {tallExport && (
          <>
            <div ref={tallMirrorRef} className="!w-[1250px] !min-w-[1250px] !max-w-[1250px] bg-white">
              <ComparisonChart chartData={mirrorChartData} keyFilter="split" comparisonLabel="" comparisonShort="" currentBaseName="" autoDomain sideMargin={60} tall />
            </div>
            <div ref={tallLiveRef} className="!w-[1250px] !min-w-[1250px] !max-w-[1250px] bg-white">
              <ComparisonChart chartData={chartData} keyFilter="split" comparisonLabel={comparedPiano ? "Histo" : "Cloud"} comparisonShort={comparedPiano ? "Histo" : "Cloud"} csvActive={comparedPiano !== null} targetLabel={en ? "Standard target" : "Cible standard"} currentBaseName={en ? "Current piano" : "Piano actuel"} forceSmooth={liveSmooth} tall />
            </div>
          </>
        )}
      </div>
      {(
        <>
          <div className="w-full">
            <div className="min-w-0">
              
                <div ref={averagesRef} data-pdf-expand data-pdf-lock-w="980" className="relative mb-4 w-full bg-card">
                  {mine ? <BilanDashboard profile={mine} info={atelierInfo} measurementDate={mine.measureDate ?? ""} workshop onExport={() => window.dispatchEvent(new CustomEvent("piano-export-pdf"))} reference={effectiveDeltaRef === "std" ? standard : effectiveDeltaRef === "none" ? null : comparisonProfile} sourceControls={sourceControls}
                    deltaRef={effectiveDeltaRef}
                    onDeltaReferenceChange={id => { if (id === "std" || id === "hist" || id === "cloud") setDeltaRef(id); }}
                    comparisons={[
                      ...(standardEnabled && standard ? [{ id: "std", name: en ? "Standard target" : "Cible standard", color: "#2e9e4f", profile: standard as RefProfile }] : []),
                      ...(comparedPiano !== null ? [{ id: "hist", name: historyFirst ? (en ? "Before" : "Avant") : "Histo", sub: historyFirst ? (en ? "regulation" : "régulation") : (comparedPiano.measureDate ? formatMeasureDate(comparedPiano.measureDate) : ""), color: "#2563eb", profile: comparisonProfile }] : []),
                      ...(comparedPiano === null && sourceMode === "cloud" && cloudSampleCount > 0 && comparisonProfile ? [{ id: "cloud", name: "Cloud", color: "#ea580c", profile: comparisonProfile }] : []),
                    ]} /> : sourceControls}
              </div>

              <div className="atelier-plot-row">
                <AtelierCurveSwitch items={[
                  { id: "combined", label: en ? "4 IN 1" : "4 EN 1", name: en ? "Four curves in one" : "Quatre courbes en une" },
                  ...familyOrder.map(id => ({ id, label: id === "wd" ? "PD" : id === "wa" ? "PR" : id === "fric" ? "F" : "PE", name: familyTitle(id, lang, id) })),
                  { id: "all", label: en ? "ALL" : "TOUS", name: en ? "All curves" : "Toutes les courbes" },
                ]} active={activeFamily} order={familyOrder} en={en} onMove={moveCurve} onReset={() => {
                  const next = ["wd", "wa", "fric", "bal"];
                  setFamilyOrder(next);
                  try { window.localStorage.setItem("ptw_atelier_curve_order", JSON.stringify(next)); } catch { /* stockage indisponible */ }
                }} onSelect={id => { void navigate({ search: prev => ({ ...prev, curve: id }), replace: true, resetScroll: false }); }} />
              <div ref={liveChartsRef} className="min-w-0 flex-1">
                <PaintFirstComparisonChart familyOrder={familyOrder} activeFamily={activeFamily} onSmoothModeChange={setLiveSmooth} chartData={chartData} keyFilter={keyFilter} comparisonLabel={comparedPiano ? "Histo" : "Cloud"} comparisonShort={comparedPiano ? "Histo" : "Cloud"} csvActive={comparedPiano !== null} targetLabel={en ? "Standard target" : "Cible standard"} onCycleKeyFilter={cycleKeyFilter} currentBaseName={en ? "Current piano" : "Piano actuel"} showSourceControls={mine !== null && standardEnabled && (comparedPiano !== null || (sourceMode === "cloud" && cloudProfile !== null))} />
              </div>
              </div>
            </div>

          </div>
        </>
      )}
      <div aria-hidden="true" className="absolute -left-[9999px] top-0 w-[300px] pointer-events-none"><div ref={settingsRef} data-pdf-expand><SidebarPanel cloudEnabled={sourceMode === "cloud" && !comparedPiano} standardEnabled={standardEnabled} csvActive={comparedPiano !== null} cloudSampleCount={cloudSampleCount} cloudTotalCount={cloudTotalCount ?? 0} brandModel={brandModel} cloudLoading={cloudLoading} cloudAdvice={cloudAdvice} onToggleCloud={toggleCloud} onToggleStandard={() => setStandardEnabled((value) => !value)} onImport={(file) => void handleImport(file)} onOpenHistory={openHistory} onClearCsv={resetComparison} touchesFilter={touchesFilter} cycleTouches={() => setTouchesFilter(v => v === 0 ? 44 : v === 44 ? 88 : 0)} filtersDisabled={false} sameClimate={sameClimate} sameYear={sameYear} importantChanges={importantChanges} modelScope={modelScope} setModelScope={setModelScope} youngOnly={youngOnly} usageLevel={usageLevel} setSameClimate={setSameClimate} setSameYear={setSameYear} setImportantChanges={setImportantChanges} setYoungOnly={setYoungOnly} cycleUsage={cycleUsage} /></div></div>
      <input ref={historyInputRef} type="file" accept="*/*" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; if (file) void handleImport(file); e.target.value = ""; }} />
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{historyLabel}</DialogTitle><DialogDescription>{historyDocument ? [historyDocument.info["marque"], historyDocument.info["modele"], kwSerial(historyDocument.info)].filter(Boolean).join(" · ") : (en ? "Local .kw file" : "Fichier local .kw")}</DialogDescription></DialogHeader>
          {historyError && <p className="text-destructive">{historyError}</p>}
          {historyDocument && historyDocument.history_points.length > 0 && (() => {
            const first = historyDocument.history_points[0]!;
            return (
              <Button variant="outline" className="h-auto justify-between gap-3 py-2 font-bold !bg-white !text-black" onClick={() => selectHistory({ info: historyDocument.info, rows: first.rows, date: first.created_at }, true)}>
                <span>{en ? "1. Before regulation" : "1. Avant régulation"}</span>
                <span className="text-xs font-normal">{Number.isFinite(Date.parse(first.created_at)) ? new Intl.DateTimeFormat(en ? "en-GB" : "fr-BE", { dateStyle: "medium", timeStyle: "short" }).format(new Date(first.created_at)) : first.created_at}</span>
              </Button>
            );
          })()}
          {historyDocument && <p className="text-sm font-bold">{en ? "2. Other history point…" : "2. Autre point d'historique…"}</p>}
          <div className="flex max-h-80 flex-col gap-2 overflow-y-auto">
            {historyDocument && (historyDocument.history_points.length ? historyDocument.history_points : [{ id: "current", name: "", created_at: historyDocument.updated_at, updated_at: historyDocument.updated_at, rows: historyDocument.rows }]).slice().reverse().map((point) => (
              <Button key={point.id} variant="outline" className="h-auto justify-between gap-3 whitespace-normal py-2 text-left" onClick={() => selectHistory({ info: historyDocument.info, rows: point.rows, date: point.created_at })}>
                <span className="flex min-w-0 flex-col">
                  <span>{Number.isFinite(Date.parse(point.created_at)) ? new Intl.DateTimeFormat(en ? "en-GB" : "fr-BE", { dateStyle: "medium", timeStyle: "short" }).format(new Date(point.created_at)) : point.created_at}</span>
                  {point.name && <span className="truncate text-xs font-normal italic text-muted-foreground" title={point.name}>{point.name}</span>}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{point.rows.filter((r) => r.wd.trim() || r.wa.trim()).length}/88</span>
              </Button>
            ))}
          </div>
          <Button variant="outline" onClick={() => historyInputRef.current?.click()}>{en ? "Browse another file…" : "Chercher un autre fichier…"}</Button>
        </DialogContent>
      </Dialog>
      <Dialog open={pendingHistory !== null} onOpenChange={(open) => { if (!open) setPendingHistory(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{en ? "Different serial number" : "Numéro de série différent"}</DialogTitle><DialogDescription>{en ? "This file belongs to a different piano. Use it for comparison anyway?" : "Ce fichier correspond à un autre piano. L'utiliser quand même pour la comparaison ?"}</DialogDescription></DialogHeader>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setPendingHistory(null)}>{en ? "Cancel" : "Annuler"}</Button><Button onClick={() => { if (!pendingHistory) return; setHistoryDocument(pendingHistory); setPendingHistory(null); setHistoryError(null); setHistoryOpen(true); }}>{en ? "Continue" : "Continuer"}</Button></div>
        </DialogContent>
      </Dialog>
    </main>
  );
}
