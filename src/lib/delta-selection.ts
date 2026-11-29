export type DeltaRef = "none" | "std" | "hist" | "cloud";
export type DeltaSource = Exclude<DeltaRef, "none">;

export function resolveDeltaReference(sources: readonly DeltaSource[], selected: DeltaRef): DeltaRef {
  if (sources.length === 1) return sources[0] ?? "none";
  return selected !== "none" && sources.includes(selected) ? selected : "none";
}
