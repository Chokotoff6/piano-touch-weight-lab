import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OctaveKeypad } from "@/components/OctaveKeypad";
import { keypadEntry, keypadErase } from "@/lib/weighing-engine";
import { setCorridorG, usePreferences } from "@/lib/preferences";

export function ToleranceButton({ zoomed, lang, compact = false }: { zoomed: boolean; lang: string; compact?: boolean }) {
  const { corridorG } = usePreferences();
  const [draft, setDraft] = useState(String(corridorG));
  useEffect(() => setDraft(String(corridorG)), [corridorG]);
  const commit = () => {
    const v = Number(draft.replace(",", "."));
    if (Number.isFinite(v) && v >= 0) setCorridorG(v); else setDraft(String(corridorG));
  };
  const [padOpen, setPadOpen] = useState(false);
  const replaceTol = useRef(true);
  const onTolKey = (key: string) => {
    if (key === "UNDO" || key === "REDO") return;
    setDraft((cur) => { const next = key === "ERASE" ? keypadErase(cur) : keypadEntry(cur, key, replaceTol.current); replaceTol.current = false; return next; });
  };
  const closePad = () => { commit(); setPadOpen(false); };
  return (
    <label
      data-pdf-hide
      title={lang === "en" ? "Tolerance" : "Tolérance"}
      onClick={(event) => event.stopPropagation()}
      className={`relative flex cursor-text items-center rounded-full [border-width:1.6px] !border-black bg-command-surface font-medium !text-black ${zoomed ? "gap-[0.35rem] px-[0.65rem] py-[0.32rem] text-[0.85rem]" : "gap-1 px-2 py-[7px] text-[0.68rem]"}`}
    >
      {!compact && <AlertTriangle size={zoomed ? 17 : 14} strokeWidth={2.5} className="shrink-0 !text-black" />}
      <span className="!text-black">±</span>
      <input
        type="text"
        inputMode={typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches ? "none" : "decimal"}
        aria-label={lang === "en" ? "Tolerance" : "Tolérance"}
        value={draft}
        onFocus={(event) => { event.currentTarget.select(); replaceTol.current = true; setPadOpen(true); }}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => { commit(); setPadOpen(false); }}
        onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") { commit(); event.currentTarget.blur(); } }}
        className={`rounded border border-gray-300 bg-tolerance-surface text-center !text-black ${zoomed ? "w-[3.2rem]" : "w-[1.9rem]"}`}
      />
      <span className="!text-black">g</span>
      {padOpen && (
        <span role="dialog" aria-label={lang === "en" ? "Tolerance keypad" : "Pavé tolérance"} onPointerDown={(e) => e.preventDefault()}
          className="absolute left-0 bottom-full z-[160] mb-2 flex flex-col items-center gap-1 rounded-md border-2 border-black bg-white p-2 shadow-lg">
          <span className="relative block h-[168px] w-[162.4px]"><span className="absolute left-0 top-0 block origin-top-left scale-[0.7]"><OctaveKeypad onKey={onTolKey} en={lang === "en"} width={232} height={240} canUndo={false} canRedo={false} /></span></span>
          <Button variant="outline" size="sm" onClick={(e) => { e.preventDefault(); closePad(); }}>OK</Button>
        </span>
      )}
    </label>
  );
}

export function AlertToleranceControl({ on, onToggle, lang, zoomed }: { on: boolean; onToggle: () => void; lang: string; zoomed: boolean }) {
  return <div data-pdf-hide className={`chart-alert-capsule${on ? "" : " is-off"}`} onPointerDown={e => e.stopPropagation()}>
    <button type="button" aria-pressed={on} onClick={onToggle}>⚠ {lang === "en" ? "Alerts" : "Alertes"} {on ? "ON" : "OFF"}</button>
    <ToleranceButton zoomed={zoomed} lang={lang} compact />
  </div>;
}
