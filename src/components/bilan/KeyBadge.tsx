import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useLang } from "@/data/translations";

// Moyennes blanches / noires : deux pavés de taille identique, coins vifs, gris #808080.
export function KeyBadge({ value, black }: { value: string; black?: boolean }) {
  const en = useLang() === "en";
  const label = black ? (en ? "Black keys average" : "Moyenne des touches noires") : (en ? "White keys average" : "Moyenne des touches blanches");
  return (
    <TooltipProvider delayDuration={0}><Tooltip><TooltipTrigger asChild>
      <span tabIndex={0} aria-label={label} className={`inline-block min-w-[2.6rem] rounded-none border px-0.5 py-0 text-center !text-xs font-medium leading-tight tabular-nums ${black ? "border-[#808080] bg-[#808080] !text-white" : "border-[#808080] bg-white !text-black"}`}>
        {value === "—" ? "—" : (() => { const [i, d] = value.split("."); return <>{i}{d !== undefined ? <>.<span className="text-[0.6rem]">{d}</span></> : null} g</>; })()}
      </span>
    </TooltipTrigger><TooltipContent className="chart-standard-help" side="top">{label}</TooltipContent></Tooltip></TooltipProvider>
  );
}

