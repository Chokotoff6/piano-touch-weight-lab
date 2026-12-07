import { Button } from "@/components/ui/button";

/** Same 3 × 4 keypad for octave weighing and zoom editing: last row Erase / 0 / Next. */
export function OctaveKeypad({ onKey, en, height, width }: { onKey: (key: string) => void; en: boolean; canUndo?: boolean; canRedo?: boolean; height: number; width: number }) {
  const keys = ["7", "8", "9", "4", "5", "6", "1", "2", "3"];
  const btn = "tablet-keypad-button !h-[95%] !w-[95%] !min-h-0 place-self-center py-0 flex items-center justify-center rounded-md font-bold text-foreground select-none disabled:!opacity-100";
  return (
    <div className="tablet-keypad grid shrink-0 grid-cols-3 grid-rows-4" style={{ height, width }}>
      {keys.map((key) => <Button variant="outline" key={key} type="button" className={btn} onPointerDown={(event) => { event.preventDefault(); onKey(key); }}>{key}</Button>)}
      <Button variant="outline" type="button" className={btn} onPointerDown={(event) => { event.preventDefault(); onKey("ERASE"); }} aria-label={en ? "Erase" : "Effacer"}>⌫</Button>
      <Button variant="outline" type="button" className={btn} onPointerDown={(event) => { event.preventDefault(); onKey("0"); }}>0</Button>
      <Button variant="outline" type="button" className={btn} onPointerDown={(event) => { event.preventDefault(); onKey("NEXT"); }} aria-label={en ? "Next" : "Suivante"}>➔</Button>
    </div>
  );
}
