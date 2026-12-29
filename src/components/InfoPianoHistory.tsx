import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatKwDate, referencePoint, type KwDocument } from "@/lib/kw-file";
import { historyAverages } from "@/lib/pdf-history";
import { ANTECEDENT_ITEMS, ANTECEDENTS_KEY, interventionLabel, parseAntecedents, useInterventions } from "@/lib/interventions";
import { ANTECEDENTS_CUSTOM_KEY, ANTECEDENTS_DATES_KEY, ANTECEDENTS_DETAILS_KEY, parseCustomAntecedents, parseAntecedentDates, parseAntecedentDetails } from "@/components/AntecedentsDialog";

export function InfoPianoHistory({ info, doc, en, onEdit }: { info: Record<string, string>; doc: KwDocument | null; en: boolean; onEdit: () => void }) {
  const catalog = [...ANTECEDENT_ITEMS, ...useInterventions()];
  const dates = parseAntecedentDates(info[ANTECEDENTS_DATES_KEY]);
  const details = parseAntecedentDetails(info[ANTECEDENTS_DETAILS_KEY]);
  const pinned = doc ? referencePoint(doc)?.id : null;
  const grams = (n: number | null) => n === null ? "—" : `${n.toFixed(1).replace(".", en ? "." : ",")} g`;
  const entries = [
    ...(doc?.history_points ?? []).map(point => {
      const avg = historyAverages(point.rows);
      return { id: `kw-${point.id}`, action: point.id === pinned ? (en ? "📌 Reference regulation" : "📌 Régulation de référence") : point.name || (en ? "Measurement" : "Mesure"), date: point.updated_at,
        detail: avg.count ? `${point.name ? `${point.name} · ` : ""}${avg.count} ${en ? "keys" : "touches"} · PD ${grams(avg.pd)} · PR ${grams(avg.pr)} · PE ${grams(avg.pe)} · F ${grams(avg.f)}` : point.name, pinned: point.id === pinned };
    }),
    ...parseAntecedents(info[ANTECEDENTS_KEY]).filter(id => id !== "initial").map(id => {
      const item = catalog.find(i => i.id === id);
      return { id: `past-${id}`, action: item ? interventionLabel(item, en) : id, date: dates[id] ?? "", detail: details[id] ?? "", pinned: false };
    }),
    ...parseCustomAntecedents(info[ANTECEDENTS_CUSTOM_KEY]).map((item, i) => ({ id: `custom-${i}`, action: item.label, date: item.date, detail: item.detail ?? "", pinned: false })),
  ].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.date.localeCompare(a.date));
  return <section className="info-history-card">
    <div className="info-history-heading"><h2>{en ? "INSTRUMENT HISTORY" : "HISTORIQUE INSTRUMENT"}</h2>
      <Button variant="outline" disabled={!entries.length} className="h-8 border-black text-xs" onClick={onEdit}>{en ? "Edit" : "Éditer"}</Button>
    </div>
    {!entries.length ? <div className="info-history-empty"><p>{en ? "No history points for this instrument." : "Aucun point d’historique pour cet instrument."}</p>
      <button type="button" className="list-chip" onClick={onEdit}>{en ? "Fill in" : "Renseigner"}</button>
    </div> : <div className="info-history-list">{entries.map(entry => entry.detail ? <details key={entry.id} className="info-history-entry">
      <summary><span className="info-history-action">{entry.action}</span><time>{formatKwDate(entry.date, en, entry.id.startsWith("kw-"))}</time><ChevronDown size={14} aria-hidden="true" /></summary>
      <p>{entry.detail}</p>
    </details> : <div key={entry.id} className="info-history-entry info-history-static"><span className="info-history-action">{entry.action}</span><time>{formatKwDate(entry.date, en, entry.id.startsWith("kw-"))}</time></div>)}</div>}
  </section>;
}