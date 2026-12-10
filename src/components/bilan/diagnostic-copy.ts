import type { PointAttention } from "@/utils/diagnosticEngine";
/** English display copy; the supplied engine and its French outputs remain intact. */
export function englishPoint(point: PointAttention): { category: string; title: string; description: string } {
  const nums = point.title.match(/\d+(?:[.,]\d+)?/g) ?? [];
  const details = point.description.match(/\d+(?:[.,]\d+)?/g) ?? [];
  const n = nums[0] ?? "—";
  const zone = point.affectedZone ?? "—";
  const entries: Record<string, [string, string, string]> = {
    "regle-or-friction": ["WORKSHOP PRIORITY · FRICTION", `High average friction (${n} g)`, "The supplied diagnostic recommends addressing friction before changing key leading or balance weight."],
    "friction-critique-locale": ["CRITICAL FRICTION", `${n} key(s) with excessive friction`, `Peak ${details[0] ?? "—"} g at ${zone}. The diagnostic associates this with tight or oxidised centres or swollen key-bushing cloth.`],
    "retour-paresseux": ["INSUFFICIENT RETURN", `Upweight below 17 g on ${nums[1] ?? "—"} key(s)`, `Minimum ${details[0] ?? "—"} g at ${zone}. The diagnostic associates this with friction or weak repetition springs.`],
    "sauts-brusques": ["UNIFORMITY · ABRUPT CHANGE", `${n} discontinuity(s) above 3.5 g`, `Measured changes: ${point.description.split(". Défaut")[0]?.replace("Écart soudain sur ", "") ?? "—"}. The diagnostic suggests checking local regulation.`],
    "coupure-etouffoirs": ["DAMPER REGULATION", "No drop at the damper cutoff", `Measured drop ${details[0] ?? "—"} g; expected 2–4 g. Check damper timing at the end of the dampered range.`],
    "profil-nominal": ["GLOBAL PROFILE · NOMINAL", "Optimal static balance", "A balanced compromise between attack control, balance weight and repetition."],
    "profil-design-lourd": ["GLOBAL PROFILE · DESIGN", "Structural heaviness", "High downweight and upweight: a profile the diagnostic associates with hammer mass or leverage."],
    "profil-cumul": ["GLOBAL PROFILE · COMBINED", "Heavy and restrained touch", "The diagnostic suggests a combination of leverage or key leading and excessive friction."],
    "profil-freinage": ["GLOBAL PROFILE · REGULATION", "Mechanical braking", "The diagnostic associates this profile with excessive friction rather than balance weight."],
    "profil-piege": ["GLOBAL PROFILE · REGULATION", "Key leading masked by friction", "Normal downweight can conceal high key leading compensated by friction."],
    "profil-usure": ["GLOBAL PROFILE · WEAR", "Very free or worn action", "Very low friction and high responsiveness; the diagnostic suggests checking centres and bushings."],
    "profil-leger": ["GLOBAL PROFILE · LIGHT TOUCH", "Light and fluid touch", "Low friction combined with generous key leading or lighter hammers."],
    "profil-surplombage": ["GLOBAL PROFILE · KEY LEADING", "Very light touch, slow return", "The diagnostic associates this profile with key leading, light hammers or weak springs."],
    "profil-anomalie-mesure": ["MEASUREMENT CHECK", "Atypical low downweight / high upweight", "Very low friction: check calibration and measurement procedure."],
  };
  if (point.id === "verdict-design-vs-regulation") {
    const defect = point.severity === "A_REPRENDRE";
    const light = point.title.includes("légère"); const hybrid = point.title.includes("hybride"); const design = point.title.includes("Signature");
    return { category: "ORIGIN · DESIGN VS REGULATION", title: defect ? "Regulation / wear signature" : hybrid ? "Possible hybrid design or excess key leading" : design ? (light ? "Light design signature" : "Design signature") : "Behaviour consistent with manufacturing standards", description: defect ? "The supplied diagnostic identifies local friction, return, continuity or damper-cutoff anomalies and excludes a healthy factory-design signature." : "The supplied diagnostic associates this measured profile with the instrument's design. Confirm against the model reference." };
  }
  const entry = entries[point.id];
  return entry ? { category: entry[0], title: entry[1], description: entry[2] } : { category: "MEASUREMENTS", title: "Diagnostic finding", description: "Review this measured finding in the workshop." };
}
