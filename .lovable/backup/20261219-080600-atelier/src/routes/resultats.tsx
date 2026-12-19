import { BilanDashboard } from "@/components/bilan/BilanDashboard";
import { enqueuePendingCloudSync } from "@/lib/cloud-sync-queue";
import { createFileRoute } from "@tanstack/react-router";
import { useLang } from "@/data/translations";
import { Button } from "@/components/ui/button";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { type RefProfile } from "@/lib/chart-data";
import { setCloudProfileSaved, setCompareUnlocked, setResultsVisited, setTopbarState, hasPianoConsent } from "@/lib/topbar-store";
import {
  buildCurrentPiano,
  loadCurrentPiano,
  saveCurrentPiano,
  saveCurrentPianoToCloud,
  findHistoryProfileId,
  type CurrentPiano,
} from "@/lib/current-piano";
import { fallbackZone } from "@/lib/climate";
import { parseDiagnosticCsv } from "@/lib/import-csv";
import { markCloudSync } from "@/lib/cloud-gate";
import { markCsvOrigin } from "@/lib/anti-bot";
import { DEMO_LOADED_EVENT, isDemoActive } from "@/lib/demo-mode";
import { DRAFT_EDITED_EVENT } from "@/lib/zoom-edit";
import { generateComparisonReport, type LandscapePage } from "@/lib/pdf-report";
import { pianoPdfName } from "@/lib/kw-file";

export const Route = createFileRoute("/resultats")({
  head: () => ({
    links: [{ rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" }],
    meta: [
      { title: "Bilan du toucher statique — KeyWeight" },
      {
        name: "description",
        content:
          "Indice de toucher statique, moyennes, uniformité et points d’attention du piano mesuré avec KeyWeight.",
      },
      { property: "og:title", content: "Bilan du toucher statique — KeyWeight" },
      {
        property: "og:description",
        content: "Synthèse du piano mesuré : indice statique, poids descendant, uniformité et points d’attention.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Resultats,
});

const DRAFT_ROWS_KEY = "ptw_draft_rows";
const DRAFT_INFO_KEY = "ptw_draft_info";

type Row = { wd: string; wa: string };
type Info = Record<string, string>;

function readDraft(): { rows: Row[]; info: Info } {
  const empty: Row[] = Array.from({ length: 88 }, () => ({ wd: "", wa: "" }));
  if (typeof window === "undefined") return { rows: empty, info: {} };
  let rows = empty;
  let info: Info = {};
  try {
    const raw = window.localStorage.getItem(DRAFT_ROWS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Row[]) : null;
    if (Array.isArray(parsed) && parsed.length === 88) rows = parsed;
  } catch {
    /* stockage indisponible */
  }
  try {
    const raw = window.localStorage.getItem(DRAFT_INFO_KEY);
    const parsed = raw ? (JSON.parse(raw) as Info) : null;
    if (parsed && typeof parsed === "object") info = parsed;
  } catch {
    /* stockage indisponible */
  }
  return { rows, info };
}

const parseWeight = (value: string): number | null => {
  const n = Number(String(value ?? "").trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Construit le profil 88 touches du piano actuel à partir du brouillon de saisie. */
function profileFromRows(rows: Row[]): RefProfile {
  const wd: number[] = [];
  const wa: number[] = [];
  const friction: number[] = [];
  const balance: number[] = [];
  rows.forEach((row) => {
    const a = parseWeight(row.wd);
    const d = parseWeight(row.wa);
    const valid = a !== null && d !== null && a > d;
    wd.push(valid ? a : Number.NaN);
    wa.push(valid ? d : Number.NaN);
    friction.push(valid ? (a - d) / 2 : Number.NaN);
    balance.push(valid ? (a + d) / 2 : Number.NaN);
  });
  return { wd, wa, friction, balance };
}

function Resultats() {
  const lang = useLang();
  const en = lang === "en";
  // Lecture synchrone dès le premier rendu : aucun état vide transitoire.
  const [draft, setDraft] = useState<{ rows: Row[]; info: Info }>(() => readDraft());
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    // Jalon de parcours : la visite de cette page débloque « Comparer ».
    setResultsVisited(true);
    const accepted = hasPianoConsent();
    setConsent(accepted);
    setCompareUnlocked(accepted);
    // La fiche démo peut arriver de la base après l'ouverture de la page :
    // on relit alors le brouillon pour tracer moyennes et courbes.
    const onDemoLoaded = () => setDraft(readDraft());
    window.addEventListener(DEMO_LOADED_EVENT, onDemoLoaded);
    window.addEventListener(DRAFT_EDITED_EVENT, onDemoLoaded);
    return () => {
      window.removeEventListener(DEMO_LOADED_EVENT, onDemoLoaded);
      window.removeEventListener(DRAFT_EDITED_EVENT, onDemoLoaded);
    };
  }, []);

  // Bouton « Importer » de la barre supérieure : ouvre le sélecteur de fichier
  // CSV du système, exactement comme sur la page Saisie.
  useEffect(() => {
    const open = () => importInputRef.current?.click();
    window.addEventListener("piano-import-csv", open);
    return () => window.removeEventListener("piano-import-csv", open);
  }, []);

  /** Applique un CSV Touchweight aux moyennes et graphiques de cette page. */
  const importCsvContent = (content: string) => {
    try {
      const { fields, rows: imported } = parseDiagnosticCsv(content);
      const nextRows: Row[] = imported.map((r) => ({ wd: r.wd, wa: r.wa }));
      const nextInfo: Info = {
        marque: fields["brand"] ?? "",
        modele: fields["model"] ?? "",
        type_piano: fields["type_piano"] ?? "",
        sn_num: fields["serial_number"] ?? "",
        fabrication: fields["manufacture_year"] ?? "",
        pays: fields["pays"] ?? "",
        ville: fields["ville"] ?? "",
        entretien: fields["maintenance_type"] ?? "",
        usage_level: fields["usage_level"] ?? "",
        remarques: fields["remarques"] ?? "",
      };
      try {
        window.localStorage.setItem(DRAFT_ROWS_KEY, JSON.stringify(nextRows));
        window.localStorage.setItem(DRAFT_INFO_KEY, JSON.stringify(nextInfo));
      } catch {
        /* stockage indisponible */
      }
      saveCurrentPiano(
        buildCurrentPiano({
          brand: nextInfo["marque"] ?? "",
          model: nextInfo["modele"] ?? "",
          serial_number: nextInfo["sn_num"] ?? "",
          type_piano: nextInfo["type_piano"] ?? "",
          manufacture_year: Number(nextInfo["fabrication"]) || null,
          climate_zone: String(loadCurrentPiano()?.climate_zone || fallbackZone(nextInfo["pays"] ?? "")),
          maintenance_type: nextInfo["entretien"] ?? "",
          usage_level: nextInfo["usage_level"] ?? "",
          city: nextInfo["ville"] ?? "",
          country: nextInfo["pays"] ?? "",
          remarks: nextInfo["remarques"] ?? "",
          wd: nextRows.map((r) => r.wd),
          wa: nextRows.map((r) => r.wa),
        }),
      );
      setDraft({ rows: nextRows, info: nextInfo });
      const accepted = hasPianoConsent();
      setConsent(accepted); setCompareUnlocked(accepted);
      markCsvOrigin(true);
      toast.success(en ? "CSV file imported." : "Fichier CSV importé.");
    } catch {
      toast.error(en ? "Invalid CSV file." : "Fichier CSV invalide.");
    }
  };

  const { rows, info } = draft;
  const mine = useMemo(() => profileFromRows(rows), [rows]);

  // Export-only mirrors share the exact Bilan presentation and authored findings.
  const [pdfMounted, setPdfMounted] = useState(false);
  const pdfSummaryRef = useRef<HTMLDivElement>(null);
  const pdfFindingsRef = useRef<HTMLDivElement>(null);
  const exportingRef = useRef(false);
  useEffect(() => {
    const onPdf = () => {
      if (exportingRef.current || (!isDemoActive() && !hasPianoConsent())) return;
      exportingRef.current = true;
      setTopbarState({ isExporting: true, exportProgress: 0 });
      setPdfMounted(true);
      void (async () => {
        try {
          await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
          if (!pdfSummaryRef.current || !pdfFindingsRef.current) throw new Error("Bilan export mirrors unavailable");
          const pages: LandscapePage[] = [
            { blocks: [pdfSummaryRef.current], layout: "column", title: en ? "STATIC TOUCH REPORT" : "BILAN DU TOUCHER STATIQUE", underline: false },
            { blocks: [pdfFindingsRef.current], layout: "column", title: en ? "FINDINGS AND CONCLUSION" : "CONSTATS ET CONCLUSION", underline: false },
          ];
          await generateComparisonReport(pages, pianoPdfName("BILAN", draft.info), 1, 2, true);
        } catch (error) {
          console.warn("[pdf] export bilan", error);
          toast.error(en ? "Unable to export the Bilan PDF." : "Impossible d’exporter le Bilan PDF.");
        } finally {
          exportingRef.current = false;
          setTopbarState({ isExporting: false, exportProgress: 0 });
          setPdfMounted(false);
        }
      })();
    };
    window.addEventListener("piano-export-pdf", onPdf);
    return () => window.removeEventListener("piano-export-pdf", onPdf);
  }, [draft.info, en]);

  /**
   * Construit la fiche cloud. La ville, le pays et la zone climatique proviennent
   * STRICTEMENT de la fiche locale enrichie (loadCurrentPiano), scellée par le
   * bouton « Résultats & Graphiques > » via fetchGeoAndClimate() : aucune lecture
   * hybride sur info["ville"]/info["pays"], qui restent vides par conception.
   */
  const buildPiano = (): CurrentPiano => {
    const saved = loadCurrentPiano();
    return buildCurrentPiano({
      brand: info["marque"] ?? "",
      model: info["modele"] ?? "",
      serial_number: `${info["sn_prefix"] ?? ""}${info["sn_num"] ?? ""}${info["sn_suffix"] ?? ""}`,
      type_piano: info["type_piano"] ?? "",
      manufacture_year: Number(info["fabrication"]) || null,
      climate_zone: saved?.climate_zone ?? "",
      maintenance_type: info["entretien"] ?? "",
      usage_level: info["usage_level"] ?? "",
      city: saved?.city ?? "",
      country: saved?.country ?? "",
      remarks: info["remarques"] ?? "",
      wd: rows.map((r) => r.wd),
      wa: rows.map((r) => r.wa),
    });
  };

  const demoActive = isDemoActive();
  const unlocked = demoActive || consent;

  /**
   * Écriture cloud unique (création au clic sur « J'accepte », ou mise à jour
   * silencieuse en arrière-plan). `silent` supprime les messages à l'écran.
   */
  const writeCloud = async (silent = false) => {
    if (busy) return;
    setConsent(true);
    setCompareUnlocked(true);
    try { window.sessionStorage.setItem("rgpd-cgu-consent", "1"); } catch { /* stockage indisponible */ }
    setBusy(true);
    // Désactive uniquement l'onglet Saisie (infobulle au survol)
    // tant que la double écriture cloud n'est pas confirmée.
    setTopbarState({ cloudSaving: true });
    const toastId = `cloud-save-${Date.now()}`;
    try {
      const piano = buildPiano();
      saveCurrentPiano(piano);
      const pendingRows = rows.map((r) => ({ wd: String(r.wd ?? ""), wa: String(r.wa ?? "") }));
      // Hors ligne : envoi Cloud mis en attente, rejoué au retour du réseau.
      if (!navigator.onLine) {
        enqueuePendingCloudSync(piano, pendingRows);
        return;
      }
      const historyId = await findHistoryProfileId(piano.serial_number);
      const history = await saveCurrentPianoToCloud(piano, historyId);
      if (!history.ok) {
        if (!silent) {
          toast.error(`${en ? "Archiving failed:" : "Archivage impossible :"} ${history.error ?? (en ? "network error" : "erreur réseau")}`, { id: toastId });
        }
        return;
      }
      markCloudSync(rows);
      markCsvOrigin(false);
      // Mémorise l'état d'envoi pour la page Saisie : sans cela, un retour
      // sur Saisie après une création faite ici croyait le profil jamais
      // envoyé (ni dialogue Mise à jour / Nouvel historique, ni synchro).
      try {
        window.sessionStorage.setItem(
          "ptw_cloud_session_state",
          JSON.stringify({
            id: history.id ?? "",
            serial: piano.serial_number,
            date: piano.measurement_date,
            rows,
          }),
        );
      } catch {
        /* stockage indisponible */
      }
      setCloudProfileSaved(true);
    } catch {
      enqueuePendingCloudSync(buildPiano(), rows);
      if (!silent) toast.error(en ? "Cloud unavailable; sharing is queued." : "Cloud indisponible ; partage mis en attente.");
    } finally {
      setBusy(false);
      setTopbarState({ cloudSaving: false });
    }
  };

  return (
    <main className="mx-auto w-full max-w-[1120px] px-6 pb-10 pt-1.5">
      {pdfMounted && <div aria-hidden="true" className="absolute -left-[9999px] top-0 invisible pointer-events-none print:visible print:static">
        <div ref={pdfSummaryRef} className="!visible w-[1250px] bg-white"><BilanDashboard profile={mine} info={info} measurementDate={loadCurrentPiano()?.measurement_date ?? ""} exportPart="summary" /></div>
        <div ref={pdfFindingsRef} className="!visible w-[1250px] bg-white"><BilanDashboard profile={mine} info={info} measurementDate={loadCurrentPiano()?.measurement_date ?? ""} exportPart="findings" /></div>
      </div>}
      <input
        ref={importInputRef}
        type="file"
        accept=".csv,text/csv"
        style={{ display: "none" }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => importCsvContent(String(reader.result ?? ""));
          reader.onerror = () => toast.error(en ? "Unable to read the file." : "Lecture du fichier impossible.");
          reader.readAsText(file, "utf-8");
        }}
      />
      {unlocked && <BilanDashboard profile={mine} info={info} measurementDate={loadCurrentPiano()?.measurement_date ?? ""} onExport={() => window.dispatchEvent(new CustomEvent("piano-export-pdf"))} />}
      <div className="relative">
            {!unlocked && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center p-4"
                style={{ background: "rgba(0,0,0,0.15)" }}
              >
                <div className="w-full max-w-lg rounded-md border border-gray-300 bg-white p-6 text-center shadow-lg">
                      <p className="text-[0.85rem] font-medium leading-relaxed !text-gray-900">
                        {en
                          ? "This piano's profile will be added to the CLOUD KeyWeight community database. Thank you for your contribution!"
                          : "Le profil de ce piano va compléter la base de données de la communauté CLOUD KeyWeight. Merci de votre collaboration !"}
                      </p>
                      <Button variant="outline"
                        type="button"
                        disabled={busy}
                        onClick={() => void writeCloud()}
                        className="mt-5 rounded-md border-2 border-black bg-white px-6 py-1.5 text-[0.85rem] font-bold !text-black transition-colors hover:bg-gray-100 disabled:opacity-60"
                      >
                        {en ? "I accept" : "J'accepte"}
                      </Button>
                      {busy && (
                        <p className="mt-4 text-xs font-medium !text-gray-900">
                          {en ? "Creating piano profile on cloud…" : "Création profil piano sur cloud…"}
                        </p>
                      )}
                </div>
              </div>
            )}
      </div>
    </main>
  );
}
