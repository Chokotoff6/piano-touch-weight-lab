export function nextCurveSelection(selected: string, active: string | undefined, previous: string) {
  return selected === "all" && active === "all" ? previous : selected;
}