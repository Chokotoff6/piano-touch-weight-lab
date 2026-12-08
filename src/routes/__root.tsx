import { saveDraftToKw } from "@/lib/kw-file";
import { installCloudSyncListener, isCloudUpToDate, setCloudSyncLanguage, syncAfterLocalAction } from "@/lib/cloud-sync-queue";
import "@/lib/stanwood-migration";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { initLang, setLang, useLang } from "@/data/translations";
import { initJourneyFlags, setGateReady, setTopbarState, showTopbarAlert, useTopbarState } from "@/lib/topbar-store";
import {
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  useNavigate,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Toaster } from "@/components/ui/sonner";

import appCss from "../styles.css?url";
import likedLogoFrAsset from "@/assets/image_soutien_v5.png.asset.json";
import likedLogoEnAsset from "@/assets/image_sustain_v5.png.asset.json";
import { ensureDemoDefault, toggleDemoMode, DEMO_BANNER_V2_KEY, isDemoActive, hasSeenDemoCascade, DEMO_LOADED_EVENT, DEMO_MODE_CHANGED_EVENT } from "@/lib/demo-mode";
import { PersistentChartHost } from "@/components/PersistentCharts";
import { PreferencesGear } from "@/components/PreferencesGear";
import { usePreferences, setPdfRedKeys, applyAnimationsClass } from "@/lib/preferences";
import { AppFooter } from "@/components/AppFooter";
import keyweightLogo from "@/assets/keyweight-logo.png.asset.json";
import animatedKeyweightLogo from "@/assets/logo-kw-animated.svg?raw";
import { FaqDialog } from "@/components/FaqDialog";
import { LegalDialog } from "@/data/legal";
import type { FaqPage } from "@/components/FaqContent";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { lockedResultsMessage } from "@/lib/required-keys";
import { weighingReadiness, weighingLockMessage } from "@/lib/weighing-readiness";
import { DRAFT_EDITED_EVENT } from "@/lib/zoom-edit";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    const err = error instanceof Error ? error : new Error(String(error));
    reportLovableError(err, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "KeyWeight" },
      { name: "description", content: "Outil technique de mesure du touchweight statique d’un piano." },
      { name: "author", content: "Touchweight piano" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@Lovable" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=JetBrains+Mono:ital,wght@0,400;0,500;0,600;1,400&family=Work+Sans:wght@400;500;600&display=swap",
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

const RGPD_CONSENT_KEY = "rgpd-cgu-consent";
const staticKeyweightLogo = animatedKeyweightLogo.replace(
  "</svg>",
  `<style>
    .kw-static .draw { animation: none !important; stroke-dashoffset: 0 !important; }
    .kw-static .reveal { animation: none !important; transform: translateY(0) !important; }
    .kw-static #poids { animation: none !important; opacity: 1 !important; transform: none !important; }
    .kw-static #wordmark { animation: none !important; opacity: 1 !important; }
  </style></svg>`,
);

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const rootNavigate = useNavigate();
  const topbar = useTopbarState();
  const prefs = usePreferences();
  const lang = useLang();
  useEffect(() => {
    const refresh = () => {
      if (pathname === "/saisie" || pathname === "/saisie-tablette") return;
      try {
        const rows: { wd: string; wa: string }[] = JSON.parse(window.localStorage.getItem("ptw_draft_rows") ?? "[]");
        const rapid = window.localStorage.getItem("ptw_rapid_mode") === "1";
        const verdict = weighingReadiness(Array.isArray(rows) ? rows : [], rapid);
        const ready = verdict.ready && (!isDemoActive() || hasSeenDemoCascade());
        setGateReady(ready);
        setTopbarState({ gateMessage: ready ? "" : weighingLockMessage(verdict.issue, rapid, lang === "en") });
      } catch { setGateReady(false); }
    };
    const demoOff = () => {
      if (pathname === "/saisie") window.dispatchEvent(new CustomEvent("piano-open-info"));
      else void rootNavigate({ to: "/saisie" });
    };
    refresh();
    window.addEventListener(DRAFT_EDITED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    window.addEventListener(DEMO_LOADED_EVENT, refresh);
    window.addEventListener("ptw-demo-off", demoOff);
    return () => {
      window.removeEventListener(DRAFT_EDITED_EVENT, refresh);
      window.removeEventListener("storage", refresh);
      window.removeEventListener(DEMO_LOADED_EVENT, refresh);
      window.removeEventListener("ptw-demo-off", demoOff);
    };
  }, [pathname, lang, rootNavigate]);
  const [consentOpen, setConsentOpen] = useState(false);
  /** Fenêtre juridique complète, ouvrable depuis le message de consentement. */
  const [legalOpen, setLegalOpen] = useState(false);
  const [faqOpen, setFaqOpen] = useState(false);
  /** Fenêtre interne de soutien collaboratif (bilingue). */
  const [supportOpen, setSupportOpen] = useState(false);
  /** Message flash au survol du bouton de soutien (3 s maximum). */
  const [supportHint, setSupportHint] = useState(false);
  const supportHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Apparition temporisée du bouton LIKED : 5 s invisible, puis fondu 2 s.
      Le cycle se réinitialise à chaque entrée sur Résultats/Comparer. */
  const [likedVisible, setLikedVisible] = useState(false);
  const likedFadeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const likedActivePages = pathname === "/resultats" || pathname === "/comparer";
  useEffect(() => {
    if (!likedActivePages) {
      if (likedFadeTimer.current) {
        clearTimeout(likedFadeTimer.current);
        likedFadeTimer.current = null;
      }
      setLikedVisible(false);
      return;
    }
    // Démarre invisible, puis fondu après 5 s.
    setLikedVisible(false);
    likedFadeTimer.current = setTimeout(() => setLikedVisible(true), 5000);
    return () => {
      if (likedFadeTimer.current) {
        clearTimeout(likedFadeTimer.current);
        likedFadeTimer.current = null;
      }
    };
  }, [likedActivePages]);
  /** Infobulle ancrée « Exporter l'historique » : masquée après 3 s ou à la sortie du survol. */
  const [historyHint, setHistoryHint] = useState(false);
  const historyHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showHistoryHint = () => {
    setHistoryHint(true);
    if (historyHintTimer.current) clearTimeout(historyHintTimer.current);
    historyHintTimer.current = setTimeout(() => setHistoryHint(false), 3000);
  };
  const hideHistoryHint = () => {
    if (historyHintTimer.current) clearTimeout(historyHintTimer.current);
    historyHintTimer.current = null;
    setHistoryHint(false);
  };
  /** Infobulle « Importer » : visible au survol, masquée après 3 secondes. */
  const [importHint, setImportHint] = useState(false);
  const importHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showImportHint = () => {
    setImportHint(true);
    if (importHintTimer.current) clearTimeout(importHintTimer.current);
    importHintTimer.current = setTimeout(() => setImportHint(false), 3000);
  };
  const hideImportHint = () => {
    if (importHintTimer.current) clearTimeout(importHintTimer.current);
    importHintTimer.current = null;
    setImportHint(false);
  };
  // La jauge verte est imbriquée sous le bouton « Exporter » (10 px, à droite) :
  // aucun calcul de position n'est nécessaire.
  const pendingActionRef = useRef<(() => void) | null>(null);
  const [demoVisible, setDemoVisible] = useState(false);
  const [demoTipOpen, setDemoTipOpen] = useState(false);
  const [resTipOpen, setResTipOpen] = useState(false);
  /** Verrou à vie du bandeau mauve : true tant que l'état réel n'est pas lu
      (évite tout clignotement au rendu serveur). */
  const [bannerDismissed, setBannerDismissed] = useState(true);
  const bannerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    initLang();
    initJourneyFlags();
    ensureDemoDefault();
    let locked = false;
    try {
      locked = window.localStorage.getItem(DEMO_BANNER_V2_KEY) === "true";
    } catch {
      /* stockage indisponible */
    }
    setBannerDismissed(locked);
  }, []);

  useEffect(() => {
    const syncDemoButton = () => setDemoVisible(isDemoActive());
    window.addEventListener(DEMO_MODE_CHANGED_EVENT, syncDemoButton);
    window.addEventListener(DEMO_LOADED_EVENT, syncDemoButton);
    window.addEventListener("ptw-demo-off", syncDemoButton);
    syncDemoButton();
    return () => {
      window.removeEventListener(DEMO_MODE_CHANGED_EVENT, syncDemoButton);
      window.removeEventListener(DEMO_LOADED_EVENT, syncDemoButton);
      window.removeEventListener("ptw-demo-off", syncDemoButton);
    };
  }, []);

  const closeDemoBanner = useCallback(() => {
    try {
      window.localStorage.setItem(DEMO_BANNER_V2_KEY, "true");
    } catch {
      /* stockage indisponible */
    }
    setBannerDismissed(true);
  }, []);

  // Force brute : le bandeau s'affiche dès lors qu'il n'est pas verrouillé,
  // que le Mode Démo est OFF et que l'on se trouve sur la page Saisie.
  const shouldShowBanner =
    !bannerDismissed && !demoVisible && pathname === "/saisie" && !topbar.weighingMode;

  // Fermeture définitive : croix du bandeau, survol du bouton MODE DÉMO,
  // clic extérieur (après 2 s d'affichage stable) ou passage du Mode Démo sur ON.
  useEffect(() => {
    if (!shouldShowBanner) return;
    const onDemoLoaded = () => {
      if (isDemoActive()) closeDemoBanner();
    };
    const armedAt = Date.now() + 2000;
    const handlePointerDown = (event: PointerEvent) => {
      if (Date.now() < armedAt || !event.isTrusted) return;
      const target = event.target as Node | null;
      if (bannerRef.current && target && bannerRef.current.contains(target)) return;
      closeDemoBanner();
    };
    window.addEventListener(DEMO_LOADED_EVENT, onDemoLoaded);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener(DEMO_LOADED_EVENT, onDemoLoaded);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [shouldShowBanner, closeDemoBanner]);

  const isComparer = pathname === "/comparer";
  /** Accueil épuré : seuls le logo, la FAQ et EN | FR restent visibles. */
  const isHome = pathname === "/";
  const [demoConfirmOpen, setDemoConfirmOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const logoRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (isHome) {
      try { window.sessionStorage.removeItem("ptw_session_resumed"); } catch { /* unavailable */ }
    }
    const header = headerRef.current;
    const logo = logoRef.current;
    if (!header || !logo) return;
    const align = () => {
      const logoBox = logo.querySelector("svg")?.getBoundingClientRect() ?? logo.getBoundingClientRect();
      header.style.setProperty("--home-logo-clearance", `${Math.ceil(logoBox.right + 30 - header.getBoundingClientRect().left)}px`);
      const page = header.querySelector<HTMLElement>('.header-pages a[href="/saisie"]');
      if (page) header.style.setProperty("--page-button-width", `${page.getBoundingClientRect().width}px`);
      const tools = header.querySelector<HTMLElement>(".header-tools");
      if (tools) header.style.setProperty("--home-title-right", `${Math.ceil(header.getBoundingClientRect().right - tools.getBoundingClientRect().left + 16)}px`);
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(header);
    void document.fonts.ready.then(align);
    return () => observer.disconnect();
  }, [isHome, lang]);
  useEffect(() => {
    const preventSelection = (event: Event) => {
      if (!window.matchMedia("(pointer: coarse)").matches) return;
      const target = event.target;
      if (target instanceof Element && !target.closest('input, textarea, [contenteditable="true"]')) event.preventDefault();
    };
    document.addEventListener("contextmenu", preventSelection, true);
    document.addEventListener("selectstart", preventSelection, true);
    return () => { document.removeEventListener("contextmenu", preventSelection, true); document.removeEventListener("selectstart", preventSelection, true); };
  }, []);

  // Capture runs before keypad preventDefault; no state update or input delay.
  useEffect(() => {
    const timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
    const flash = (event: PointerEvent) => {
      if (event.pointerType === "mouse") return;
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>("button, nav a") : null;
      if (!target || target.matches(":disabled, [aria-disabled=true]")) return;
      const prior = timers.get(target);
      if (prior) clearTimeout(prior);
      target.classList.add("press-flash");
      timers.set(target, setTimeout(() => { target.classList.remove("press-flash"); timers.delete(target); }, 110));
    };
    document.addEventListener("pointerdown", flash, true);
    return () => { document.removeEventListener("pointerdown", flash, true); timers.forEach((timer, target) => { clearTimeout(timer); target.classList.remove("press-flash"); }); };
  }, []);

  /** Affiche le consentement RGPD/CGU au premier clic Sauver/Importer de la
      session, puis exécute l'action différée après acceptation. */
  const requireConsent = (action: () => void) => {
    try {
      if (window.sessionStorage.getItem(RGPD_CONSENT_KEY) === "1") {
        action();
        return;
      }
    } catch { /* stockage indisponible */ }
    pendingActionRef.current = action;
    setConsentOpen(true);
  };
  const acceptConsent = () => {
    try {
      window.sessionStorage.setItem(RGPD_CONSENT_KEY, "1");
    } catch { /* stockage indisponible */ }
    setConsentOpen(false);
    const pending = pendingActionRef.current;
    pendingActionRef.current = null;
    pending?.();
  };
  /** Annulation du consentement RGPD : ferme la fenêtre sans exécuter
      l'action différée (croix X ou clic sur le fond). */
  const cancelConsent = () => {
    setConsentOpen(false);
    pendingActionRef.current = null;
  };

  const linkClass = "whitespace-nowrap rounded-md px-2 py-1.5 text-sm font-semibold !text-black transition-colors hover:bg-background xl:px-3 xl:text-base";
  const activeLinkClass = "whitespace-nowrap rounded-md bg-background px-2 py-1.5 text-sm font-semibold !text-black shadow-sm xl:px-3 xl:text-base";
  const lockedLinkClass = "whitespace-nowrap cursor-default rounded-md px-2 py-1.5 text-sm font-semibold !text-gray-300 xl:px-3 xl:text-base";

  // Le bouton « Fichiers » reste actif hors Comparer dès qu'une saisie
  // exploitable existe (retour depuis Comparer inclus).
  const filesEnabled = isComparer || topbar.measuresReady || topbar.gateReady;
  const isResultats = pathname === "/resultats";
  const isSaisie = pathname === "/saisie";
  // Sur Pesée, le menu reste ouvrable (Importer / formulaire vierge) même sans pesée.
  const menuEnabled = true;
  const [pdfDialogOpen, setPdfDialogOpen] = useState(false);
  // Menu Fichiers : ouverture au toucher (tablettes sans survol), survol conservé sur ordinateur.
  const [filesOpen, setFilesOpen] = useState(false);
  const filesMenuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!filesOpen) return;
    const onDown = (e: PointerEvent) => {
      if (filesMenuRef.current && !filesMenuRef.current.contains(e.target as Node)) setFilesOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [filesOpen]);
  const animationsOn = usePreferences().animations;
  useEffect(() => { applyAnimationsClass(); }, [animationsOn]);
  const [pdfWide, setPdfWide] = useState(false);

  const dispatchAction = (type: string, detail?: unknown) => {
    window.dispatchEvent(new CustomEvent(type, { bubbles: true, detail }));
  };

  // File d'attente Cloud hors ligne : rejouée au démarrage et au retour du réseau.
  useEffect(() => installCloudSyncListener(), []);
  useEffect(() => { setCloudSyncLanguage(lang === "en"); }, [lang]);

  /** Export PDF : le message Cloud n'apparaît que si le profil distant n'est pas à jour. */
  const exportPdf = (detail?: unknown) => {
    const run = () => {
      dispatchAction("piano-export-pdf", detail);
      void syncAfterLocalAction();
    };
    if (isCloudUpToDate()) run();
    else requireConsent(run);
  };

  return (
    <QueryClientProvider client={queryClient}>
      {/* Filigrane : logo officiel KeyWeight en fond, sur toutes les pages. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 bg-center bg-no-repeat"
        style={{
          backgroundImage: `url(${keyweightLogo.url})`,
          backgroundSize: "min(70vw, 70vh) auto",
          opacity: 0.07,
        }}
      />
      <nav ref={headerRef} className="relative !sticky !top-0 !z-[100] !bg-white !shadow-md border-b border-border">
        {isHome && (
          <h1 className="home-tool-title pointer-events-none absolute z-[5] w-max bg-card text-left text-[0.8rem] sm:text-lg font-normal leading-tight !text-[#7149ab]">
            {lang === "en" ? "Piano touch measurement and diagnosis." : "Mesure et diagnostic du toucher de piano."}
          </h1>
        )}
        <div className="mx-auto w-full max-w-7xl py-2 px-4 sm:px-6">
          <div className="flex min-h-[32px] flex-nowrap items-center gap-1 xl:gap-2">
            {/* Logo officiel KeyWeight : calé à gauche, retour à l'accueil. */}
            <div ref={logoRef} className="relative z-10 flex h-[32px] w-[68px] shrink-0 flex-col items-center justify-start overflow-visible">
              <Link
                to="/"
                aria-label={lang === "en" ? "Home" : "Accueil"}
                className="absolute left-0 top-0 block"
                onClick={() => {
                  try {
                    window.sessionStorage.setItem("ptw_weighing_mode", "0");
                  } catch {
                    /* stockage indisponible */
                  }
                }}
              >
                <span
                  key={isHome ? "kw-anim" : "kw-static"}
                  role="img"
                  aria-label="KeyWeight"
                  className={`${isHome ? "" : "kw-static "}block h-[63px] w-auto [&>svg]:block [&>svg]:h-[63px] [&>svg]:w-auto`}
                  dangerouslySetInnerHTML={{
                    __html: isHome ? animatedKeyweightLogo : staticKeyweightLogo,
                  }}
                />
              </Link>
            </div>
            {!isHome && (
            <div className="header-pages flex flex-nowrap items-center gap-2 rounded-lg bg-muted p-1">
              {topbar.cloudSaving ? (
                <span className="group/save relative inline-block">
                  <span aria-disabled="true" className={lockedLinkClass}>
                    {lang === "en" ? "Weighing" : "Pesée"}
                  </span>
                  <span className="pointer-events-none absolute left-0 top-full z-[99999] mt-2 hidden w-72 whitespace-normal break-words rounded border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-black shadow-md group-hover/save:block">
                    {lang === "en"
                      ? "Securing and saving the profile… Please wait."
                      : "Sécurisation et enregistrement du profil… Veuillez patienter."}
                  </span>
                </span>
              ) : (
                <Link to="/saisie" className={linkClass} activeProps={{ className: activeLinkClass }}>
                  {lang === "en" ? "Weighing" : "Pesée"}
                </Link>
              )}
              {topbar.gateReady ? (
                <Link to="/resultats" className={linkClass} activeProps={{ className: activeLinkClass }}>
                  {lang === "en" ? "Dashboard" : "Bilan"}
                </Link>
              ) : (
                <span className="relative inline-block">
                  <button
                    type="button"
                    aria-disabled="true"
                    onClick={(e) => { e.preventDefault(); setResTipOpen((v) => !v); }}
                    onBlur={() => setResTipOpen(false)}
                    className={lockedLinkClass}
                  >
                    {lang === "en" ? "Dashboard" : "Bilan"}
                  </button>
                  {resTipOpen && (
                    <span className="pointer-events-none absolute left-0 top-full z-[99999] mt-2 block w-72 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-950 shadow-lg">
                      {topbar.gateMessage || lockedResultsMessage(lang === "en")}
                    </span>
                  )}
                </span>
              )}
              <span className="relative inline-flex">                {/* Zone cliquable calée sur la pastille visible. */}
                {topbar.resultsVisited ? (
                  <Link
                    to="/comparer"
                    className={linkClass}
                    activeProps={{ className: activeLinkClass }}
                  >
                    {lang === "en" ? "Workbench" : "Atelier"}
                  </Link>
                ) : (
                  <span
                    className={lockedLinkClass}
                    aria-disabled="true"
                    onClick={() => showTopbarAlert("compare", lang === "en"
                      ? "Visit the Dashboard page first to unlock the Workbench page."
                      : "Consultez d'abord la page Bilan pour débloquer l'Atelier.")}
                  >
                    {lang === "en" ? "Workbench" : "Atelier"}
                  </span>
                )}



                {topbar.alert?.anchor === "compare" && (
                  <div
                    className="absolute left-0 top-full !z-[99999] mt-2 w-72 !rounded-md !border !border-gray-300 !bg-white px-3 py-2 text-sm font-medium !text-gray-950 !text-opacity-100 !shadow-lg"
                    style={{ position: "absolute", zIndex: 99999, backgroundColor: "#ffffff" }}
                  >
                    {topbar.alert.message}
                  </div>
                )}
              </span>
            </div>
            )}

            {!isHome && <div className="mx-1 xl:mx-6 h-6 shrink-0 w-[2px] bg-gray-400" aria-hidden="true" />}

            {/* Conteneur parent 100 % CSS : le survol du groupe ouvre/ferme le menu.
                Aucun état JS, aucun timer, aucun gestionnaire onMouseEnter/onMouseLeave. */}
            {!isHome && (
            <div ref={filesMenuRef} className="group relative flex shrink-0 items-center">
              <button
                type="button"
                aria-expanded={filesOpen}
                onClick={(e) => { e.preventDefault(); setFilesOpen((o) => !o); }}
                className={`inline-flex h-8 items-center gap-1 rounded-md border border-gray-300 bg-white px-2 py-0 text-sm font-semibold transition-colors xl:px-3 xl:text-base ${
                  menuEnabled ? "!text-black hover:bg-gray-50" : "!text-gray-400 cursor-default"
                }`}
              >
                <span className="pointer-events-none">{lang === "en" ? "Files" : "Fichiers"}</span>
                <ChevronDown className="pointer-events-none ml-1 h-4 w-4" />
              </button>

              {(topbar.alert?.anchor === "export" || topbar.alert?.anchor === "import") && (
                <div
                  className="absolute left-0 top-full !z-[99999] mt-2 w-80 !rounded-md !border !border-gray-300 !bg-white px-3 py-2 text-sm font-medium !text-gray-950 !text-opacity-100 !shadow-lg"
                  style={{ position: "absolute", zIndex: 99999, backgroundColor: "#ffffff" }}
                >
                  {topbar.alert.message}
                </div>
              )}
              {topbar.isExporting && (
                <div className="absolute inset-x-0 top-full !z-[99999] mt-[10px] h-[3px] w-full overflow-hidden rounded-full bg-gray-200">
                  <div
                    className="h-full rounded-full transition-[width] duration-200 ease-linear"
                    style={{
                      width: `${Math.round(Math.max(0.04, topbar.exportProgress) * 100)}%`,
                      backgroundColor: "#16a34a",
                    }}
                  />
                </div>
              )}

              <div className={`absolute right-0 top-full -mt-[2px] z-[99999] w-max min-w-[300px] max-w-[calc(100vw-2rem)] [&>button]:whitespace-nowrap [&>div>button]:whitespace-nowrap rounded-md border border-gray-200 bg-white py-1 shadow-lg opacity-0 pointer-events-none transition-opacity duration-100 ${menuEnabled ? "group-hover:opacity-100 group-hover:pointer-events-auto" : ""} ${filesOpen ? "!opacity-100 !pointer-events-auto" : ""}`} onClick={() => setFilesOpen(false)}>
                {/* 1. Enregistrer : fichier local souverain .kw, sur les 3 pages. */}
                <button
                  type="button"
                  className="block w-full px-3 py-1 text-left text-sm text-gray-900 hover:bg-gray-100 disabled:cursor-default disabled:text-gray-300"
                  onClick={() => {
                    // Pesée gère ses points d'historique ; ailleurs, enregistrement direct du brouillon (clic natif conservé).
                    if (isSaisie) {
                      dispatchAction("piano-save-kw");
                      void syncAfterLocalAction();
                    } else {
                      void saveDraftToKw().then((ok) => { if (ok) void syncAfterLocalAction(); });
                    }
                  }}
                >
                  <span className="pointer-events-none">{lang === "en" ? "Save piano (.kw)" : "Enregistrer piano (.kw)"}</span>
                </button>

                {/* 2. Export PDF selon la page. */}
                {isComparer ? (
                  <button
                    type="button"
                    className="block w-full px-3 py-1 text-left text-sm text-gray-900 hover:bg-gray-100"
                    onClick={() => setPdfDialogOpen(true)}
                  >
                    <span className="pointer-events-none">{lang === "en" ? "Export analysis (PDF)" : "Exporter l'analyse (PDF)"}</span>
                  </button>
                ) : isResultats ? (
                  <button
                    type="button"
                    disabled={!filesEnabled}
                    className="block w-full px-3 py-1 text-left text-sm text-gray-900 hover:bg-gray-100 disabled:cursor-default disabled:text-gray-300"
                    onClick={() => exportPdf()}
                  >
                    <span className="pointer-events-none">{lang === "en" ? "Export dashboard (PDF)" : "Exporter le bilan (PDF)"}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="block w-full px-3 py-1 text-left text-sm text-gray-900 hover:bg-gray-100"
                    onClick={() => {
                      // Formulaire vierge fourni ultérieurement : public/formulaire-vierge.pdf (silencieux tant qu'absent).
                      void fetch("/formulaire-vierge.pdf", { method: "HEAD" }).then((r) => {
                        if (r.ok && (r.headers.get("content-type") ?? "").includes("pdf")) window.open("/formulaire-vierge.pdf", "_blank");
                      });
                    }}
                  >
                    <span className="pointer-events-none">{lang === "en" ? "Export a blank weighing form (pdf)" : "Exporter un formulaire de pesée vierge (pdf)"}</span>
                  </button>
                )}

                {/* Carnet d'historique du piano (A4 portrait, document autonome). */}
                <div className="relative">
                <button
                  type="button"
                  className="block w-full px-3 py-1 text-left text-sm text-gray-900 hover:bg-gray-100"
                  onMouseEnter={() => {
                    void import("@/lib/kw-file").then(({ readSessionKwDocument }) => {
                      if (!readSessionKwDocument()) setHistoryHint(true);
                    });
                  }}
                  onMouseLeave={hideHistoryHint}
                  onClick={() => {
                    void (async () => {
                      const { readSessionKwDocument, readDraftProfile } = await import("@/lib/kw-file");
                      const doc = readSessionKwDocument();
                      if (!doc) { showHistoryHint(); return; }
                      if (isSaisie) { dispatchAction("piano-export-history-pdf"); return; }
                      const { generateHistoryPdf } = await import("@/lib/pdf-history");
                      generateHistoryPdf(doc, readDraftProfile().info, lang === "en");
                    })();
                  }}
                >
                  <span className="pointer-events-none">{lang === "en" ? "Export instrument history (pdf)" : "Exporter l'historique instrument (pdf)"}</span>
                </button>
                {historyHint && (
                  <span role="tooltip" className="pointer-events-none absolute right-full top-1/2 mr-2 -translate-y-1/2 whitespace-nowrap rounded border border-gray-300 bg-white px-2.5 py-2 text-xs font-semibold text-black shadow-lg">
                    {lang === "en" ? "Save the piano (.kw) first." : "Enregistrez d'abord le piano (.kw)."}
                  </span>
                )}
                </div>

                {/* 3. Importer : pesée bureau et tablette, même commande native. */}
                {(isSaisie || pathname === "/saisie-tablette") && (
                  <div className="relative">
                  <button
                    type="button"
                    className="block w-full border-t border-gray-500 px-3 py-1 text-left text-sm text-gray-900 hover:bg-gray-100"
                    onMouseEnter={() => {
                      void import("@/lib/kw-file").then(({ readDraftProfile }) => {
                        const { info, rows } = readDraftProfile();
                        const has = rows.some((r) => r.wd || r.wa) || Boolean(info["marque"] || info["modele"]);
                        setImportHint(has);
                      });
                    }}
                    onMouseLeave={() => setImportHint(false)}
                    onClick={() => { setImportHint(false); dispatchAction("piano-import-csv"); }}
                  >
                    <span className="pointer-events-none">{lang === "en" ? "Import piano (.kw)" : "Importer piano (.kw)"}</span>
                  </button>
                  {importHint && (
                    <span role="tooltip" className="pointer-events-none absolute right-full top-1/2 mr-2 -translate-y-1/2 whitespace-nowrap rounded border border-gray-300 bg-white px-2.5 py-2 text-xs font-semibold text-black shadow-lg">
                      {lang === "en" ? "Overwrites current data" : "Écrase les données en cours"}
                    </span>
                  )}
                  </div>
                )}
              </div>
            </div>
            )}

            <Dialog open={pdfDialogOpen} onOpenChange={setPdfDialogOpen}>
              <DialogContent className="max-w-md">
                <DialogHeader>
                  <DialogTitle>{lang === "en" ? "Export analysis (PDF)" : "Exporter l'analyse (PDF)"}</DialogTitle>
                  <DialogDescription>
                    {topbar.comparisonActive
                      ? lang === "en" ? "Workshop report + Comparative analysis" : "Rapport d'atelier + Analyse comparative"
                      : lang === "en" ? "Workshop report" : "Rapport d'atelier"}
                  </DialogDescription>
                </DialogHeader>
                <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                  <input type="checkbox" checked={prefs.pdfRedKeys} onChange={(e) => setPdfRedKeys(e.target.checked)} />
                  <span>{lang === "en" ? `Out-of-tolerance keys in red (± ${prefs.corridorG} g)` : `Touches hors tolérance en rouge (± ${prefs.corridorG} g)`}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                  <input type="checkbox" checked={pdfWide} onChange={(e) => setPdfWide(e.target.checked)} />
                  <span>{lang === "en" ? "Wide format (1 curve per page)" : "Format grand angle (1 courbe par page)"}</span>
                </label>
                <div className="mt-2 flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setPdfDialogOpen(false)}>{lang === "en" ? "Cancel" : "Annuler"}</Button>
                  <Button onClick={() => { setPdfDialogOpen(false); exportPdf({ wide: pdfWide }); }}>
                    {lang === "en" ? "Export PDF" : "Exporter le PDF"}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>

              <div className="header-tools ml-auto flex shrink-0 items-center">
                {/* Bouton de soutien à droite du sélecteur EN / FR,
                    taille 2× (~50 px) et descendu de 10 px. */}
                <div className="flex items-center">
                   <button
                     type="button"
                     onClick={() => setFaqOpen(true)}
                     className="mr-2 shrink-0 rounded-md border border-gray-400 bg-white px-2 py-0.5 text-[1rem] font-bold !text-gray-900 transition-colors hover:bg-gray-100"
                   >
                     FAQ
                   </button>
                   <div className="flex shrink-0 items-center gap-0 text-[1.14rem] font-semibold">
                     <Button
                       variant="ghost"
                       size="sm"
                       onClick={() => setLang("en")}
                       className={`px-1 text-[1.14rem] ${lang === "en" ? "!text-gray-900 underline" : "!text-gray-400"}`}
                     >
                       EN
                     </Button>
                     <span className="!text-gray-300">|</span>
                     <Button
                       type="button"
                       variant="ghost"
                       size="sm"
                       onClick={() => setLang("fr")}
                       className={`px-1 text-[1.14rem] ${lang === "fr" ? "!text-gray-900 underline" : "!text-gray-400"}`}
                     >
                       FR
                     </Button>
                     <span className="ml-3"><PreferencesGear onDemoToggled={() => { try { window.sessionStorage.setItem("ptw_weighing_mode", "0"); } catch { /* stockage indisponible */ } window.dispatchEvent(new CustomEvent("piano-open-info")); if (pathname !== "/saisie") void rootNavigate({ to: "/saisie" }); }} /></span>
                   </div>
                   {(pathname === "/resultats" || pathname === "/comparer") && (
                    <div
                       className="relative order-first mr-4 transition-opacity duration-[2000ms] ease-in-out"
                       style={{ opacity: likedVisible ? 1 : 0, pointerEvents: likedVisible ? "auto" : "none" }}
                     onMouseEnter={() => {
                       if (supportHintTimer.current) clearTimeout(supportHintTimer.current);
                       setSupportHint(true);
                       supportHintTimer.current = setTimeout(() => setSupportHint(false), 3000);
                     }}
                     onMouseLeave={() => {
                       if (supportHintTimer.current) clearTimeout(supportHintTimer.current);
                       setSupportHint(false);
                     }}
                   >
                          {/* Hauteur historique conservée ; largeur dictée par les proportions natives du logo. */}
                          <Button
                           type="button"
                            variant="ghost"
                            size="sm"
                           onClick={() => setSupportOpen(true)}
                           aria-label={lang === "en" ? "Support the KeyWeight project" : "Soutenir le projet KeyWeight"}
                            style={{ height: "40px" }}
                             className="relative z-10 flex w-auto shrink-0 items-center justify-center overflow-visible rounded-none p-0 transition-transform hover:scale-105 hover:bg-transparent"
                         >
                            <img
                               src={lang === "en" ? likedLogoEnAsset.url : likedLogoFrAsset.url}
                             alt={lang === "en" ? "Support the KeyWeight project" : "Soutenir le projet KeyWeight"}
                               style={{
                                 height: "40px",
                                 width: "auto",
                                 maxWidth: "none",
                               }}
                              className="block object-contain liked-breathing"
                           />
                       </Button>

                     {supportHint && (
                       <div className="pointer-events-none absolute left-1/2 top-full z-[9999] mt-[6px] -translate-x-1/2 whitespace-nowrap rounded-md border border-gray-300 bg-white px-2 py-1 text-xs font-medium !text-gray-900 shadow-md">
                         {lang === "en" ? "Support the KeyWeight project" : "Soutenir le projet KeyWeight"}
                       </div>
                     )}
                   </div>
                   )}
                </div>
              </div>



            </div>
          </div>
        </nav>

      {/* Bouton « Mode démo » : interrupteur bistable permanent, présent sur
          toutes les pages (hors accueil). Mauve pâle = ON, gris clair = OFF. */}
      {!isHome && (
        <div className="relative !z-[60] mx-auto h-5 w-full max-w-7xl overflow-visible px-4 xl:px-[100px] pt-3">
          <div className="relative !z-[60] flex items-center justify-end gap-2">
            {/* Infobulle au survol du libellé : gris graphite, sans flèche ni croix. */}
            <div className="relative">
              {demoVisible && (
              <button
                type="button"
                onMouseEnter={() => {
                  if (shouldShowBanner) closeDemoBanner();
                  setDemoTipOpen(true);
                }}
                onMouseLeave={() => setDemoTipOpen(false)}
                onClick={() => {
                  setDemoTipOpen(false);
                  setDemoConfirmOpen(true);
                }}
                aria-pressed={demoVisible}
                className={
                  demoVisible
                    ? "demo-border-pulse whitespace-nowrap rounded-md border-2 border-[#c4b5fd] bg-[#ede9fe] px-4 py-2 text-xs font-bold uppercase tracking-wide !text-[#4c1d95] transition-colors hover:bg-[#ddd6fe]"
                    : "whitespace-nowrap rounded-md border-2 border-gray-300 bg-gray-100 px-4 py-2 text-xs font-bold uppercase tracking-wide !text-black transition-colors hover:bg-gray-200"
                }
              >
                {lang === "en" ? "Demo mode" : "Mode démo"}
              </button>
              )}
              {demoTipOpen && (
                <div
                  role="tooltip"
                  className="absolute right-0 top-[calc(100%+8px)] z-50 w-[340px] rounded-md border border-gray-300 bg-white px-3 py-2 text-left text-[13.5px] font-medium leading-snug !text-gray-900 shadow-xl"
                >
                  {demoVisible
                    ? lang === "en"
                      ? isHome ? "⚠️ Disabling Demo Mode will erase all current data" : "⚠️ Disabling Demo Mode will erase all current data and return to the Piano Info page"
                      : isHome ? "⚠️ Désactiver le Mode Démo va effacer toutes les données actuelles" : "⚠️ Désactiver le Mode Démo va effacer toutes les données actuelles et revenir page Info piano"
                    : lang === "en"
                      ? "Demo Mode pre-fills the app with a data set that lets you test the different modules. The CLOUD database used is also fictitious."
                      : "Mode Démo pré-remplit l'application avec un jeu de données permettant de tester les différents modules. La base de données CLOUD utilisée est également fictive."}
                </div>
              )}
            </div>
            {/* Bandeau mauve d'invitation — juste en-dessous du bouton MODE DÉMO,
                aligné à droite, largeur = 2× la largeur du bouton. */}
            {shouldShowBanner && (
              <div
                ref={bannerRef}
                data-demo-banner
                className="absolute right-0 top-full z-[70] mt-2 flex w-[320px] flex-col rounded-lg border border-purple-200 bg-purple-50 p-3 text-sm text-purple-900 shadow-md"
              >
                <div className="flex items-start gap-2">
                  <p className="flex-1 font-medium leading-snug">
                    {lang === "en"
                      ? "💡 No piano on hand? Activate Demo Mode in 1 click to test the app with a mock profile."
                      : "💡 Pas encore de piano sous la main ? Activez le Mode Démo en 1 clic pour tester l'application avec un profil fictif."}
                  </p>
                  <button
                    type="button"
                    aria-label={lang === "en" ? "Close" : "Fermer"}
                    onClick={(e) => {
                      e.stopPropagation();
                      closeDemoBanner();
                    }}
                    className="shrink-0 rounded px-1.5 text-sm leading-none text-purple-900 hover:bg-purple-100"
                  >
                    ×
                  </button>
                </div>
                <div className="mt-2 border-t border-purple-200 pt-2">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-purple-900">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-purple-700"
                      onChange={(e) => {
                        if (e.target.checked) closeDemoBanner();
                      }}
                    />
                    {lang === "en" ? "Don't show again" : "Ne plus afficher"}
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <FaqDialog
        open={faqOpen}
        onClose={() => setFaqOpen(false)}
        page={
          (pathname === "/saisie"
            ? "saisie"
            : pathname === "/resultats"
              ? "resultats"
              : pathname === "/comparer"
                ? "comparer"
                : "home") as FaqPage
        }
        en={lang === "en"}
      />

      {consentOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[99999] flex items-center justify-center p-4"
            style={{ background: "rgba(0,0,0,0.15)" }}
            onClick={cancelConsent}
          >
            <div
              className="relative w-full max-w-lg rounded-lg border border-black bg-white p-6 text-center shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                aria-label={lang === "en" ? "Close" : "Fermer"}
                onClick={cancelConsent}
                className="absolute right-2 top-2 rounded px-1.5 text-lg leading-none !text-gray-500 transition-colors hover:bg-gray-100 hover:!text-gray-900"
              >
                ×
              </button>
              <p className="text-base font-medium leading-relaxed !text-gray-900">
                {lang === "en"
                  ? "Your piano profile will complete the KeyWeight CLOUD database. Thank you for your collaboration!"
                  : "Votre profil de piano va compléter la base de données CLOUD KeyWeight. Merci de votre collaboration !"}
              </p>
              <div className="mt-5 flex justify-center">
                <button
                  type="button"
                  onClick={acceptConsent}
                  className="rounded-md border-2 border-black bg-white px-6 py-2 text-sm font-bold !text-black transition-colors hover:bg-gray-100"
                >
                  {lang === "en" ? "OK" : "D'accord"}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setLegalOpen(true)}
                className="mt-3 text-[11px] !text-gray-500 underline transition-colors hover:!text-gray-800"
              >
                {lang === "en"
                  ? "(View Legal Notice & GDPR)"
                  : "(Consulter les Mentions Légales & RGPD)"}
              </button>
            </div>
          </div>,
          document.body,
        )}

      <LegalDialog open={legalOpen} onClose={() => setLegalOpen(false)} en={lang === "en"} zIndex={100001} />



      <Dialog open={supportOpen} onOpenChange={setSupportOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {lang === "en"
                ? "Support the KeyWeight collaborative project"
                : "Soutenir le projet collaboratif KeyWeight"}
            </DialogTitle>
            <DialogDescription className="text-left text-sm leading-relaxed !text-gray-800">
              <span className="block">
                KeyWeight est un outil indépendant partagé, créé par un passionné de pianos. Si cette
                application collaborative vous a été utile, soutenez son développement et sa
                maintenance !
              </span>
              <span className="mt-2 block italic">
                KeyWeight is an independent shared tool, built by a piano enthusiast. If this
                collaborative application has been useful to you, support its development and
                maintenance!
              </span>
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
            {[
              { label: lang === "en" ? "Support: 10 €" : "Soutenir : 10 €", href: "https://buy.stripe.com/4gMaEP2RB9xMg6NdJHfEk04" },
              { label: lang === "en" ? "Support: 20 €" : "Soutenir : 20 €", href: "https://buy.stripe.com/28EeV5ak325k7Ah5dbfEk03" },
              { label: lang === "en" ? "Custom amount" : "Montant libre", href: "https://buy.stripe.com/cNi7sDbo78tIg6N7ljfEk01" },
            ].map(({ label, href }) => (
              <a
                key={label}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium !text-gray-900 transition-colors hover:bg-gray-50"
              >
                {label}
              </a>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={demoConfirmOpen} onOpenChange={setDemoConfirmOpen}>
        <DialogContent overlayClassName="z-[1001]" className="z-[1001] max-w-sm">
          <DialogHeader><DialogTitle>{lang === "en" ? "Demo mode" : "Mode Démo"}</DialogTitle><DialogDescription>{lang === "en" ? "Disable demo mode and erase the sample data?" : "Désactiver le mode Démo et effacer les données fictives ?"}</DialogDescription></DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDemoConfirmOpen(false)}>{lang === "en" ? "Cancel" : "Annuler"}</Button>
            <Button className="demo-confirm" onClick={() => { setDemoConfirmOpen(false); if (isDemoActive()) toggleDemoMode(); if (pathname === "/saisie") window.dispatchEvent(new CustomEvent("piano-open-info")); }}>{lang === "en" ? "Confirm" : "Confirmer"}</Button>
          </div>
        </DialogContent>
      </Dialog>
      {/* Écran de garde smartphone (< 640 px) : CSS seul, aucune redirection. */}
      <style dangerouslySetInnerHTML={{ __html: ".screen-guard{display:none}@media screen and (max-width:639px){.screen-guard{display:flex!important}}@media screen and (pointer:coarse) and (max-height:500px){.screen-guard{display:flex!important}}" }} />
      <div className="fixed inset-0 z-[200000] flex-col items-center justify-center gap-4 bg-background p-8 text-center screen-guard">
        <span role="img" aria-label="KeyWeight" className="kw-static block h-[63px] w-auto [&>svg]:block [&>svg]:h-[63px] [&>svg]:w-auto" dangerouslySetInnerHTML={{ __html: staticKeyweightLogo }} />
        <h1 className="text-xl font-bold text-foreground">{lang === "en" ? "Screen size not supported" : "Résolution non prise en charge"}</h1>
        <p className="max-w-xs text-sm text-muted-foreground">{lang === "en" ? "KeyWeight requires a larger screen (tablet in landscape mode or computer)." : "KeyWeight nécessite un écran plus grand (tablette en mode paysage ou ordinateur)."}</p>
      </div>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <PersistentChartHost />

      {isHome && <AppFooter en={lang === "en"} />}

      <Toaster />

    </QueryClientProvider>
  );
}
