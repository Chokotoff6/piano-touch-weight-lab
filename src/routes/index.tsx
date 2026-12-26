import { createFileRoute, Link } from "@tanstack/react-router";
import { useLang } from "@/data/translations";
import { useEffect, useRef, useState } from "react";
import { ChevronsUp, ChevronsDown, ArrowRight } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { HelpGlyph } from "@/components/HelpGlyph";
import { AppFooter } from "@/components/AppFooter";
import logo from "@/assets/keyweight-home-animated.svg.asset.json";
import "@/components/home.css";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "KeyWeight — Outil de mesure et de diagnostic du toucher de piano" },
      {
        name: "description",
        content:
          "Pesée assistée, bilan mécanique, rapports et analyses comparatives du toucher de piano, sur tablette ou ordinateur.",
      },
      { property: "og:title", content: "KeyWeight — Mesure et diagnostic du toucher de piano" },
      {
        property: "og:description",
        content:
          "Objectivez le toucher de votre piano : poids de descente, remontée, friction et balance des 88 touches.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Accueil,
});


function HomeHelp({ label, lines, enabled = true }: { label: string; lines: string[]; enabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="home-info" tabIndex={enabled ? 0 : -1} aria-label={label} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}><HelpGlyph /></button>
      </PopoverTrigger>
      <PopoverContent className="chart-standard-help home-help" side="bottom" onOpenAutoFocus={(event) => event.preventDefault()}>
        <ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul>
      </PopoverContent>
    </Popover>
  );
}

// True only for the page load that delivered the document: the logo then started before React did.
let initialDocument = true;

function Accueil() {
  const en = useLang() === "en";
  const [expanded, setExpanded] = useState(false);
  const [logoReady, setLogoReady] = useState(false);
  const logoRef = useRef<HTMLImageElement>(null);
  const pageRef = useRef<HTMLElement>(null);
  const introductionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const wasInitialDocument = initialDocument;
    const timer = window.setTimeout(() => { initialDocument = false; }, 0);
    const img = logoRef.current;
    const page = pageRef.current;
    // A cached image may finish loading before React attaches onLoad.
    if (img?.complete && page) {
      // The logo's own clock started when the image loaded, so the cascade subtracts the time already played.
      const timing = [...performance.getEntriesByName(img.currentSrc), ...performance.getEntriesByType("navigation")]
        .find((entry): entry is PerformanceResourceTiming => entry instanceof PerformanceResourceTiming);
      const loadedAt = wasInitialDocument && timing ? timing.responseEnd : performance.now();
      page.style.setProperty("--home-logo-elapsed", `${Math.max(0, Math.round(performance.now() - loadedAt))}ms`);
      setLogoReady(true);
    }
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    const page = pageRef.current;
    const introduction = introductionRef.current;
    if (!page || !introduction) return;
    const copies = Array.from(page.querySelectorAll<HTMLElement>(".home-module-copy"));
    const stage = page.querySelector<HTMLElement>(".home-stage");
    const reveal = page.querySelector<HTMLElement>(".home-module-reveal");
    const legal = page.querySelector<HTMLElement>(".home-legal");
    const panel = page.querySelector<HTMLElement>(".home-modules");
    const actions = page.querySelector<HTMLElement>(".home-actions");
    const measure = () => {
      // Measure the high position independently of the animated positions, avoiding resize feedback.
      const unit = Math.min(1, window.innerHeight / 768);
      const heading = introduction.querySelector<HTMLHeadingElement>("h1");
      if (heading) {
        const preferredSize = Math.floor(46.2 * unit);
        page.style.setProperty("--home-title-size", `${preferredSize}px`);
        const fittedSize = Math.floor(preferredSize * Math.min(1, heading.clientWidth / Math.max(1, heading.scrollWidth)));
        page.style.setProperty("--home-title-size", `${Math.max(1, fittedSize)}px`);
      }
      page.style.setProperty("--home-heading-height", `${Math.round(60 * unit)}px`);
      const actionsGap = Math.round(46 * unit);
      page.style.setProperty("--home-actions-gap", `${actionsGap}px`);
      page.style.setProperty("--home-step-size", `${Math.round(22 * unit)}px`);
      const logoTop = Math.round(28 * unit);
      const logoBottom = logoTop + (logoRef.current?.offsetHeight ?? 0);
      const introductionTop = Math.round(logoBottom + 24 * unit);
      const introductionBottom = introductionTop + introduction.offsetHeight;
      page.style.setProperty("--home-copy-size", `${Math.round(15 * unit)}px`);
      page.style.setProperty("--home-logo-top", `${logoTop}px`);
      page.style.setProperty("--home-introduction-top", `${introductionTop}px`);
      page.style.setProperty("--home-introduction-bottom", `${introductionBottom}px`);
      if (stage && reveal && panel && actions) {
        // Built from fixed parts only, so the animated button gap never feeds back into the measure.
        const panelHeight = panel.offsetHeight - reveal.offsetHeight;
        const collapsedHeight = panelHeight + actionsGap + actions.offsetHeight;
        const legalTop = legal?.offsetTop ?? window.innerHeight - 42 * unit;
        // Preserve the previous resting anchor before raising the steps; the extra action gap stays below them.
        const restTop = Math.round((introductionBottom + legalTop - collapsedHeight + Math.round(23 * unit)) / 2);
        page.style.setProperty("--home-collapsed-height", `${collapsedHeight}px`);
        const headingOffset = Math.round(Math.max(0, restTop - introductionBottom) / 2);
        // The buttons keep their resting place; the steps are centred between the title and them.
        const actionsTop = restTop - Math.round(60 * unit) + panelHeight + actionsGap;
        const panelTop = Math.round((introductionBottom + headingOffset + actionsTop - panelHeight) / 2);
        page.style.setProperty("--home-rest-top", `${panelTop}px`);
        page.style.setProperty("--home-rest-gap", `${actionsTop - panelTop - panelHeight}px`);
        page.style.setProperty("--home-heading-offset", `${headingOffset}px`);
      }
      page.style.setProperty("--home-expanded-top", `${Math.round(logoBottom + 16 * unit)}px`);
      page.style.setProperty("--home-reveal-height", `${Math.max(0, ...copies.map(copy => copy.scrollHeight))}px`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(introduction);
    copies.forEach(copy => observer.observe(copy));
    window.addEventListener("resize", measure);
    measure();
    let disposed = false;
    void document.fonts.ready.then(() => { if (!disposed) measure(); });
    return () => {
      disposed = true;
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [en]);
  const modules = en ? [
    { title: "Weighing", items: [
      ["Assisted entry", "fast touch keypad, auto-advance, consistency checks."],
      ["Ergonomics", "Octave or 88-key keyboard view, weighing filters."],
      ["Rapid mode (15 keys)", "express weighing of C and C# keys."],
      ["Local-first", "works anywhere, even without a network."],
    ] },
    { title: "Dashboard", items: [
      ["Complete dashboard", "charts and DW - UW - F - BW averages"],
      ["Static Touch Index (ITS /100)", "overall keyboard assessment."],
      ["Assistance", "suggested regulation points to check."],
      ["PDF report", "ready to present to the pianist or attach to a quote."],
    ] },
    { title: "Workbench", items: [
      ["Metrological table", "overall averages, B / W balance, homogeneity index."],
      ["Charts", "overlay of the 4 DW, UW, F, BW curves, or separate curves."],
      ["Advanced comparisons", "factory target, Before regulation milestone or Cloud."],
      ["Zoom & Direct editing", "key-by-key inspection, integrated correction keypad."],
    ] },
  ] : [
    { title: "Pesée", items: [
      ["Saisie assistée", "pavé tactile rapide, avance automatique, contrôles de cohérence."],
      ["Ergonomie", "vue par Octave ou Clavier 88 touches, filtres de pesée."],
      ["Mode Rapide (15 touches)", "pesée express des Do & Do#."],
      ["Local-first", "opérationnel partout, même sans réseau."],
    ] },
    { title: "Bilan", items: [
      ["Tableau de bord complet", "courbes et moyennes PD - PR - F - PE"],
      ["Indice de Toucher statique (ITS /100)", "évaluation globale du clavier."],
      ["Assistance", "suggestion de points de régulation à vérifier."],
      ["Rapport PDF", "prêt à présenter au pianiste ou à joindre au devis."],
    ] },
    { title: "Atelier", items: [
      ["Tableau métrologique", "moyennes globales, équilibre Bl / N, indice d’homogénéité."],
      ["Graphiques", "superposition des 4 courbes PD, PR, F, PE, ou courbes séparées."],
      ["Comparaisons avancées", "Cible d’usine, jalon Avant régulation ou Cloud."],
      ["Zoom & Retouche directe", "inspection par touche, pavé de correction intégré."],
    ] },
  ];
  const weightLines = en
    ? ["DW : Down Weight.", "UW : Up Weight.", "F : Friction.", "BW : Balance Weight."]
    : ["PD : Poids descendant.", "PR : Poids remontant.", "F : Friction.", "PE : Poids d’équilibre."];

  return (
    <main ref={pageRef} className={`home-page${logoReady ? " is-arriving" : ""}${expanded ? " is-expanded" : ""}`}>
      <img ref={logoRef} className="home-logo" src={logo.url} alt="KeyWeight" width={3000} height={847} fetchPriority="high" onLoad={() => setLogoReady(true)} onError={() => setLogoReady(true)} />
      <section ref={introductionRef} className="home-introduction" aria-hidden={expanded}>
        <h1>{en ? "Piano touch measurement and diagnosis" : "Mesure et diagnostic du toucher de piano"}</h1>
        <p>{en ? "From assisted weighing to an expert report." : "De la pesée assistée au rapport d’expertise."} <HomeHelp enabled={!expanded} label={en ? "About the analysis" : "À propos de l’analyse"} lines={[en ? "KeyWeight measures the keyboard’s static weight, an objective basis for piano touch. Touch during playing also depends on the dynamic behaviour of the action." : "KeyWeight mesure le poids statique du clavier, base objective du toucher de piano. Le toucher en jeu dépend aussi du comportement dynamique de la mécanique."]} /></p>
      </section>
      <div className="home-stage">
      <section className={`home-modules${expanded ? " is-expanded" : ""}`} aria-label={en ? "Three modules" : "Trois modules"}>
        <button className="home-expand" type="button" aria-expanded={expanded} aria-controls="home-module-details" aria-label={expanded ? (en ? "Collapse explanations" : "Replier les explications") : (en ? "Expand explanations" : "Déployer les explications")} onClick={() => setExpanded(value => !value)}>
          {expanded ? <ChevronsDown size={24} /> : <ChevronsUp size={24} />}
        </button>
        <div id="home-module-details" className="home-module-grid">
          {modules.map((module, index) => (
            <article className="home-module" key={index}>
              <div className="home-module-reveal" aria-hidden={!expanded}>
                <div className="home-module-copy">
                  {module.items.map(([title, text], itemIndex) => (
                    <p key={title}><strong>{title} :</strong> {text}{index === 1 && itemIndex === 0 && <HomeHelp enabled={expanded} label={en ? "Four weight parameters" : "Les quatre grandeurs de poids"} lines={weightLines} />}</p>
                  ))}
                </div>
              </div>
              <h2><span>{index + 1}</span>{module.title}</h2>
              {index < 2 && <ArrowRight className="home-module-arrow" size={26} aria-hidden="true" />}
            </article>
          ))}
        </div>
      </section>
      <div className="home-actions">
        <Link to="/saisie" className="home-start">{en ? "Start your diagnosis" : "Commencer votre diagnostic"}</Link>
        <Link to="/saisie" search={{ demo: "true" }} className="home-demo">{en ? "Try with a fictional piano" : "Essayer avec un piano fictif"}</Link>
      </div>
      </div>
      <AppFooter en={en} compact />
    </main>
  );
}
