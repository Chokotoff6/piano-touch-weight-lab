import { useMemo, useState, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { Info, FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { useLang } from "@/data/translations";
import { ComparisonChart } from "@/routes/comparer";
import { buildChartData, makeFactoryStandard, type RefProfile } from "@/lib/chart-data";
import { effectiveTarget, usePreferences } from "@/lib/preferences";
import { computeStaticTouchIndex, runStaticDiagnostic, type ItsMetric, type PointAttention, type TargetCurves } from "@/utils/diagnosticEngine";
import { BilanChartPresentation } from "./chart-presentation";
import { metricStats, uniformityStats, measurementsFromProfile, deltaTone, gaugePosition, REGISTERS } from "./metrics";
import { englishPoint } from "./diagnostic-copy";
import "./BilanDashboard.css";

const LABELS = { fr: ["Très léger", "Léger", "Équilibré", "Un peu lourd", "Lourd"], en: ["Very light", "Light", "Balanced", "Slightly heavy", "Heavy"] };
const DEFINITIONS = {
  fr: ["Ce que vous sentez en enfonçant la touche : plus il est élevé, plus il faut appuyer fort pour la faire descendre.", "La force avec laquelle la touche revient vers le doigt. S'il est bas, elle remonte mollement et les notes répétées répondent moins bien.", "Le freinage de la touche, dans les deux sens. Une friction élevée donne un toucher collant : plus lourd à la descente, plus mou au retour.", "Le poids « neutre » de la touche, une fois le freinage retiré. Plus il est haut, plus le clavier paraît lourd de façon générale.", "La régularité du toucher d'une touche à l'autre. Un clavier homogène donne l'impression d'un seul instrument, sans touche qui sort du lot.", "L'écart de toucher entre touches blanches et noires voisines. Un écart marqué se sent en passant d'une noire à une blanche."],
  en: ["What you feel when pressing a key: the higher it is, the more force is needed to move it down.", "The force bringing the key back towards your finger. Low upweight means a weaker return and less responsive repeated notes.", "The braking of a key in both directions. High friction makes the touch sticky: heavier downwards and weaker on return.", "The key's neutral weight once friction is removed. A higher value means a generally heavier keyboard.", "Consistency from one key to another. A uniform keyboard feels like a single instrument, without a key standing out.", "The touch difference between black keys and their white neighbours. A marked gap can be felt when moving between them."]
};
function labelIndex(metric: ItsMetric | null) { return metric ? ["Très léger", "Léger", "Équilibré", "Un peu lourd", "Lourd / Paresseux"].indexOf(metric.label) : -1; }
function Scale({ metric, mini = false, en }: { metric: ItsMetric | null; mini?: boolean; en: boolean }) {
  const active = labelIndex(metric);
  return <div className="relative"><div className="bilan-scale">{(en ? LABELS.en : LABELS.fr).map((label, i) => <div key={label}><div className="bilan-scale-segment" data-active={active === i} data-center={i === 2} />{!mini && <div className="bilan-scale-label" data-active={active === i}>{label}</div>}</div>)}</div>{metric && !mini && <span className="bilan-marker" style={{ left: `${active * 20 + Math.max(3, Math.min(17, metric.cursorPosition % 20))}%` }} />}</div>;
}
function Help({ text, label }: { text: string; label: string }) {
  return <Popover><PopoverTrigger asChild><Button variant="ghost" className="bilan-help h-8 w-8" aria-label={label}><Info className="bilan-info" /></Button></PopoverTrigger><PopoverContent className="bilan-page bilan-help-content" collisionPadding={12}>{text}</PopoverContent></Popover>;
}
type CardProps = { title: string; value: string; detail: string; delta: number | null; tolerance: number; definition: string; open: boolean; toggle: () => void; registers: { name: string; value: string; tone: string }[]; uniform?: boolean; en: boolean };
function MetricCard({ title, value, detail, delta, tolerance, definition, open, toggle, registers, uniform = false, en }: CardProps) {
  const tone = deltaTone(delta, tolerance);
  const position = uniform ? (delta === null ? 50 : tone === "good" ? 16.7 : tone === "warn" ? 50 : 83.3) : gaugePosition(delta, tolerance);
  return <div className="bilan-card">
    <Popover><PopoverTrigger asChild><Button variant="ghost" className="bilan-card-trigger" aria-label={`${title} — ${en ? "Information" : "Informations"}`}>
      <span className="bilan-metric-title">{title}</span>
      <span className={`bilan-metric-main ${uniform ? "bilan-uniform-value" : ""}`} data-tone={uniform ? tone : undefined}>{value}<Info className="bilan-info" /></span>
      {uniform ? <span className="bilan-secondary mt-1 block">{detail}</span> : <span className="mt-1 flex items-center gap-1 font-semibold" data-tone={tone}>{delta === null ? "—" : <><span>{delta < 0 ? "▼" : "▲"}</span> {en ? "target" : "cible"} {delta >= 0 ? "+" : "−"}{Math.abs(delta).toLocaleString(en ? "en-GB" : "fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} g <Info className="h-3.5 w-3.5" /></>}</span>}
      <span className="bilan-gauge block" data-uniform={uniform} data-tone={tone}>{delta !== null && <span className="bilan-marker" style={{ left: `${position}%` }} />}</span>
    </Button></PopoverTrigger><PopoverContent className="bilan-page bilan-help-content" collisionPadding={12}><p>{definition}</p>{!uniform && <p className="mt-2">{en ? "Target delta = measured mean − target mean, calculated on the same measured keys. Green: ±T; amber: up to ±2T; red: beyond ±2T." : "Écart cible = moyenne mesurée − moyenne cible, sur les mêmes touches pesées. Vert : ±T ; ambre : jusqu’à ±2T ; rouge : au-delà de ±2T."}</p>}</PopoverContent></Popover>
    <Button variant="ghost" className="bilan-triangle" onClick={toggle} aria-expanded={open} aria-label={`${en ? "Registers" : "Registres"} — ${title}`}>{open ? "▴" : "▾"}</Button>
    <div className="bilan-detail" data-open={open} aria-hidden={!open}>{registers.map(r => <div key={r.name}><span>{r.name}</span><strong data-tone={r.tone}>{r.value}</strong></div>)}</div>
  </div>;
}
export function BilanDashboard({ profile, info, measurementDate, onExport }: { profile: RefProfile; info: Record<string, string>; measurementDate: string; onExport: () => void }) {
  const lang = useLang(); const en = lang === "en"; const prefs = usePreferences();
  const [open, setOpen] = useState<boolean[]>(Array(6).fill(false));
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
  const format = (v: number | null) => v === null ? "—" : `${v.toLocaleString(en ? "en-GB" : "fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} g`;
  const uniformity = useMemo(() => targets ? uniformityStats(keys, targets) : null, [keys, targets]);
  const uniformLabel = (v: number | null, balance: boolean) => { if (v === null) return "—"; const tone = deltaTone(v, prefs.corridorG); return balance ? (en ? { good: "Good", warn: "Fair", bad: "Weak", muted: "—" } : { good: "Bon", warn: "Correct", bad: "Faible", muted: "—" })[tone] : (en ? { good: "Very regular", warn: "Regular", bad: "Needs attention", muted: "—" } : { good: "Très régulier", warn: "Régulier", bad: "À reprendre", muted: "—" })[tone]; };
  const toggle = (i: number) => setOpen(old => old.map((v, j) => j === i ? !v : v));
  const cards = titles.map((title, i) => {
    const metric = (["wd", "wa", "friction", "balance"] as const)[i];
    const stats = metric && target ? metricStats(profile, target, metric) : null;
    const rawStats = metric && !target ? metricStats(profile, profile, metric) : null;
    const uniform = !metric; const balance = i === 5;
    const uniformValue = uniformity ? (balance ? uniformity.balance : uniformity.dispersion) : null;
    const delta = metric ? stats?.delta ?? null : uniformValue;
    const value = metric ? format(stats?.value ?? rawStats?.value ?? null) : uniformLabel(uniformValue, balance);
    const registers = REGISTERS.map((r, j) => {
      if (metric && target) { const s = metricStats(profile, target, metric, r.first, r.last); return { name: registerNames[j] ?? "", value: format(s.value), tone: deltaTone(s.delta, prefs.corridorG) }; }
      const s = targets ? uniformityStats(keys, targets, r.first, r.last) : null; const v = s ? balance ? s.balance : s.dispersion : null;
      return { name: registerNames[j] ?? "", value: metric ? "—" : `${uniformLabel(v, balance)}${v === null ? "" : ` · ${format(v)}`}`, tone: deltaTone(v, prefs.corridorG) };
    });
    return <MetricCard key={title} title={title} value={value} detail={balance ? `${en ? "peak" : "pic"} ${format(uniformity?.peak ?? null)}` : `${uniformity?.count ?? 0} ${en ? "keys" : "touches"}`} delta={delta} tolerance={prefs.corridorG} definition={(en ? DEFINITIONS.en : DEFINITIONS.fr)[i] ?? ""} open={open[i] ?? false} toggle={() => toggle(i)} registers={registers} uniform={uniform} en={en} />;
  });
  const serial = `${info["sn_prefix"] ?? ""}${info["sn_num"] ?? ""}${info["sn_suffix"] ?? ""}`;
  const summary = `${info["marque"] || "—"} ${info["modele"] || ""} · N° ${serial || "—"} · ${info["fabrication"] || "—"} · ${en ? "Measured" : "Mesure du"} ${measurementDate || "—"}`;
  const renderPoint = (point: PointAttention) => { const copy = en ? englishPoint(point) : point; return <article className="bilan-card bilan-point" key={point.id}><span className="bilan-severity" data-severity={point.severity}>{en ? { A_REPRENDRE: "NEEDS ATTENTION", A_SURVEILLER: "MONITOR", INFO: "INFO" }[point.severity] : { A_REPRENDRE: "À REPRENDRE", A_SURVEILLER: "À SURVEILLER", INFO: "INFO" }[point.severity]} · {copy.category}</span><h3>{copy.title}</h3><p>{copy.description}</p><Button asChild variant="link" className="bilan-link mt-auto"><Link to="/comparer">{en ? "View in the workshop ›" : "Voir dans l’Atelier ›"}</Link></Button></article>; };
  const displayed = useMemo(() => {
    const merged = new Map<string, PointAttention>();
    points.forEach(p => { const key = p.affectedZone ? `${p.severity}:${p.affectedZone}` : p.id; const old = merged.get(key); merged.set(key, old ? { ...old, title: `${old.title} · ${p.title}`, description: `${old.description} ${p.description}` } : p); });
    const all = [...merged.values()]; const final = all.find(p => p.id === "verdict-design-vs-regulation");
    return all.filter(p => p.id !== "verdict-design-vs-regulation").slice(0, final ? 5 : 6).concat(final ? [final] : []);
  }, [points]);
  return <div className="bilan-page space-y-4">
    <div className="flex justify-end pb-2"><Button className="bilan-export" onClick={onExport}><FileDown />{en ? "Export Bilan PDF" : "Exporter le Bilan PDF"}</Button></div>
    <section className="bilan-panel"><div className="bilan-heading"><h1>{en ? "Static touch index" : "Indice de toucher statique"}<Help label={en ? "Index calculation" : "Calcul de l’indice"} text={en ? "The index combines downweight deviation from the target, an upweight shortfall penalty, and irregularity beyond tolerance (including black/white imbalance). The green zone corresponds to the engine's tolerance, with a minimum of 1.5 g. Static measurements do not measure hammer inertia." : "L’indice cumule l’écart au poids descendant cible, une pénalité de remontée sous la cible et l’irrégularité au-delà de la tolérance (dont le déséquilibre N/B). La zone verte correspond à la tolérance du moteur, au minimum 1,5 g. Les mesures statiques ne mesurent pas l’inertie des marteaux."} /></h1><span className="bilan-summary">{summary}</span></div>
      <div className="bilan-its-layout"><div className="bilan-card p-4"><div className="bilan-verdict">{its ? (en ? LABELS.en : LABELS.fr)[labelIndex(its.global)] : "—"}</div><Scale metric={its?.global ?? null} en={en} /></div><div className="bilan-card p-4">{REGISTERS.map((r, i) => { const metric = its && keys.some(k => k.keyIndex >= r.first && k.keyIndex <= r.last && k.pd !== null && k.pr !== null) ? its[r.id] : null; return <div className="bilan-register-row" key={r.id}><strong>{registerNames[i]}</strong><strong>{metric ? (en ? LABELS.en : LABELS.fr)[labelIndex(metric)] : "—"}</strong><Scale metric={metric} mini en={en} /></div>; })}</div></div>
    </section>
    <div className="bilan-measures"><section className="bilan-panel"><h2 className="bilan-title">{en ? "Static weights — Averages" : "Poids statiques - Moyennes"}</h2><div className="bilan-four">{cards.slice(0,4)}</div></section><section className="bilan-panel"><h2 className="bilan-title">{en ? "Mechanical uniformity" : "Uniformité mécanique"}</h2><Button variant="ghost" className="bilan-triangle bilan-global" aria-label={en ? "All registers" : "Tous les registres"} aria-expanded={open.every(Boolean)} onClick={() => setOpen(Array(6).fill(!open.every(Boolean)))}>{open.every(Boolean) ? "▴" : "▾"}</Button><div className="bilan-two">{cards.slice(4)}</div></section></div>
    <section><div className="bilan-secondary mb-1 text-right">{en ? "Reference" : "Référence"} : {kind ? `${prefs.targetMode === "custom" ? (en ? "custom target" : "cible personnalisée") : (en ? "standard target" : "cible standard")} (${kind === "grand" ? (en ? "grand" : "queue") : (en ? "upright" : "droit")}) · ${en ? "tolerance" : "tolérance"} ±${prefs.corridorG.toLocaleString(en ? "en-GB" : "fr-FR")} g` : "—"}</div><div className="bilan-chart"><BilanChartPresentation.Provider value={true}><ComparisonChart chartData={chartData} keyFilter="split" comparisonLabel="" comparisonShort="" currentBaseName="" targetLabel={en ? "Target" : "Cible"} simple autoDomain={false} sideMargin={80} forceSmooth={prefs.smoothDefault} /></BilanChartPresentation.Provider></div></section>
    <section className="bilan-panel"><h2 className="bilan-title text-left">{en ? "Points to check" : "Points d’attention"}</h2>{points.length > 4 ? (["A_REPRENDRE", "A_SURVEILLER", "INFO"] as const).map(severity => { const group = displayed.filter(p => p.severity === severity); if (!group.length) return null; return <details key={severity} open={severity === "A_REPRENDRE"} className="mb-3"><summary className="cursor-pointer py-2 font-bold bilan-severity" data-severity={severity}>{en ? { A_REPRENDRE: "Needs attention", A_SURVEILLER: "Monitor", INFO: "Information" }[severity] : { A_REPRENDRE: "À reprendre", A_SURVEILLER: "À surveiller", INFO: "Informations" }[severity]} ({group.length})</summary><div className="bilan-points">{group.map(renderPoint)}</div></details>; }) : <div className="bilan-points">{displayed.map(renderPoint)}</div>}{!points.length && <p className="bilan-secondary">{en ? "— No diagnostic available without measurements and a reference." : "— Diagnostic indisponible sans mesures et référence."}</p>}<p className="bilan-secondary mt-3">{en ? "Findings from measurements; intervention remains your decision." : "Constats tirés des mesures ; l’intervention reste votre décision."}</p></section>
  </div>;
}
