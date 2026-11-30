import { enqueuePendingCloudSync } from "@/lib/cloud-sync-queue";
import { createFileRoute } from "@tanstack/react-router";
import { useLang } from "@/data/translations";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { computeHealthScore, ALERT_LABELS, BADGE_LABELS } from "@/lib/score-sante";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AverageRow,
  AverageHeaderRow,
  AverageGuideLines,
  AverageFrame,
  ComparisonChart,
  Frame,
} from "@/routes/comparer";
import { buildChartData, type KeyFilter, type RefProfile } from "@/lib/chart-data";
import { setCloudProfileSaved, setCompareUnlocked, setResultsVisited, setTopbarState, useTopbarState } from "@/lib/topbar-store";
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
import { decideCloudAction, markCloudSync, resetConsent } from "@/lib/cloud-gate";
import { markCsvOrigin } from "@/lib/anti-bot";
import { DEMO_LOADED_EVENT, isDemoActive } from "@/lib/demo-mode";
import { DRAFT_EDITED_EVENT } from "@/lib/zoom-edit";
import { PianoSheetMirror } from "@/components/PianoSheetMirror";
import { generateComparisonReport, type LandscapePage } from "@/lib/pdf-report";
import { pianoPdfName } from "@/lib/kw-file";

export const Route = createFileRoute("/resultats")({
  head: () => ({
    meta: [
      { title: "Résultats — KeyWeight" },
      {
        name: "description",
        content:
          "Moyennes de touchweight statique de votre piano : poids descendant, poids ascendant, friction et balance.",
      },
      { property: "og:title", content: "Diagnostic de votre instrument" },
      {
        property: "og:description",
        content: "Moyennes de touchweight statique et courbe d'équilibre du clavier.",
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

const hasAnyValue = (profile: RefProfile) => profile.wd.some((value) => Number.isFinite(value));

function Resultats() {
  const lang = useLang();
  const en = lang === "en";
  const topbar = useTopbarState();
  // Lecture synchrone dès le premier rendu : aucun état vide transitoire.
  const [draft, setDraft] = useState<{ rows: Row[]; info: Info }>(() => readDraft());
  const health = useMemo(() => computeHealthScore(draft.rows), [draft.rows]);
  const [consent, setConsent] = useState(false);
  // État initial imposé : touches blanches et noires affichées séparément.
  const [keyFilter, setKeyFilter] = useState<KeyFilter>("split");
  // Mode Rapide actif : le graphique s'ouvre en rendu « Réel » (échelle 88 notes).
  const [smoothDefault, setSmoothDefault] = useState(true);
  const [busy, setBusy] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const averagesRef = useRef<HTMLDivElement>(null);
  const [averagesHeight, setAveragesHeight] = useState(0);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    // Lecture après montage (compatibilité rendu serveur) : si le Mode Rapide
    // est actif côté Saisie, le graphique s'ouvre en rendu « Réel ».
    try {
      // Ouverture imposée en « Lissé », même en Mode Rapide.
      setSmoothDefault(true);
    } catch {
      /* stockage indisponible */
    }
    setDraft(readDraft());
    // Jalon de parcours : la visite de cette page débloque « Comparer ».
    setResultsVisited(true);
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
      markCsvOrigin(true);
      toast.success(en ? "CSV file imported." : "Fichier CSV importé.");
    } catch {
      toast.error(en ? "Invalid CSV file." : "Fichier CSV invalide.");
    }
  };

  useEffect(() => {
    const node = averagesRef.current;
    if (!node) return;
    const update = () => setAveragesHeight(node.offsetHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Scroll lock identique à la page Comparer : arrêt du défilement quand le cadre
  // « Friction mécanique » atteint la bordure basse du cadre sticky « Moyennes ».
  useEffect(() => {
    const clamp = () => {
      const frame = document.querySelector('[data-frame="fric"]');
      if (!frame) return;
      const frameTop = frame.getBoundingClientRect().top + window.scrollY;
      const limit = Math.max(0, Math.round(frameTop - ((stickTop ?? 127) + averagesHeight) - 5));
      if (window.scrollY > limit) window.scrollTo(0, limit);
    };
    clamp();
    window.addEventListener("scroll", clamp, { passive: true });
    window.addEventListener("resize", clamp);
    return () => {
      window.removeEventListener("scroll", clamp);
      window.removeEventListener("resize", clamp);
    };
  }, [averagesHeight]);

  const { rows, info } = draft;
  const mine = useMemo(() => profileFromRows(rows), [rows]);
  const hasData = hasAnyValue(mine);
  // Épuration : ni Cloud (orange) ni Usine (vert) sur cette page.
  const chartData = useMemo(() => buildChartData(hasData ? mine : null, null, null), [mine, hasData]);

  // --- Export PDF Bilan : Rapport d'atelier 3 pages depuis le miroir hors écran ---
  const mirrorAveragesRef = useRef<HTMLElement | null>(null);
  const mirrorSheetRef = useRef<HTMLElement | null>(null);
  const mirrorChartsRef = useRef<HTMLDivElement>(null);
  // Miroirs PDF montés uniquement pendant l'export (allège l'iPad).
  const [pdfMounted, setPdfMounted] = useState(false);
  const pdfSummaryLine = useMemo(() => {
    const info = draft.info;
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    const year = info["fabrication"]?.trim() || "—";
    const serial = `${info["sn_prefix"] ?? ""}${info["sn_num"] ?? ""}${info["sn_suffix"] ?? ""}`.trim();
    const BLACK_MOD = new Set([2, 5, 7, 10, 0]);
    let white = 0;
    let black = 0;
    rows.forEach((row, index) => {
      const filled = String(row.wd ?? "").trim() !== "" || String(row.wa ?? "").trim() !== "";
      if (!filled) return;
      if (BLACK_MOD.has((index + 1) % 12)) black += 1;
      else white += 1;
    });
    const main = `${info["marque"] ?? ""} ${info["modele"] ?? ""} (${year}) - SN ${serial}`.trim();
    const time = `${en ? "Measurement" : "Mesure"} ${p(now.getDate())}-${p(now.getMonth() + 1)}-${now.getFullYear()} - ${p(now.getHours())}:${p(now.getMinutes())}`;
    const count = en ? `- ${white} Whites / ${black} Blacks` : `- ${white} Blanches / ${black} Noires`;
    return `${main} / ${time} ${count}`;
  }, [draft.info, rows, en]);

  // Export PDF 2 pages : choix des pages par cases à cocher, sans aperçu.
  const [pdfDialog, setPdfDialog] = useState(false);
  const [pdfClient, setPdfClient] = useState(true);
  const [pdfWorkshop, setPdfWorkshop] = useState(true);
  const pdfChoice = useRef({ client: true, workshop: true });
  const mirrorScoreRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const ask = () => setPdfDialog(true);
    window.addEventListener("piano-export-pdf", ask);
    return () => window.removeEventListener("piano-export-pdf", ask);
  }, []);
  useEffect(() => {
    const onPdf = () => {
      window.dispatchEvent(new CustomEvent("piano-pdf-force-split"));
      setTopbarState({ isExporting: true, exportProgress: 0 });
      setPdfMounted(true);
      window.setTimeout(() => {
        void (async () => {
          try {
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
            const mirror = (id: string) =>
              mirrorChartsRef.current?.querySelector<HTMLElement>(`[data-frame="${id}"]`) ?? null;
            const keep = (list: Array<HTMLElement | null>) =>
              list.filter((el): el is HTMLElement => el !== null);
            const pages: LandscapePage[] = [
              ...(pdfChoice.current.client ? [{
                blocks: keep([mirrorScoreRef.current, mirrorAveragesRef.current, mirrorSheetRef.current]),
                layout: "column" as const,
                title: en ? "CLIENT REPORT" : "RAPPORT CLIENT",
                underline: false,
              }] : []),
              ...(pdfChoice.current.workshop ? [{
                blocks: keep([mirror("wd"), mirror("wa"), mirror("bal"), mirror("fric")]),
                layout: "column" as const,
                title: en ? "WORKSHOP SHEET" : "FICHE ATELIER",
                underline: false,
              }] : []),
            ].filter((page) => page.blocks.length > 0);
            if (pages.length === 0) return;
            await generateComparisonReport(pages, pianoPdfName("BILAN", draft.info), 1, pages.length);
          } catch (error) {
            console.warn("[pdf] export bilan", error);
          } finally {
            setTopbarState({ isExporting: false, exportProgress: 0 });
            setPdfMounted(false);
          }
        })();
      }, 150);
    };
    window.addEventListener("piano-export-pdf-run", onPdf);
    return () => window.removeEventListener("piano-export-pdf-run", onPdf);
  }, [draft.info, en]);

  const summary = useMemo(() => {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, "0");
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const hh = String(now.getHours()).padStart(2, "0");
    const mi = String(now.getMinutes()).padStart(2, "0");
    const brand = info["marque"] ?? "";
    const model = info["modele"] ?? "";
    const year = info["fabrication"]?.trim() || "—";
    const sn = `${info["sn_prefix"] ?? ""}${info["sn_num"] ?? ""}${info["sn_suffix"] ?? ""}`;
    const BLACK = new Set([2, 5, 7, 10, 0]);
    let white = 0;
    let black = 0;
    rows.forEach((row, index) => {
      const filled = String(row.wd ?? "").trim() !== "" || String(row.wa ?? "").trim() !== "";
      if (!filled) return;
      if (BLACK.has((index + 1) % 12)) black += 1;
      else white += 1;
    });
    const main = `${brand} ${model} (${year}) - SN ${sn}`;
    const time = `${en ? "Measurement" : "Mesure"} ${dd}-${mm}-${now.getFullYear()} - ${hh}:${mi}`;
    const count = ` - ${white} ${en ? "Whites" : "Blanches"} / ${black} ${en ? "Blacks" : "Noires"}`;
    const v = (s: string) => s.trim() || "—";
    const line = `${v(brand)}\u00A0\u00A0${v(model)} - ${year} - SN ${v(sn)} - ${time}${count}`;
    return { main, time, count, line };
  }, [info, rows, en]);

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
  const unlocked = demoActive || topbar.compareUnlocked;

  /**
   * Écriture cloud unique (création au clic sur « J'accepte », ou mise à jour
   * silencieuse en arrière-plan). `silent` supprime les messages à l'écran.
   */
  const writeCloud = async (silent = false) => {
    if (busy) return;
    setConsent(true);
    setBusy(true);
    // Désactive uniquement l'onglet Saisie (infobulle au survol)
    // tant que la double écriture cloud n'est pas confirmée.
    setTopbarState({ cloudSaving: true });
    const toastId: string | number = silent
      ? `cloud-silent-${Date.now()}`
      : toast.loading(en ? "Creating piano profile on cloud…" : "Création profil piano sur cloud…");
    try {
      const piano = buildPiano();
      saveCurrentPiano(piano);
      const pendingRows = rows.map((r) => ({ wd: String(r.wd ?? ""), wa: String(r.wa ?? "") }));
      // Hors ligne : envoi Cloud mis en attente, rejoué au retour du réseau.
      if (!navigator.onLine) {
        if (!silent) toast.dismiss(toastId);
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
      if (!silent) {
        toast.success(en ? "Measurements shared: chart and comparison unlocked." : "Mesures partagées : graphique et comparaison débloqués.", { id: toastId });
        setCloudProfileSaved(true);
      }
      setCompareUnlocked(true);
    } finally {
      setBusy(false);
      setTopbarState({ cloudSaving: false });
    }
  };

  // Aiguilleur central : exécuté à chaque arrivée sur la page Résultats.
  const gateRan = useRef(false);
  useEffect(() => {
    if (gateRan.current || !hasData) return;
    gateRan.current = true;
    // La fiche de démonstration ne doit jamais être soumise aux délais
    // anti-robot ni au dialogue d'écriture réservé aux vrais pianos.
    if (demoActive) {
      setBlocked(false);
      setCompareUnlocked(true);
      return;
    }
    const decision = decideCloudAction({ accepted: unlocked, rows });
    if (decision.kind === "blocked") {
      setBlocked(true);
      resetConsent();
      return;
    }
    // Plus d'écrasement silencieux : le choix Mise à jour / Nouvel historique
    // est tranché sur la page Saisie avant la navigation.
  }, [demoActive, hasData, unlocked, rows]);

  // Collage calé sur la position naturelle du cadre : aucune poussée vers le bas.
  const [stickTop, setStickTop] = useState<number | null>(null);
  useEffect(() => {
    const node = averagesRef.current;
    if (node) setStickTop(Math.round(node.getBoundingClientRect().top + window.scrollY));
  }, []);

  return (
    <main className="mx-auto w-full max-w-[1120px] px-6 pb-10 pt-6">
      {/* Miroir hors écran (jamais visible) : pages 1 à 3 du Rapport d'atelier. */}
      <Dialog open={pdfDialog} onOpenChange={setPdfDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>{en ? "PDF export" : "Export PDF"}</DialogTitle><DialogDescription>{en ? "Choose the pages to include." : "Choisissez les pages à inclure."}</DialogDescription></DialogHeader>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pdfClient} onChange={(e) => setPdfClient(e.target.checked)} />{en ? "Page 1 — Client report (score, averages)" : "Page 1 — Rapport client (score, moyennes)"}</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pdfWorkshop} onChange={(e) => setPdfWorkshop(e.target.checked)} />{en ? "Page 2 — Workshop sheet (4 curves)" : "Page 2 — Fiche atelier (4 courbes)"}</label>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setPdfDialog(false)}>{en ? "Cancel" : "Annuler"}</Button>
            <Button disabled={!pdfClient && !pdfWorkshop} onClick={() => { pdfChoice.current = { client: pdfClient, workshop: pdfWorkshop }; setPdfDialog(false); window.dispatchEvent(new CustomEvent("piano-export-pdf-run")); }}>{en ? "Export" : "Exporter"}</Button>
          </div>
        </DialogContent>
      </Dialog>
      {pdfMounted && (<>
      {health && (
        <div aria-hidden="true" className="absolute -left-[9999px] top-0 pointer-events-none">
          <div ref={mirrorScoreRef} className="w-[1250px] bg-white px-6 py-4 text-black">
            <div className="text-2xl font-black">{en ? "Touch Health Score" : "Score de Santé"} : {health.score}/100 — {health.badge} · {en ? BADGE_LABELS[health.badge].en : BADGE_LABELS[health.badge].fr}</div>
            {health.alerts.length > 0 && <div className="mt-1 text-lg font-semibold text-red-600">{health.alerts.map((a) => (en ? ALERT_LABELS[a].en : ALERT_LABELS[a].fr) + (a === "hardSpot" ? ` (${health.hardSpots.join(", ")})` : "")).join(" · ")}</div>}
          </div>
        </div>
      )}
      <PianoSheetMirror
        wd={mine.wd}
        wa={mine.wa}
        summary={pdfSummaryLine}
        averagesRef={(node) => {
          mirrorAveragesRef.current = node;
        }}
        sheetRef={(node) => {
          mirrorSheetRef.current = node;
        }}
      />
      <div aria-hidden="true" className="absolute -left-[9999px] top-0 pointer-events-none">
        <div ref={mirrorChartsRef} className="!w-[1250px] !min-w-[1250px] !max-w-[1250px] bg-white">
          <ComparisonChart
            chartData={chartData}
            keyFilter="split"
            comparisonLabel=""
            comparisonShort=""
            currentBaseName=""
            autoDomain
            sideMargin={60}
          />
        </div>
      </div>
      </>)}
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
      <div className="w-full">
        <div className="min-w-0">
          <div ref={averagesRef} style={stickTop === null ? undefined : { top: stickTop }} className="averages-scroll-shield sticky z-50 mb-[50px] w-full bg-card pb-2">
              {health && (
                <button type="button" data-pdf-hide aria-label={en ? "Touch Health Score" : "Score de Santé"} aria-pressed={healthOpen} onClick={() => setHealthOpen((o) => !o)} className={`absolute -top-[9px] right-4 z-[60] inline-flex h-[18px] w-[18px] items-center justify-center rounded-full border border-black text-[0.7rem] font-bold italic leading-none ${healthOpen ? "bg-black !text-white" : "bg-card !text-black"}`}>i</button>
              )}
              <Frame
                titleClassName="absolute -top-3.5 left-4 z-[52] max-w-[calc(100%-2rem)] whitespace-nowrap bg-card px-2 text-lg font-bold text-black"
                title={en ? "Averages" : "Moyennes"}
                className="h-fit"
              >
                <div className="relative">
                  <AverageHeaderRow />
                  <AverageFrame strong className="mt-2.5" name={en ? "Current piano" : "Piano actuel"} detail={<span title={summary.line}>{summary.line}</span>}>
                    <AverageRow chartData={chartData} source="cur" hasData={hasData} />
                  </AverageFrame>
                  {health && healthOpen && (
                    <div data-pdf-hide className="absolute right-0 top-0 z-[70] flex w-[min(24rem,90vw)] flex-col gap-1.5 rounded-lg border border-black bg-white p-3 text-sm !text-black shadow-lg">
                      <span className="font-bold">{en ? "Touch Health Score" : "Score de Santé"} : <span className="text-lg font-black">{health.score}/100</span></span>
                      <span className="rounded-md border border-black px-2 py-0.5 text-xs font-bold">{health.badge} · {en ? BADGE_LABELS[health.badge].en : BADGE_LABELS[health.badge].fr}</span>
                      {health.alerts.map((a) => (
                        <span key={a} className="text-xs font-semibold text-destructive">{en ? ALERT_LABELS[a].en : ALERT_LABELS[a].fr}{a === "hardSpot" ? ` (${health.hardSpots.join(", ")})` : ""}</span>
                      ))}
                    </div>
                  )}
                </div>
              </Frame>
          </div>

          <div className="relative mx-auto w-full">
            <div className={unlocked ? "" : "pointer-events-none select-none opacity-25"}>
              <ComparisonChart
                chartData={chartData}
                keyFilter={keyFilter}
                comparisonLabel=""
                comparisonShort=""
                currentBaseName=""
                autoDomain
                simple
                sideMargin={60}
                smoothDefault={smoothDefault}
                onCycleKeyFilter={() => setKeyFilter((value) => (value === "all" ? "split" : "all"))}
              />
            </div>



            {!unlocked && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center p-4"
                style={{ background: "rgba(0,0,0,0.15)" }}
              >
                <div className="w-full max-w-lg rounded-md border border-gray-300 bg-white p-6 text-center shadow-lg">
                  {blocked ? (
                    <p className="text-sm font-semibold !text-gray-900">
                      {en
                        ? "Sharing temporarily locked. Please continue your measurements in the workshop."
                        : "Partage temporairement verrouillé. Poursuivez vos mesures en atelier."}
                    </p>
                  ) : (
                    <>
                      <p className="text-[0.85rem] font-medium leading-relaxed !text-gray-900">
                        {en
                          ? "This piano's profile will be added to the CLOUD KeyWeight community database. Thank you for your contribution!"
                          : "Le profil de ce piano va compléter la base de données de la communauté CLOUD KeyWeight. Merci de votre collaboration !"}
                      </p>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void writeCloud()}
                        className="mt-5 rounded-md border-2 border-black bg-white px-6 py-1.5 text-[0.85rem] font-bold !text-black transition-colors hover:bg-gray-100 disabled:opacity-60"
                      >
                        {en ? "I accept" : "J'accepte"}
                      </button>
                      {busy && (
                        <p className="mt-4 text-xs font-medium !text-gray-900">
                          {en ? "Creating piano profile on cloud…" : "Création profil piano sur cloud…"}
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
