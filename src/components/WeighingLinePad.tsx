import { Button } from "@/components/ui/button";

/** Shared weighing digits; pointer presses preserve the active field. */
export function WeighingLinePad({ onKey, en, layout = "line" }: { onKey: (key: string) => void; en: boolean; layout?: "line" | "grid" }) {
  const grid = layout === "grid";
  const keys = grid ? ["7", "8", "9", "4", "5", "6", "1", "2", "3", "0"] : ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];
  return (
    <div className={`tablet-keypad ${grid ? "mt-2 grid w-full grid-cols-3 gap-1.5" : "mx-auto flex h-[52px] w-[80%] items-center gap-1.5 py-1"}`} role="group" aria-label={en ? "Weighing keypad" : "Pavé de pesée"}>
      {keys.map((key) => (
        <Button variant="outline" key={key} type="button" tabIndex={-1} className={`tablet-keypad-button h-11 min-w-0 flex-1 select-none rounded-md px-0 py-0 text-lg font-bold text-foreground touch-manipulation ${grid && key === "0" ? "col-start-2" : ""}`} onPointerDown={(event) => { event.preventDefault(); onKey(key); }}>{key}</Button>
      ))}
      <Button variant="outline" type="button" tabIndex={-1} className="tablet-keypad-button h-11 min-w-0 flex-1 select-none rounded-md px-0 py-0 text-lg font-bold text-foreground touch-manipulation" aria-label={en ? "Erase" : "Effacer"} onPointerDown={(event) => { event.preventDefault(); onKey("ERASE"); }}><span className={grid ? "" : "text-[3em] leading-none"}>⌫</span></Button>
    </div>
  );
}