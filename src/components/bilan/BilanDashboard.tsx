import { useEffect, useMemo, useState } from "react";
import type React from "react";
import { Link } from "@tanstack/react-router";
import { FileDown } from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { useLang } from "@/data/translations";
import { ComparisonChart } from "@/routes/comparer";
import { buildChartData, makeFactoryStandard, type RefProfile } from "@/lib/chart-data";
import { effectiveTarget, usePreferences } from "@/lib/preferences";
import { computeStaticTouchIndex, runStaticDiagnostic, type ItsMetric, type PointAttention, type TargetCurves } from "@/utils/diagnosticEngine";
import { BilanChartPresentation } from "./chart-presentation";
import { metricStats, uniformityStats, measurementsFromProfile, deltaTone, toleranceTone, REGISTERS } from "./metrics";
import { KeyBadge } from "./KeyBadge";
import { englishPoint } from "./diagnostic-copy";
import "./BilanDashboard.css";

const LABELS = { fr: ["Très léger", "Léger", "Équilibré", "Un peu lourd", "Lourd"], en: ["Very light", "Light", "Balanced", "Slightly heavy", "Heavy"] };
const DEFINITIONS = {
  fr: ["Ce que vous sentez en enfonçant la touche : plus il est élevé, plus il faut appuyer fort pour la faire descendre.", "La force avec laquelle la touche revient vers le doigt. S'il est bas, elle remonte mollement et les notes répétées répondent moins bien.", "Le freinage de la touche, dans les deux sens. Une friction élevée donne un toucher collant : plus lourd à la descente, plus mou au retour.", "Le poids « neutre » de la touche, une fois le freinage retiré. Plus il est haut, plus le clavier paraît lourd de façon générale.", "Écart-type des écarts du Poids d’équilibre (PD + PR) / 2 à sa cible, sur les touches pesées. La friction est déduite par cette formule ; sa propre régularité et l’inertie ne sont pas évaluées ici.", "L’écart absolu entre la moyenne du Poids descendant des touches blanches et celle des touches noires pesées. Aucun calcul par voisines."],
  en: ["What you feel when pressing a key: the higher it is, the more force is needed to move it down.", "The force bringing the key back towards your finger. Low upweight means a weaker return and less responsive repeated notes.", "The braking of a key in both directions. High friction makes the touch sticky: heavier downwards and weaker on return.", "The key's neutral weight once friction is removed. A higher value means a generally heavier keyboard.", "Standard deviation of balance-weight (PD + PR) / 2 deviations from its target on weighed keys. Friction is removed by this formula; its own regularity and inertia are not assessed here.", "Absolute difference between mean downweight of weighed white and black keys. No neighbouring-key calculation."]
};
function labelIndex(metric: ItsMetric | null) { return metric ? ["Très léger", "Léger", "Équilibré", "Un peu lourd", "Lourd / Paresseux"].indexOf(metric.label) : -1; }
function Ruler({ metric, labels, reg = false }: { metric: ItsMetric | null; labels?: string[]; reg?: boolean }) {
  const active = labelIndex(metric);
  return <div><div className={`kw-ruler${reg ? " kw-ruler--reg" : ""}`}>{[0, 1, 2, 3, 4].map(i => <span key={i} className={`${i === 2 ? "is-center" : ""} ${active === i ? "is-active" : ""}`} />)}</div>{labels && <div className="kw-ruler-labels">{labels.map((l, i) => <span key={l} className={active === i ? "is-active" : ""}>{l}</span>)}</div>}</div>;
}
function Help({ text, label }: { text: string; label: string }) {
  return <Popover><PopoverTrigger asChild><button type="button" className="kw-info kw-info--its" aria-label={label}>i</button></PopoverTrigger><PopoverContent className="bilan-page bilan-help-content" collisionPadding={12}>{text}</PopoverContent></Popover>;
}
function Value({ v, en }: { v: number | null; en: boolean }) {
  if (v === null) return <div className="kw-value"><span className="kw-value__int">—</span></div>;
  const [int, dec] = v.toLocaleString(en ? "en-GB" : "fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).split(en ? "." : ",");
  return <div className="kw-value"><span className="kw-value__int">{int}</span><span className="kw-value__dec">{en ? "." : ","}{dec}</span><span className="kw-value__unit"> g</span></div>;
}
type CellProps = { title: string; definition: string; open: boolean; onToggle: () => void; right?: boolean; children: React.ReactNode };
function Cell({ title, definition, open, onToggle, right = false, children }: CellProps) {
  return <div className={`kw-cell${open ? " is-open" : ""}`} role="button" tabIndex={0} aria-expanded={open} onClick={e => { e.stopPropagation(); onToggle(); }} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}>
    <div className="kw-cell__top"><span className="kw-cap">{title}</span><span className="kw-info" aria-hidden="true">i</span></div>
    {children}
    <div className={`kw-def${right ? " kw-def--right" : ""}`}>{definition}</div>
  </div>;
}
export function BilanDashboard({ profile, info, measurementDate, onExport, exportPart, workshop = false, reference, sourceControls, deltaRef = "std", onDeltaRef, deltaOptions = [], comparisons = [] }: { deltaRef?: string; onDeltaRef?: (v: "none" | "std" | "hist" | "cloud") => void; deltaOptions?: string[]; comparisons?: { id: string; name: string; color: string; profile: RefProfile | null }[]; profile: RefProfile; info: Record<string, string>; measurementDate: string; onExport?: () => void; exportPart?: "summary" | "findings"; workshop?: boolean; reference?: RefProfile | null; sourceControls?: React.ReactNode }) {
  const lang = useLang(); const en = lang === "en"; const prefs = usePreferences();
  const [openCell, setOpenCell] = useState<number | null>(null);
  useEffect(() => { if (openCell === null) return; const close = () => setOpenCell(null); document.addEventListener("pointerdown", close); return () => document.removeEventListener("pointerdown", close); }, [openCell]);
  const kindValue = (info["type_piano"] ?? "").toLowerCase();
  const kind = kindValue.includes("queue") || kindValue.includes("grand") ? "grand" : kindValue.includes("droit") || kindValue.includes("upright") ? "upright" : null;
  const ramp = kind ? effectiveTarget(kind, prefs) : null;
  const target = useMemo(() => ramp ? makeFactoryStandard(ramp) : null, [ramp]);
  const keys = useMemo(() => measurementsFromProfile(profile), [profile]);
  const targets: TargetCurves | null = useMemo(() => ramp ? { pdStart: ramp.wdStart, pdEnd: ramp.wdEnd, prStart: ramp.waStart, prEnd: ramp.waEnd, frStart: (ramp.wdStart - ramp.waStart) / 2, frEnd: (ramp.wdEnd - ramp.waEnd) / 2, peStart: (ramp.wdStart + ramp.waStart) / 2, peEnd: (ramp.wdEnd + ramp.waEnd) / 2, tolerance: prefs.corridorG } : null, [ramp, prefs.corridorG]);
  const hasData = keys.some(k => k.pd !== null && k.pr !== null);
  const its = useMemo(() => targets && hasData ? computeStaticTouchIndex(keys, targets) : null, [keys, targets, hasData]);
  const points = useMemo(() => targets && kind && hasData ? runStaticDiagnostic(keys, targets, kind === "grand" ? "queue" : "droit") : [], [keys, targets, kind, hasData]);
  const chartData = useMemo(() => buildChartData(profile, null, target), [profile, target]);
  const registerNames = en ? ["Bass", "Middle", "Treble"] : ["Graves", "Médiums", "Aigus"];
  const titles = en ? ["DOWNWEIGHT", "UPWEIGHT", "FRICTION", "BALANCE WEIGHT", "UNIFORMITY", "BLACK/WHITE BALANCE"] : ["POIDS DESCENDANT", "POIDS REMONTANT", "FRICTION", "POIDS D'ÉQUILIBRE", "HOMOGÉNÉITÉ", "ÉQUILIBRE BL/N"];
  const loc = en ? "en-GB" : "fr-FR";
  const g = (v: number) => v.toLocaleString(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const T = prefs.corridorG;
  const tolNote = en ? `Target delta = measured mean − target mean, on the same weighed keys. Green: up to ±${g(T)} g · Red: beyond ±${g(T)} g.` : `Écart cible = moyenne mesurée − moyenne cible, sur les mêmes touches pesées. Vert : jusqu’à ±${g(T)} g · Rouge : au-delà de ±${g(T)} g.`;
  const uniformity = useMemo(() => targets ? uniformityStats(keys, targets) : null, [keys, targets]);
  const toneClass = { good: "is-ok", warn: "is-warn", bad: "is-bad", muted: "" } as const;
  const uniformLabel = (v: number | null, balance: boolean) => { if (v === null) return "—"; const tone = deltaTone(v, T); return balance ? (en ? { good: "Good", warn: "Fair", bad: "Weak", muted: "—" } : { good: "Bon", warn: "Correct", bad: "Faible", muted: "—" })[tone] : (en ? { good: "Very regular", warn: "Regular", bad: "Needs attention", muted: "—" } : { good: "Très régulier", warn: "Régulier", bad: "À reprendre", muted: "—" })[tone]; };
  const defs = en ? DEFINITIONS.en : DEFINITIONS.fr;
  const toggle = (i: number) => setOpenCell(o => o === i ? null : i);
  const cells = (workshop ? titles.slice(0, 4) : titles).map((title, i) => {
    const metric = (["wd", "wa", "friction", "balance"] as const)[i];
    const definition = `${defs[i] ?? ""}${metric ? `\n\n${tolNote}` : ""}`;
    if (metric) {
      const selectedReference = workshop ? reference : target;
      const stats = metricStats(profile, selectedReference ?? profile, metric);
      const delta = selectedReference ? stats.delta : null;
      const whiteValues = keys.filter(k => !k.isBlack && k.pd !== null && k.pr !== null).map(k => profile[metric][k.keyIndex - 1]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const blackValues = keys.filter(k => k.isBlack && k.pd !== null && k.pr !== null).map(k => profile[metric][k.keyIndex - 1]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const average = (values: number[]) => values.length ? g(values.reduce((a, b) => a + b, 0) / values.length) : "—";
      return <Cell key={title} title={title} definition={definition} open={openCell === i} onToggle={() => toggle(i)} right={i === 3}>
        <Value v={stats.value} en={en} />
        <div className="kw-delta">{delta === null ? "—" : <><svg viewBox="0 0 10 9" aria-hidden="true"><path d="M5 1l4 7H1z" fill="#fff" stroke="#000" strokeWidth="1" /></svg>{workshop ? `${deltaRef === "hist" ? (en ? "history" : "histo") : deltaRef === "cloud" ? "cloud" : (en ? "target" : "cible")} :` : (en ? "target:" : "cible :")} <span className={toneClass[toleranceTone(delta, T)]}>{delta >= 0 ? "+" : "−"}{g(Math.abs(delta))} g</span></>}</div>
        {workshop && <div className="kw-cell__sub kw-badges"><KeyBadge value={average(whiteValues).replace(",", ".")} /><KeyBadge value={average(blackValues).replace(",", ".")} black /></div>}
      </Cell>;
    }
    const balance = i === 5;
    const v = uniformity ? (balance ? uniformity.balance : uniformity.dispersion) : null;
    return <Cell key={title} title={title} definition={definition} open={openCell === i} onToggle={() => toggle(i)} right={i === 5}>
      <div className={`kw-verdict ${toneClass[deltaTone(v, T)]}`}>{uniformLabel(v, balance)}</div>
      <div className="kw-cell__sub kw-badges">{balance ? <><KeyBadge value={uniformity?.whiteMean == null ? "—" : g(uniformity.whiteMean).replace(",", ".")} /><KeyBadge value={uniformity?.blackMean == null ? "—" : g(uniformity.blackMean).replace(",", ".")} black /></> : `${uniformity?.count ?? 0} ${en ? "keys" : "touches"}`}</div>
    </Cell>;
  });
  const serial = `${info["sn_prefix"] ?? ""}${info["sn_num"] ?? ""}${info["sn_suffix"] ?? ""}`;
  const whites = keys.filter(k => !k.isBlack && k.pd !== null && k.pr !== null).length; const blacks = keys.filter(k => k.isBlack && k.pd !== null && k.pr !== null).length;
  const renderPoint = (point: PointAttention) => { const copy = en ? englishPoint(point) : point; const color = { A_REPRENDRE: "var(--kw-bad)", A_SURVEILLER: "var(--kw-warn-text)", INFO: "var(--kw-info)" }[point.severity]; return <div className="kw-alert" key={point.id}><span className="kw-alert__bar" style={{ background: color }} /><span className="kw-alert__tag" style={{ color }}>{en ? { A_REPRENDRE: "NEEDS ATTENTION", A_SURVEILLER: "MONITOR", INFO: "INFO" }[point.severity] : { A_REPRENDRE: "À REPRENDRE", A_SURVEILLER: "À SURVEILLER", INFO: "INFO" }[point.severity]} · {copy.category}</span><div><div className="kw-alert__title">{copy.title}</div><div className="kw-alert__text">{copy.description}</div></div></div>; };
  const displayed = useMemo(() => {
    const merged = new Map<string, PointAttention>();
    points.forEach(p => { const key = p.affectedZone ? `${p.severity}:${p.affectedZone}` : p.id; const old = merged.get(key); merged.set(key, old ? { ...old, title: `${old.title} · ${p.title}`, description: `${old.description} ${p.description}` } : p); });
    const all = [...merged.values()]; const final = all.find(p => p.id === "verdict-design-vs-regulation");
    return all.filter(p => p.id !== "verdict-design-vs-regulation").slice(0, final ? 5 : 6).concat(final ? [final] : []);
  }, [points]);
  const verdictLabels = en ? LABELS.en : LABELS.fr;
  return <div className={`bilan-page kw-main${workshop ? " kw-workshop" : ""}`}>
    <div className="kw-context"><span><b>{`${info["marque"] || "—"} ${info["modele"] || ""}`.trim()}</b> · N° {serial || "—"} · {info["fabrication"] || "—"} · {en ? "Measured" : "Mesure du"} {measurementDate || "—"}</span>{!exportPart && <button type="button" className="kw-btn kw-btn--primary kw-btn--export" onClick={onExport}><FileDown size={15} />{workshop ? (en ? "Export PDF" : "Exporter le PDF") : (en ? "Export Bilan PDF" : "Exporter le Bilan PDF")}</button>}</div>
    {sourceControls}
    {!workshop && exportPart !== "findings" && <section className="kw-box"><div className="kw-strip" style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="kw-cap">{en ? "Static touch index" : "Indice de toucher statique"}</span><Help label={en ? "Index calculation" : "Calcul de l’indice"} text={en ? "Overall synthesis of mechanical resistance at rest and regularity (downweight, upweight, dispersion), excluding hammer dynamic inertia." : "Synthèse globale de la résistance mécanique au repos et de la régularité (descente, remontée, dispersion), hors inertie dynamique des marteaux."} /></div>
      <div className="kw-its"><div className="kw-its__global"><div className="kw-its__verdict">{its ? verdictLabels[labelIndex(its.global)] : "—"}</div><Ruler metric={its?.global ?? null} labels={verdictLabels} /></div>
        <div className="kw-its__regs">{REGISTERS.map((r, i) => { const metric = its && keys.some(k => k.keyIndex >= r.first && k.keyIndex <= r.last && k.pd !== null && k.pr !== null) ? its[r.id] : null; return <div className="kw-its__reg" key={r.id}><div className="kw-cap">{registerNames[i]}</div><div className="kw-its__reg-status">{metric ? verdictLabels[labelIndex(metric)] : "—"}</div><Ruler metric={metric} reg /></div>; })}</div></div>
    </section>}
    {exportPart !== "findings" && <section className="kw-box"><div className="kw-strip kw-avg__head"><span className="kw-cap">{en ? "Static weights - Averages" : "Poids statiques - Moyennes"} ({whites} {en ? "white" : "blanches"} / {blacks} {en ? "black" : "noires"})</span>{!workshop && <span className="kw-cap">{en ? "Mechanical uniformity" : "Uniformité mécanique"}</span>}</div>{workshop && <div className="kw-strip" style={{ display: "flex", gap: 8, alignItems: "center" }}><span className="kw-cap">{en ? "Current piano · Δ vs" : "Piano actuel · écart Δ vs"}</span><select value={deltaRef} onChange={e => onDeltaRef?.(e.target.value as "none" | "std" | "hist" | "cloud")} style={{ border: "1px solid #000", borderRadius: 4, padding: "1px 4px" }}><option value="none">—</option>{deltaOptions.map(o => <option key={o} value={o}>{o === "std" ? (en ? "Target" : "Cible") : o === "hist" ? (en ? "History" : "Historique") : "Cloud"}</option>)}</select></div>}<div className="kw-avg__grid">{cells}</div>{workshop && comparisons.map(c => <div key={c.id} style={{ borderTop: "1px solid var(--kw-hair)" }}><div className="kw-cap" style={{ padding: "6px 14px 0", color: c.color }}>{c.name}</div><div className="kw-avg__grid">{(["wd", "wa", "friction", "balance"] as const).map(m => { const vals = (i: boolean) => c.profile ? c.profile[m].filter((v, k) => typeof v === "number" && Number.isFinite(v) && keys[k]?.isBlack === i) as number[] : []; const avg = (a: number[]) => a.length ? g(a.reduce((x, y) => x + y, 0) / a.length).replace(",", ".") : "—"; const all = [...vals(false), ...vals(true)]; return <div key={m} className="kw-cell"><Value v={all.length ? all.reduce((x, y) => x + y, 0) / all.length : null} en={en} /><div className="kw-cell__sub kw-badges"><KeyBadge value={avg(vals(false))} /><KeyBadge value={avg(vals(true))} black /></div></div>; })}</div></div>)}</section>}
    {!workshop && exportPart !== "findings" && <section className="kw-box"><div className="kw-strip"><span className="kw-cap">{en ? "Downweight" : "Poids descendant"}</span></div><div className="bilan-chart"><BilanChartPresentation.Provider value={true}><ComparisonChart chartData={chartData} keyFilter="split" comparisonLabel="" comparisonShort="" currentBaseName="" targetLabel={en ? "Target" : "Cible"} simple autoDomain={false} sideMargin={80} forceSmooth={prefs.smoothDefault} /></BilanChartPresentation.Provider></div></section>}
    {!workshop && exportPart !== "summary" && <section className="kw-box"><div className="kw-strip kw-attention-head"><span className="kw-cap">{en ? "Points to check" : "Points d’attention"}</span>{!exportPart && <Link to="/comparer" className="kw-link">{en ? "View in the workshop ›" : "Voir dans l’Atelier ›"}</Link>}</div>{exportPart === "findings" ? points.map(renderPoint) : points.length > 5 ? (["A_REPRENDRE", "A_SURVEILLER", "INFO"] as const).map(severity => { const group = displayed.filter(p => p.severity === severity); if (!group.length) return null; return <details key={severity} open={severity === "A_REPRENDRE"}><summary className="kw-alert__tag" style={{ padding: "8px 14px", cursor: "pointer" }}>{en ? { A_REPRENDRE: "Needs attention", A_SURVEILLER: "Monitor", INFO: "Information" }[severity] : { A_REPRENDRE: "À reprendre", A_SURVEILLER: "À surveiller", INFO: "Informations" }[severity]} ({group.length})</summary>{group.map(renderPoint)}</details>; }) : displayed.map(renderPoint)}{!points.length && <div className="kw-note">{en ? "— No diagnostic available without measurements and a reference." : "— Diagnostic indisponible sans mesures et référence."}</div>}<div className="kw-note">{en ? "Findings from measurements; intervention remains your decision." : "Constats tirés des mesures ; l’intervention reste votre décision."}</div></section>}
  </div>;
}
