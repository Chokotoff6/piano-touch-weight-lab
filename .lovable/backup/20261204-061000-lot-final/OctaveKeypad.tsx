import { Button } from "@/components/ui/button";
import { Redo2, Undo2 } from "lucide-react";

/** Same 3 × 4 keypad for octave weighing and zoom editing. */
export function OctaveKeypad({ onKey, en, canUndo, canRedo, height, width }: { onKey: (key: string) => void; en: boolean; canUndo: boolean; canRedo: boolean; height: number; width: number }) {
  const keys = ["7", "8", "9", "4", "5", "6", "1", "2", "3"];
  const btn = "tablet-keypad-button h-full min-h-0 self-stretch py-0 flex items-center justify-center rounded-md font-bold text-foreground select-none disabled:!opacity-100 hover:bg-background";
  return (
    <div className="tablet-keypad tablet-keypad-frame grid shrink-0 grid-cols-3 grid-rows-4" style={{ height, width }}>
      {keys.map((key) => <Button variant="outline" key={key} type="button" className={btn} onPointerDown={(event) => { event.preventDefault(); onKey(key); }}>{key}</Button>)}
      <Button variant="outline" type="button" className={btn} disabled={!canUndo} onPointerDown={(event) => { event.preventDefault(); if (canUndo) onKey("UNDO"); }} aria-label={en ? "Undo" : "Annuler"} title={en ? "Undo" : "Annuler"}><Undo2 strokeWidth={2.75} className={`h-[1.1em] w-[1.1em] ${canUndo ? "" : "text-muted-foreground"}`} /></Button>
      <Button variant="outline" type="button" className={btn} onPointerDown={(event) => { event.preventDefault(); onKey("0"); }}>0</Button>
      <Button variant="outline" type="button" className={btn} disabled={!canRedo} onPointerDown={(event) => { event.preventDefault(); if (canRedo) onKey("REDO"); }} aria-label={en ? "Redo" : "Rétablir"} title={en ? "Redo" : "Rétablir"}><Redo2 strokeWidth={2.75} className={`h-[1.1em] w-[1.1em] ${canRedo ? "" : "text-muted-foreground"}`} /></Button>
    </div>
  );
}