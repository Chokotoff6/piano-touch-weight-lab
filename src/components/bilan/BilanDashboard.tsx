import { Fragment, useMemo, useState } from "react";
import type React from "react";
import { Link } from "@tanstack/react-router";
import { FileDown } from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useLang } from "@/data/translations";
import { ComparisonChart } from "@/routes/comparer";
import { buildChartData, makeFactoryStandard, type RefProfile } from "@/lib/chart-data";
import { effectiveTarget, usePreferences } from "@/lib/preferences";
import { computeStaticTouchIndex, runStaticDiagnostic, type ItsMetric, type PointAttention, type TargetCurves } from "@/utils/diagnosticEngine";
import { BilanChartPresentation } from "./chart-presentation";
import { metricStats, uniformityStats, measurementsFromProfile, toleranceTone, HOMOGENEITY_LIMIT, REGISTERS } from "./metrics";
import { KeyBadge } from "./KeyBadge";
import { englishPoint } from "./diagnostic-copy";
import "./BilanDashboard.css";

const LABELS = { fr: ["Très léger", "Léger", "Équilibré", "Un peu lourd", "Lourd"], en: ["Very light", "Light", "Balanced", "Slightly heavy", "Heavy"] };
const DEFINITIONS = {
  fr: ["Ce que vous sentez en enfonçant la touche : plus il est élevé, plus il faut appuyer fort pour la faire descendre.", "La force avec laquelle la touche revient vers le doigt. S'il est bas, elle remonte mollement et les notes répétées répondent moins bien.", "Le freinage de la touche, dans les deux sens. Une friction élevée donne un toucher collant : plus lourd à la descente, plus mou au retour.", "Le poids « neutre » de la touche, une fois le freinage retiré. Plus il est haut, plus le clavier paraît lourd de façon générale.", "Écart-type des écarts du Poids d’équilibre (PD + PR) / 2 à sa cible, sur les touches pesées. La friction est déduite par cette formule ; sa propre régularité et l’inertie ne sont pas évaluées ici."],
  en: ["What you feel when pressing a key: the higher it is, the more force is needed to move it down.", "The force bringing the key back towards your finger. Low upweight means a weaker return and less responsive repeated notes.", "The braking of a key in both directions. High friction makes the touch sticky: heavier downwards and weaker on return.", "The key's neutral weight once friction is removed. A higher value means a generally heavier keyboard.", "Standard deviation of balance-weight (PD + PR) / 2 deviations from its target on weighed keys. Friction is removed by this formula; its own regularity and inertia are not assessed here."]
};
function labelIndex(metric: ItsMetric | null) { return metric ? ["Très léger", "Léger", "Équilibré", "Un peu lourd", "Lourd / Paresseux"].indexOf(metric.label) : -1; }
function Ruler({ metric, labels, reg = false }: { metric: ItsMetric | null; labels?: string[]; reg?: boolean }) {
  const active = labelIndex(metric);
  return <div><div className={`kw-ruler${reg ? " kw-ruler--reg" : ""}`}>{[0, 1, 2, 3, 4].map(i => <span key={i} className={`${i === 2 ? "is-center" : ""} ${active === i ? "is-active" : ""}`} />)}</div>{labels && <div className="kw-ruler-labels">{labels.map((l, i) => <span key={l} className={active === i ? "is-active" : ""}>{l}</span>)}</div>}</div>;
}
function Help({ text, label }: { text: string; label: string }) {
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen}><PopoverTrigger asChild><button type="button" className="kw-info kw-info--its" aria-label={label} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>i</button></PopoverTrigger><PopoverContent onOpenAutoFocus={event => event.preventDefault()} className="chart-standard-help z-[150]" collisionPadding={12}><ul>{text.split("\n").filter(line => line.trim()).map((line, i) => <li key={i}>{line}</li>)}</ul></PopoverContent></Popover>;
}
function Value({ v, en }: { v: number | null; en: boolean }) {
  if (v === null) return <div className="kw-value"><span className="kw-value__int">—</span></div>;
  const [int, dec] = v.toLocaleString(en ? "en-GB" : "fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).split(en ? "." : ",");
  return <div className="kw-value"><span className="kw-value__int">{int}</span><span className="kw-value__dec">{en ? "." : ","}{dec}</span><span className="kw-value__unit"> g</span></div>;
}
export function BilanDashboard({ profile, info, measurementDate, onExport, exportPart, workshop = false, reference, sourceControls, deltaRef = "std", comparisons = [], onDeltaReferenceChange }: { onDeltaReferenceChange?: (id: string) => void; deltaRef?: string; comparisons?: { id: string; name: string; color: string; sub?: string; profile: RefProfile | null }[]; profile: RefProfile; info: Record<string, string>; measurementDate: string; onExport?: () => void; exportPart?: "summary" | "findings"; workshop?: boolean; reference?: RefProfile | null; sourceControls?: React.ReactNode }) {
  const lang = useLang(); const en = lang === "en"; const prefs = usePreferences();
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
  const titles = en ? ["DOWNWEIGHT", "UPWEIGHT", "FRICTION", "BALANCE WEIGHT", "UNIFORMITY"] : ["POIDS DESCENDANT", "POIDS REMONTANT", "FRICTION", "POIDS D'ÉQUILIBRE", "HOMOGÉNÉITÉ"];
  const loc = en ? "en-GB" : "fr-FR";
  const g = (v: number) => v.toLocaleString(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const T = prefs.corridorG;
  const uniformity = useMemo(() => targets ? uniformityStats(keys, targets) : null, [keys, targets]);
  const toneClass = { good: "is-ok", warn: "is-warn", bad: "is-bad", muted: "" } as const;
  // Homogénéité : écart moyen absolu en grammes (PE vs cible, Friction vs moyenne du piano).
  const homogeneityLabel = (v: number | null) => v === null ? "—" : v <= 1.2 ? (en ? "Very regular" : "Très régulier") : v <= HOMOGENEITY_LIMIT ? (en ? "Regular" : "Régulier") : v <= 3 ? (en ? "Irregular" : "Irrégulier") : (en ? "Needs correction" : "À corriger");
  const homogeneityClass = (v: number | null) => v === null ? "" : v <= HOMOGENEITY_LIMIT ? "is-ok" : "is-bad";
  const homogeneityDefinition = (() => {
    const u = uniformity;
    const introduction = en
      ? "Regularity of touch from one key to the next, calculated from Balance Weight and Friction."
      : "Régularité du toucher d’une touche à l’autre, calculée à partir du Poids d’équilibre et de la Friction.";
    if (!workshop) return en
      ? `How even the touch feels from one key to the next. The figure shows by how many grams a key differs, on average, from its ideal value. Up to ${g(HOMOGENEITY_LIMIT)} g the keyboard feels regular.`
      : `La régularité des sensations d’une touche à l’autre. Le chiffre indique de combien de grammes une touche s’écarte, en moyenne, de sa valeur idéale. Jusqu’à ${g(HOMOGENEITY_LIMIT)} g, le clavier est ressenti comme régulier.`;
    if (!u || u.meanDeviation === null || u.peDeviation === null || u.frictionDeviation === null) return `${introduction}\n${en ? "Mean absolute deviation of Balance Weight from its target and of Friction from its own mean. Not available without measurements and a target." : "Écart moyen absolu du Poids d’équilibre à sa cible et de la Friction à sa moyenne. Indisponible sans mesures ni cible."}`;
    const w = u.worst; const signed = w ? `${w.value >= 0 ? "+" : "−"}${g(Math.abs(w.value))} g` : "—";
    return `${introduction}\n${en
      ? `Mean deviation: ${g(u.meanDeviation)} g (Balance Weight vs target: ${g(u.peDeviation)} g · Friction vs its mean: ${g(u.frictionDeviation)} g).\nLargest gap found: ${signed}${w ? ` (${w.kind === "pe" ? "Balance Weight" : "Friction"}, key ${w.keyIndex} · ${w.noteName})` : ""}.\n\nGreen: up to ${g(HOMOGENEITY_LIMIT)} g · Red: beyond. High Balance Weight gap: see the PE curve; high Friction gap: see the F curve.`
      : `Écart moyen : ${g(u.meanDeviation)} g (Poids d’équilibre vs cible : ${g(u.peDeviation)} g · Friction vs sa moyenne : ${g(u.frictionDeviation)} g).\nÉcart maximal constaté : ${signed}${w ? ` (${w.kind === "pe" ? "Poids d’équilibre" : "Friction"}, touche ${w.keyIndex} · ${w.noteName})` : ""}.\n\nVert : jusqu’à ${g(HOMOGENEITY_LIMIT)} g · Rouge : au-delà. Écart de Poids d’équilibre élevé : voir la courbe PE ; écart de Friction élevé : voir la courbe F.`}`;
  })();
  const defs = en ? DEFINITIONS.en : DEFINITIONS.fr;
  const METRICS = ["wd", "wa", "friction", "balance"] as const;
  // Référence de l'écart : choisie dans l'Atelier, toujours la cible dans le Bilan.
  const selectedReference = workshop ? (deltaRef === "none" ? null : reference ?? null) : target;
  const deltaSource = comparisons.find(c => c.id === deltaRef);
  const deltaColor = workshop ? deltaSource?.color ?? "#2e9e4f" : "#2e9e4f";
  const deltaName = workshop && deltaSource ? [deltaSource.name, deltaSource.sub].filter(Boolean).join(" ") : en ? "Factory standard" : "Cible standard";
  const deltaHelp = en
    ? `Difference between the “Current piano” curve and “${deltaName}”.\nRed: outside the ${g(T)} g tolerance.`
    : `Écart entre les courbes « Piano actuel » et « ${deltaName} ».\nRouge : hors tolérance ${g(T)} g.`;
  const definitionOf = (i: number) => i === 4 ? homogeneityDefinition : defs[i] ?? "";
  const weighed = keys.filter(k => k.pd !== null && k.pr !== null);
  // Moyennes Blanches / Noires d'un profil, sur les seules touches pesées du piano actuel.
  const splitMeans = (source: RefProfile, metric: (typeof METRICS)[number]) => {
    const pick = (black: boolean) => weighed.filter(k => k.isBlack === black).map(k => source[metric][k.keyIndex - 1]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const avg = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    const white = pick(false); const black = pick(true);
    const badge = (v: number | null) => v === null ? "—" : g(v).replace(",", ".");
    return { all: avg([...white, ...black]), white: badge(avg(white)), black: badge(avg(black)) };
  };
  const badges = (means: { white: string; black: string }) => <div className="kw-badges"><KeyBadge value={means.white} /><KeyBadge value={means.black} black /></div>;
  // Colonne latérale de l'Atelier : nom du profil à la verticale, dans sa couleur.
  const sideLabel = (lines: string[], color: string, onPromote?: () => void) => <div className="kw-mt__c kw-mt__side is-row" style={{ color }}><span className="kw-mt__vert">{lines.map(line => <span key={line}>{line}</span>)}</span>{onPromote && <button type="button" className="kw-mt__source-arrow" aria-label={`${en ? "Use for deltas:" : "Utiliser pour les écarts :"} ${lines.join(" ").trim()}`} onClick={onPromote}><svg width="9" height="7" viewBox="0 0 9 7" aria-hidden="true"><path d="M0 7h9L4.5 0z" fill="#000" /></svg></button>}</div>;
  const profileRow = (id: string, source: RefProfile, isReference: boolean) => METRICS.map(metric => {
    const means = splitMeans(source, metric);
    const value = isReference ? means.all : metricStats(profile, profile, metric).value;
    return <div key={`${id}-${metric}`} className={`kw-mt__c is-row${isReference ? " is-ref" : ""}`}><div className="kw-mt__islet"><Value v={value} en={en} />{workshop && badges(means)}</div></div>;
  });
  const homogeneityCell = (v: number | null, dash = false) => <div className="kw-mt__c kw-mt__homog is-last is-row">{dash ? <div className="kw-verdict">—</div> : <><div className={`kw-verdict ${homogeneityClass(v)}`}>{homogeneityLabel(v)}</div><div className="kw-mt__sub">{v === null ? "—" : `${g(v)} g`}</div></>}</div>;
  // Rangée des écarts : absente du tableau tant qu'aucune référence n'est active.
  const deltaRow = selectedReference ? <>
    {workshop && <div className="kw-mt__c kw-mt__side kw-mt__delta"><span className="kw-mt__delta-help"><Help label={en ? "Delta tolerance" : "Tolérance des écarts"} text={deltaHelp} /></span></div>}
    {METRICS.map(metric => {
      const delta = metricStats(profile, selectedReference, metric).delta;
      const tone = delta !== null ? toneClass[toleranceTone(delta, T)] : "";
      const badge = delta !== null ? <div tabIndex={workshop ? undefined : 0} className="kw-delta" style={{ color: deltaColor }} aria-label={`${en ? "Delta" : "Écart"} : ${delta > 0 ? "+" : delta < 0 ? "−" : ""}${g(Math.abs(delta))} g`}>{delta !== 0 && <svg className={tone} viewBox="0 0 10 9" aria-hidden="true"><path d={delta > 0 ? "M5 1l4 7H1z" : "M5 8l4-7H1z"} fill="currentColor" stroke="currentColor" strokeWidth="1" /></svg>}{!workshop && <>{en ? "target:" : "cible :"}</>}<span className={tone}>{g(Math.abs(delta))} g</span></div> : null;
      return <div key={`delta-${metric}`} className="kw-mt__c kw-mt__delta">{workshop ? badge : badge && <TooltipProvider delayDuration={0}><Tooltip><TooltipTrigger asChild>{badge}</TooltipTrigger><TooltipContent className="chart-standard-help" side="top">{deltaHelp}</TooltipContent></Tooltip></TooltipProvider>}</div>;
    })}
    <div className="kw-mt__c kw-mt__delta is-last" />
  </> : null;
  // Tableau unique : le Bilan en est la version réduite (une ligne, sans colonne latérale).
  const table = <div className="kw-mt">
    {workshop && <div className="kw-mt__c kw-mt__side"></div>}
    {titles.map((title, i) => <div key={title} className={`kw-mt__c${i === 4 ? " is-last" : ""}`}><div className="kw-mt__head"><span className="kw-cap">{title}</span><Help label={title} text={definitionOf(i)} /></div></div>)}
    {workshop && sideLabel(en ? ["Current", "piano"] : ["Piano", "actuel"], "#000")}
    {profileRow("mine", profile, false)}
    {homogeneityCell(uniformity?.meanDeviation ?? null)}
    {deltaRow}
    {workshop && [...comparisons].sort((a, b) => Number(b.id === deltaRef) - Number(a.id === deltaRef)).flatMap((c, index, sources) => {
      const source = c.profile;
      if (!source || !source.wd.some(Number.isFinite)) return [];
      const other = c.id === "hist" && targets ? uniformityStats(measurementsFromProfile(source), targets).meanDeviation : null;
      return [<Fragment key={c.id}>{sideLabel(c.sub ? [c.name, c.sub] : c.name.includes(" ") ? [c.name.slice(0, c.name.lastIndexOf(" ")), c.name.slice(c.name.lastIndexOf(" ") + 1)] : [c.name, ""], c.color, sources.length === 2 && index === sources.length - 1 && onDeltaReferenceChange ? () => onDeltaReferenceChange(c.id) : undefined)}{profileRow(c.id, source, true)}{homogeneityCell(other, other === null)}</Fragment>];
    })}
  </div>;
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
    {exportPart !== "findings" && <section className="kw-box"><div className="kw-strip"><span className="kw-cap">{en ? "Static weights - Averages" : "Poids statiques - Moyennes"} <span className="kw-cap-count">({whites} {en ? "white" : "blanches"} / {blacks} {en ? "black" : "noires"})</span></span></div>{table}</section>}
    {!workshop && exportPart !== "findings" && <section className="kw-box"><div className="kw-strip"><span className="kw-cap">{en ? "Downweight" : "Poids descendant"}</span></div><div className="bilan-chart"><BilanChartPresentation.Provider value={true}><ComparisonChart chartData={chartData} keyFilter="split" comparisonLabel="" comparisonShort="" currentBaseName="" targetLabel={en ? "Target" : "Cible"} simple autoDomain={false} sideMargin={80} forceSmooth={prefs.smoothDefault} /></BilanChartPresentation.Provider></div></section>}
    {!workshop && exportPart !== "summary" && <section className="kw-box"><div className="kw-strip kw-attention-head"><span className="kw-cap">{en ? "Points to check" : "Points d’attention"}</span>{!exportPart && <Link to="/comparer" className="kw-link">{en ? "View in the workshop ›" : "Voir dans l’Atelier ›"}</Link>}</div>{exportPart === "findings" ? points.map(renderPoint) : points.length > 5 ? (["A_REPRENDRE", "A_SURVEILLER", "INFO"] as const).map(severity => { const group = displayed.filter(p => p.severity === severity); if (!group.length) return null; return <details key={severity} open={severity === "A_REPRENDRE"}><summary className="kw-alert__tag" style={{ padding: "8px 14px", cursor: "pointer" }}>{en ? { A_REPRENDRE: "Needs attention", A_SURVEILLER: "Monitor", INFO: "Information" }[severity] : { A_REPRENDRE: "À reprendre", A_SURVEILLER: "À surveiller", INFO: "Informations" }[severity]} ({group.length})</summary>{group.map(renderPoint)}</details>; }) : displayed.map(renderPoint)}{!points.length && <div className="kw-note">{en ? "— No diagnostic available without measurements and a reference." : "— Diagnostic indisponible sans mesures et référence."}</div>}<div className="kw-note">{en ? "Findings from measurements; intervention remains your decision." : "Constats tirés des mesures ; l’intervention reste votre décision."}</div></section>}
  </div>;
}
