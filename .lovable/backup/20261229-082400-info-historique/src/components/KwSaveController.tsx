import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useLang } from "@/data/translations";
import { HistoryPointDialog } from "@/components/HistoryPointDialog";
import { isDemoActive } from "@/lib/demo-mode";
import { syncAfterLocalAction } from "@/lib/cloud-sync-queue";
import {
  buildKwDocument, currentKwDocument, isKwUpToDate, readDraftProfile, rememberKwDocument,
  requestKwSave, SECURITY_BACKUP_KEY, shouldProposeHistoryPoint, writeKwFile, KW_DOCUMENT_CHANGED,
} from "@/lib/kw-file";

type Request = { reference: boolean; resolve: (ok: boolean) => void };

/** One local save dialog for weighing, curve edits and every measured PDF. */
export function KwSaveController() {
  const en = useLang() === "en";
  const [mode, setMode] = useState<"first" | "propose" | "name" | null>(null);
  const [dirty, setDirty] = useState(false);
  const pending = useRef<Request | null>(null);
  const writing = useRef(false);
  const handle = useRef<Exclude<Awaited<ReturnType<typeof writeKwFile>>, "cancelled">>(null);
  const finish = (ok: boolean) => {
    const req = pending.current;
    pending.current = null;
    setMode(null);
    req?.resolve(ok);
  };
  const save = async (name: string | null) => {
    if (writing.current) return;
    writing.current = true;
    try {
      window.dispatchEvent(new Event("piano-flush-draft"));
      const { info, rows } = readDraftProfile();
      const previous = currentKwDocument(info);
      const doc = buildKwDocument(info, rows, previous, name);
      if (pending.current?.reference) doc.reference_point_id = doc.active_point_id;
      const result = await writeKwFile(doc, handle.current);
      if (result === "cancelled") { finish(false); return; }
      handle.current = result;
      rememberKwDocument(doc);
      try { window.localStorage.setItem(SECURITY_BACKUP_KEY, JSON.stringify({ info, rows, savedToFile: true, at: Date.now() })); } catch { /* offline storage unavailable */ }
      finish(true);
      void syncAfterLocalAction();
    } catch {
      toast(en ? "Unable to save the .kw file. Your edits remain on this device." : "Impossible d’enregistrer le fichier .kw. Vos retouches restent sur cet appareil.", { duration: 5000 });
      finish(false);
    } finally { writing.current = false; }
  };
  const live = useRef({ save, en });
  live.current = { save, en };
  useEffect(() => {
    const refresh = () => {
      const { info, rows } = readDraftProfile();
      setDirty(!isDemoActive() && (rows.some(r => r.wd || r.wa) || Boolean(info["marque"] || info["modele"])) && !isKwUpToDate());
    };
    const request = (event: Event) => {
      const req = (event as CustomEvent<Request>).detail;
      if (pending.current || writing.current) { req.resolve(false); return; }
      window.dispatchEvent(new Event("piano-flush-draft"));
      pending.current = req;
      const { info, rows } = readDraftProfile();
      const previous = currentKwDocument(info);
      if (req.reference) setMode(previous ? "name" : "first");
      else if (!previous) setMode("first");
      else if (isKwUpToDate()) {
        toast(live.current.en ? "No changes to save." : "Aucune modification à enregistrer.", { duration: 5000 });
        finish(true);
      } else if (shouldProposeHistoryPoint(previous, rows)) setMode("propose");
      else void live.current.save(null);
    };
    const pdf = (event: Event) => {
      window.dispatchEvent(new Event("piano-flush-draft"));
      if (isDemoActive() || isKwUpToDate()) return;
      event.stopImmediatePropagation();
      const type = event.type;
      const detail = (event as CustomEvent<unknown>).detail;
      void requestKwSave().then(ok => {
        if (ok && isKwUpToDate()) window.dispatchEvent(new CustomEvent(type, { detail }));
      });
    };
    const importGuard = (event: Event) => {
      window.dispatchEvent(new Event("piano-flush-draft"));
      if (!isDemoActive() && !isKwUpToDate()) {
        const { info, rows } = readDraftProfile();
        if ((rows.some(r => r.wd || r.wa) || Boolean(info["marque"] || info["modele"])) && !window.confirm(live.current.en
          ? "Changes are not saved in a .kw file. Importing will replace them. Continue anyway?"
          : "Des modifications ne sont pas enregistrées dans un fichier .kw. L’import les remplacera. Continuer quand même ?")) event.stopImmediatePropagation();
      }
    };
    const resetHandle = () => { if (!writing.current) handle.current = null; refresh(); };
    window.addEventListener("piano-request-kw-save", request);
    window.addEventListener("piano-export-pdf", pdf, true);
    window.addEventListener("piano-export-history-pdf", pdf, true);
    window.addEventListener("piano-import-csv", importGuard, true);
    window.addEventListener(KW_DOCUMENT_CHANGED, resetHandle);
    window.addEventListener("ptw-draft-edited", refresh);
    window.addEventListener("piano-flush-draft", refresh);
    window.addEventListener("storage", refresh);
    document.addEventListener("input", refresh);
    document.addEventListener("pointerup", refresh);
    refresh();
    return () => {
      window.removeEventListener("piano-request-kw-save", request);
      window.removeEventListener("piano-export-pdf", pdf, true);
      window.removeEventListener("piano-export-history-pdf", pdf, true);
      window.removeEventListener("piano-import-csv", importGuard, true);
      window.removeEventListener(KW_DOCUMENT_CHANGED, resetHandle);
      window.removeEventListener("ptw-draft-edited", refresh);
      window.removeEventListener("piano-flush-draft", refresh);
      window.removeEventListener("storage", refresh);
      document.removeEventListener("input", refresh);
      document.removeEventListener("pointerup", refresh);
      pending.current?.resolve(false);
    };
  }, []);
  return <>
    {dirty && <span className="fixed bottom-2 right-3 z-[110] rounded border border-black bg-background px-2 py-1 text-xs text-foreground">{en ? ".kw not saved" : ".kw non enregistré"}</span>}
    <HistoryPointDialog open={mode !== null} en={en} mode={mode ?? "first"}
      boxClassName="z-[100002] !border-black !bg-white !text-black" btnClassName="rounded border border-black !bg-white px-3 py-1.5 text-sm font-bold !text-black"
      onCancel={() => { if (!writing.current) finish(false); }} onUpdateCurrent={() => { void save(null); }} onCreate={name => { void save(name); }} />
  </>;
}