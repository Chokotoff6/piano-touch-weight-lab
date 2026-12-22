import { ToleranceButton } from "@/components/ChartToleranceControl";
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
import { metricStats, uniformityStats, measurementsFromProfile, deltaTone, toleranceTone, HOMOGENEITY_LIMIT, REGISTERS } from "./metrics";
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
type CellProps = { title: string; definition: string; open: boolean; onToggle: () => void; right?: boolean; className?: string; children?: React.ReactNode };
function Cell({ title, definition, open, onToggle, right = false, className = "", children }: CellProps) {
  return <div className={`kw-cell${className ? ` ${className}` : ""}${open ? " is-open" : ""}`} role="button" tabIndex={0} aria-expanded={open} onClick={e => { e.stopPropagation(); onToggle(); }} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}>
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
  const balanceLabel = (v: number | null) => { if (v === null) return "—"; return (en ? { good: "Good", warn: "Fair", bad: "Weak", muted: "—" } : { good: "Bon", warn: "Correct", bad: "Faible", muted: "—" })[deltaTone(v, T)]; };
  // Homogénéité : écart moyen absolu en grammes (PE vs cible, Friction vs moyenne du piano).
  const homogeneityLabel = (v: number | null) => v === null ? "—" : v <= 1.2 ? (en ? "Very regular" : "Très régulier") : v <= HOMOGENEITY_LIMIT ? (en ? "Regular" : "Régulier") : v <= 3 ? (en ? "Irregular" : "Irrégulier") : (en ? "Needs correction" : "À corriger");
  const homogeneityClass = (v: number | null) => v === null ? "" : v <= HOMOGENEITY_LIMIT ? "is-ok" : "is-bad";
  const homogeneityDefinition = (() => {
    const u = uniformity;
    if (!workshop) return en
      ? `How even the touch feels from one key to the next. The figure shows by how many grams a key differs, on average, from its ideal value. Up to ${g(HOMOGENEITY_LIMIT)} g the keyboard feels regular.`
      : `La régularité des sensations d’une touche à l’autre. Le chiffre indique de combien de grammes une touche s’écarte, en moyenne, de sa valeur idéale. Jusqu’à ${g(HOMOGENEITY_LIMIT)} g, le clavier est ressenti comme régulier.`;
    if (!u || u.meanDeviation === null || u.peDeviation === null || u.frictionDeviation === null) return en ? "Mean absolute deviation of Balance Weight from its target and of Friction from its own mean. Not available without measurements and a target." : "Écart moyen absolu du Poids d’équilibre à sa cible et de la Friction à sa moyenne. Indisponible sans mesures ni cible.";
    const w = u.worst; const signed = w ? `${w.value >= 0 ? "+" : "−"}${g(Math.abs(w.value))} g` : "—";
    return en
      ? `Mean deviation: ${g(u.meanDeviation)} g (Balance Weight vs target: ${g(u.peDeviation)} g · Friction vs its mean: ${g(u.frictionDeviation)} g).\nLargest gap found: ${signed}${w ? ` (${w.kind === "pe" ? "Balance Weight" : "Friction"}, key ${w.keyIndex} · ${w.noteName})` : ""}.\n\nGreen: up to ${g(HOMOGENEITY_LIMIT)} g · Red: beyond. High Balance Weight gap: see the PE curve; high Friction gap: see the F curve.`
      : `Écart moyen : ${g(u.meanDeviation)} g (Poids d’équilibre vs cible : ${g(u.peDeviation)} g · Friction vs sa moyenne : ${g(u.frictionDeviation)} g).\nÉcart maximal constaté : ${signed}${w ? ` (${w.kind === "pe" ? "Poids d’équilibre" : "Friction"}, touche ${w.keyIndex} · ${w.noteName})` : ""}.\n\nVert : jusqu’à ${g(HOMOGENEITY_LIMIT)} g · Rouge : au-delà. Écart de Poids d’équilibre élevé : voir la courbe PE ; écart de Friction élevé : voir la courbe F.`;
  })();
  const defs = en ? DEFINITIONS.en : DEFINITIONS.fr;
  const toggle = (i: number) => setOpenCell(o => o === i ? null : i);
  const METRICS = ["wd", "wa", "friction", "balance"] as const;
  const definitionOf = (i: number) => i === 4 ? homogeneityDefinition : `${defs[i] ?? ""}${i < 4 ? `\n\n${tolNote}` : ""}`;
  const weighed = keys.filter(k => k.pd !== null && k.pr !== null);
  // Moyennes Blanches / Noires d'un profil, sur les seules touches pesées du piano actuel.
  const splitMeans = (source: RefProfile, metric: (typeof METRICS)[number]) => {
    const pick = (black: boolean) => weighed.filter(k => k.isBlack === black).map(k => source[metric][k.keyIndex - 1]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const avg = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    const white = pick(false); const black = pick(true);
    const badge = (v: number | null) => v === null ? "—" : g(v).replace(",", ".");
    return { all: avg([...white, ...black]), white: badge(avg(white)), black: badge(avg(black)) };
  };
  const deltaWord = workshop ? (deltaRef === "hist" ? (en ? "history" : "histo") : deltaRef === "cloud" ? "cloud" : (en ? "target" : "cible")) : (en ? "target" : "cible");
  const metricBody = (i: number) => {
    const metric = METRICS[i] ?? "wd";
    const selectedReference = workshop ? reference : target;
    const stats = metricStats(profile, selectedReference ?? profile, metric);
    const delta = selectedReference ? stats.delta : null;
    const means = splitMeans(profile, metric);
    return <>
      <Value v={stats.value} en={en} />
      <div className="kw-delta">{delta === null ? (workshop ? "\u00a0" : "—") : <><svg viewBox="0 0 10 9" aria-hidden="true"><path d="M5 1l4 7H1z" fill="#fff" stroke="#000" strokeWidth="1" /></svg>{!workshop && <>{deltaWord}{en ? ":" : " :"}</>}<span className={toneClass[toleranceTone(delta, T)]}>{delta >= 0 ? "+" : "−"}{g(Math.abs(delta))} g</span></>}</div>
      {workshop && <div className="kw-cell__sub kw-badges"><KeyBadge value={means.white} /><KeyBadge value={means.black} black /></div>}
    </>;
  };
  const homogeneityBody = (v: number | null) => <>
    <div className={`kw-verdict ${homogeneityClass(v)}`}>{homogeneityLabel(v)}</div>
    <div className="kw-cell__sub">{v === null ? "—" : `${g(v)} g`}</div>
  </>;
  const cells = titles.map((title, i) => {
    if (i < 4) return <Cell key={title} title={title} definition={definitionOf(i)} open={openCell === i} onToggle={() => toggle(i)} right={i === 3}>{metricBody(i)}</Cell>;
    if (i === 4) return <Cell key={title} title={title} definition={definitionOf(i)} open={openCell === i} onToggle={() => toggle(i)}>{homogeneityBody(uniformity?.meanDeviation ?? null)}</Cell>;
    const v = uniformity ? uniformity.balance : null;
    return <Cell key={title} title={title} definition={definitionOf(i)} open={openCell === i} onToggle={() => toggle(i)} right>
      <div className={`kw-verdict ${toneClass[deltaTone(v, T)]}`}>{balanceLabel(v)}</div>
      <div className="kw-cell__sub kw-badges"><KeyBadge value={uniformity?.whiteMean == null ? "—" : g(uniformity.whiteMean).replace(",", ".")} /><KeyBadge value={uniformity?.blackMean == null ? "—" : g(uniformity.blackMean).replace(",", ".")} black /></div>
    </Cell>;
  });
  // Atelier : un seul tableau, en-têtes en haut, une ligne par profil, filets verticaux continus.
  const workshopTitles = titles.slice(0, 5);
  const workshopTable = workshop ? <div className="kw-table">
    {[20, 40, 60, 80].map(left => <span key={left} aria-hidden="true" className="kw-table-rule" style={{ left: `${left}%` }} />)}
    {workshopTitles.map((title, i) => <Popover key={title}><PopoverTrigger asChild><button type="button" className="kw-cell kw-th"><span className="kw-cap">{title}</span><span className="kw-info" aria-hidden="true">i</span></button></PopoverTrigger><PopoverContent className="bilan-page bilan-help-content" collisionPadding={12}>{definitionOf(i)}</PopoverContent></Popover>)}
    <div className="kw-current-row"><span>{en ? "Current piano" : "Piano actuel"}</span>{deltaOptions.length > 0 && <Popover><PopoverTrigger asChild><button type="button" className="kw-select">{en ? "Reference" : "Référence"} ▾ : {deltaRef === "none" ? (en ? "choose" : "choisir") : deltaRef === "hist" ? (en ? "History" : "Historique") : deltaRef === "cloud" ? "Cloud" : (en ? "Target" : "Cible")}</button></PopoverTrigger><PopoverContent className="bilan-page kw-delta-menu" align="start" collisionPadding={12}>
      <label className="kw-bar__tool">{en ? "Reference" : "Référence"}<select className="kw-select" aria-label={en ? "Delta reference" : "Référence de l’écart"} value={deltaRef} onChange={e => onDeltaRef?.(e.target.value as "none" | "std" | "hist" | "cloud")}><option value="none">{en ? "None" : "Aucun"}</option>{deltaOptions.map(o => <option key={o} value={o}>{o === "std" ? (en ? "Target" : "Cible") : o === "hist" ? (en ? "History" : "Historique") : "Cloud"}</option>)}</select></label>
      <div className="kw-bar__tool"><span>{en ? "Tolerance" : "Tolérance"}</span><ToleranceButton zoomed lang={lang} /></div>
    </PopoverContent></Popover>}</div>
    {workshopTitles.map((title, i) => <Popover key={`mine-${title}`}><PopoverTrigger asChild><button type="button" className="kw-cell kw-td">
      {i < 4 ? metricBody(i) : homogeneityBody(uniformity?.meanDeviation ?? null)}
    </button></PopoverTrigger><PopoverContent className="bilan-page bilan-help-content" collisionPadding={12}>{definitionOf(i)}</PopoverContent></Popover>)}
    {comparisons.filter(c => c.profile?.wd.some(Number.isFinite)).map(c => workshopTitles.map((title, i) => {
      const metric = METRICS[i];
      const means = c.profile && metric ? splitMeans(c.profile, metric) : null;
      const other = i === 4 && c.id === "hist" && c.profile && targets ? uniformityStats(measurementsFromProfile(c.profile), targets).meanDeviation : null;
      return <Popover key={`${c.id}-${title}`}><PopoverTrigger asChild><button type="button" className="kw-cell kw-td kw-td--ref">
        <div className="kw-rowname" style={{ color: c.color }} title={i === 0 ? c.name : undefined}>{i === 0 ? c.name : "\u00a0"}</div>
        {i < 4 ? <><Value v={means?.all ?? null} en={en} /><div className="kw-cell__sub kw-badges"><KeyBadge value={means?.white ?? "—"} /><KeyBadge value={means?.black ?? "—"} black /></div></> : other === null ? <div className="kw-verdict">—</div> : homogeneityBody(other)}
      </button></PopoverTrigger><PopoverContent className="bilan-page bilan-help-content" collisionPadding={12}>{definitionOf(i)}</PopoverContent></Popover>;
    }))}
  </div> : null;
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
  return <div className={`bilan-page kw-main${workshop ? " kw-workshop" : ""}${exportPart ? " kw-pdf" : ""}`}>
    <div className="kw-context"><span><b>{`${info["marque"] || "—"} ${info["modele"] || ""}`.trim()}</b> · N° {serial || "—"} · {info["fabrication"] || "—"} · {en ? "Measured" : "Mesure du"} {measurementDate || "—"}</span>{!exportPart && <button type="button" className="kw-btn kw-btn--primary kw-btn--export" onClick={onExport}><FileDown size={15} />{workshop ? (en ? "Export PDF" : "Exporter le PDF") : (en ? "Export Bilan PDF" : "Exporter le Bilan PDF")}</button>}</div>
    {sourceControls}
    {!workshop && exportPart !== "findings" && <section className="kw-box"><div className="kw-strip" style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="kw-cap">{en ? "Static touch index" : "Indice de toucher statique"}</span><Help label={en ? "Index calculation" : "Calcul de l’indice"} text={en ? "Overall synthesis of mechanical resistance at rest and regularity (downweight, upweight, dispersion), excluding hammer dynamic inertia." : "Synthèse globale de la résistance mécanique au repos et de la régularité (descente, remontée, dispersion), hors inertie dynamique des marteaux."} /></div>
      <div className="kw-its"><div className="kw-its__global"><div className="kw-its__verdict">{its ? verdictLabels[labelIndex(its.global)] : "—"}</div><Ruler metric={its?.global ?? null} labels={verdictLabels} /></div>
        <div className="kw-its__regs">{REGISTERS.map((r, i) => { const metric = its && keys.some(k => k.keyIndex >= r.first && k.keyIndex <= r.last && k.pd !== null && k.pr !== null) ? its[r.id] : null; return <div className="kw-its__reg" key={r.id}><div className="kw-cap">{registerNames[i]}</div><div className="kw-its__reg-status">{metric ? verdictLabels[labelIndex(metric)] : "—"}</div><Ruler metric={metric} reg /></div>; })}</div></div>
    </section>}
    {exportPart !== "findings" && <section className="kw-box"><div className="kw-strip kw-avg__head"><span className="kw-cap">{en ? "Static weights - Averages" : "Poids statiques - Moyennes"} ({whites} {en ? "white" : "blanches"} / {blacks} {en ? "black" : "noires"})</span>{!workshop && <span className="kw-cap">{en ? "Mechanical uniformity" : "Uniformité mécanique"}</span>}</div>{workshop ? workshopTable : <div className="kw-avg__grid">{cells}</div>}</section>}
    {!workshop && exportPart !== "findings" && <section className="kw-box"><div className="kw-strip"><span className="kw-cap">{en ? "Downweight" : "Poids descendant"}</span></div><div className="bilan-chart"><BilanChartPresentation.Provider value={true}><ComparisonChart chartData={chartData} keyFilter="split" comparisonLabel="" comparisonShort="" currentBaseName="" targetLabel={en ? "Target" : "Cible"} simple autoDomain={false} sideMargin={80} forceSmooth={prefs.smoothDefault} /></BilanChartPresentation.Provider></div></section>}
    {!workshop && exportPart !== "summary" && <section className="kw-box"><div className="kw-strip kw-attention-head"><span className="kw-cap">{en ? "Points to check" : "Points d’attention"}</span>{!exportPart && <Link to="/comparer" className="kw-link">{en ? "View in the workshop ›" : "Voir dans l’Atelier ›"}</Link>}</div>{exportPart === "findings" ? points.map(renderPoint) : points.length > 5 ? (["A_REPRENDRE", "A_SURVEILLER", "INFO"] as const).map(severity => { const group = displayed.filter(p => p.severity === severity); if (!group.length) return null; return <details key={severity} open={severity === "A_REPRENDRE"}><summary className="kw-alert__tag" style={{ padding: "8px 14px", cursor: "pointer" }}>{en ? { A_REPRENDRE: "Needs attention", A_SURVEILLER: "Monitor", INFO: "Information" }[severity] : { A_REPRENDRE: "À reprendre", A_SURVEILLER: "À surveiller", INFO: "Informations" }[severity]} ({group.length})</summary>{group.map(renderPoint)}</details>; }) : displayed.map(renderPoint)}{!points.length && <div className="kw-note">{en ? "— No diagnostic available without measurements and a reference." : "— Diagnostic indisponible sans mesures et référence."}</div>}<div className="kw-note">{en ? "Findings from measurements; intervention remains your decision." : "Constats tirés des mesures ; l’intervention reste votre décision."}</div></section>}
  </div>;
}
