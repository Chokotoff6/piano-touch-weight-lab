export type DeltaRef = "none" | "std" | "hist" | "cloud";
export type DeltaSource = Exclude<DeltaRef, "none">;

export function resolveDeltaReference(sources: readonly DeltaSource[], selected: DeltaRef): DeltaRef {
  if (selected === "none") return "none";
  if (sources.length === 1) return sources[0] ?? "none";
  return sources.includes(selected) ? selected : "none";
}

/** A newly activated source becomes the reference; manual None stays off otherwise. */
export function nextDeltaReference(sources: readonly DeltaSource[], previous: readonly DeltaSource[], selected: DeltaRef): DeltaRef {
  const added = sources.find(source => !previous.includes(source));
  return added ?? resolveDeltaReference(sources, selected);
}
