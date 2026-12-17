// Moyennes blanches / noires : deux pavés de taille identique, coins vifs, gris #808080.
export function KeyBadge({ value, black }: { value: string; black?: boolean }) {
  return (
    <span className={`inline-block min-w-[2.6rem] rounded-none border px-0.5 py-0 text-center !text-xs font-medium leading-tight tabular-nums ${black ? "border-[#808080] bg-[#808080] !text-white" : "border-[#808080] bg-white !text-black"}`}>
      {value === "—" ? "—" : (() => { const [i, d] = value.split("."); return <>{i}{d !== undefined ? <>.<span className="text-[0.6rem]">{d}</span></> : null} gr.</>; })()}
    </span>
  );
}

