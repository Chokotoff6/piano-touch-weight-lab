<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep manufacturing-year regression checks outside the route directory and exercise the form validator with a controlled device clock, so test files never become application routes.

Les rendus Réel, Lissé (3 points) et Lissé+ (5 points) sont calculés localement dans `ComparisonChart`, partagé par Résultats et Comparer ; garder les données brutes intactes pour permettre le cycle et le mode rapide.
Le panneau de visibilité du zoom dépend explicitement des trois sources piano actuel, Cloud et Cible standard d'usine ; une comparaison CSV ne remplace pas Cloud dans cette règle.
Les étiquettes de fin des graphiques Recharts sont placées à partir des échelles réelles par d3-force, car Recharts 2 ne propose pas de moteur natif d'évitement des chevauchements.

- Convention Stanwood dans le code : wd = Poids descendant (lourd), wa = Poids remontant ; les colonnes base historiques wa_values/wd_values sont inversées et ne sont pontées qu'à la lecture/écriture (current-piano, demo-mode) — pour ne pas migrer la base.
- La cascade démo conserve les 88 pesées séparément du brouillon animé : le mode rapide efface ce brouillon et n'y réinjecte que les Do/Do#, il ne peut donc pas servir de source au retour en mode normal.
- Local .kw file is the source of truth for piano identity/history (src/lib/kw-file.ts); Cloud is an upload-only mirror — keeps the app usable offline.
- Cloud sync after .kw save / PDF export lives in src/lib/cloud-sync-queue.ts: local action first, silent push only for already-shared profiles (same day, <5 keys), offline payload queued in localStorage and replayed on the 'online' event — keeps the app usable offline.
- .kw files are written as version 2 with English canonical keys (brand, model, piano_type, year…), identity stored once at root and history_points holding only id/name/dates/rows; parseKwDocument converts v1 files and maps keys back to the UI form keys, so the rest of the app keeps using the existing form fields.
- Piano model catalog customizations (learned/added/removed models per brand and type) and the intervention-type list live in localStorage overlays (pianoModels.ts, interventions.ts) on top of factory lists — works offline and allows factory reset.

- Pure chart calculations (buildChartData, smoothing, factory ramp, chart types) live in src/lib/chart-data.ts, never exported from route files — keeps Vite Fast Refresh working.

- Tablet weighing layout lives in its own route (src/routes/saisie-tablette.tsx) sharing only the localStorage draft with /saisie; reuses keyboard CSS classes at native size scaled uniformly — keeps the desktop page untouched and the feature removable by deleting the file and its header link.
- Tablet physical and tactile entry use one local validation pipeline, with post-render focus requests and viewport-anchored feedback; desktop handlers remain untouched to avoid cross-page regressions.
- Tablet control dimensions use container-relative CSS with minimum touch sizes and horizontal toolbar overflow, so resizing changes actual controls without shrinking text below readable sizes.
- Tablet .kw import consumes the existing file-menu event and shared parser, retaining the parsed session document and updating the local draft without navigating, so partial measurements and instrument history remain intact.
- Keypad buttons retain the shared Button component with explicit full-row height utilities, so the default button height cannot constrain the tablet grid.
- Both weighing routes derive Dashboard access from the pure current-measurement validator in weighing-readiness; never use UI error caches or badge timers, so desktop, tablet and header stay consistent.
- Weighing feedback uses a browser-only lazy Web Audio context and session-scoped active-cell handoff, so offline audio and view changes require neither network calls nor screen detours.

- Automatic weighing views share the existing desktop session in place, with the desktop PDF engine off-screen and an explicit override reset only at the screen breakpoint — avoids navigation flashes and preserves offline history/export listeners.
- Weighing focus handoff stores an explicit null on deselection — prevents a cleared selection from being recreated on view changes.
- Analysis comparison buttons sit 5 px above Averages outside the layout flow, while Cloud filters retain their draggable non-modal FloatingPanel and the existing PDF settings mirror — preserves comparison access without moving the frame.
- Octave labels use intrinsic text width outside the scaled keyboard, and Do-number size is compensated for the keyboard scale — keeps real visible margins balanced and the two marker lines equally readable.
- Client JS/CSS compile to Safari 15 / es2020 via vite.config.ts, because the target iPad Air 2 runs iOS 15.8 and rejects newer syntax such as class static blocks.
- Animations preference toggles an html 'no-anim' class plus JS checks (demo typing/cascade, home logo) via getPreferences().animations; default OFF on coarse-pointer devices so old tablets stay responsive.
- Full-view weighing columns render through MemoCell with a data signature and handlers read the latest state via a live ref; a pure check moves focus inside the input event, the state commit runs after paint and the blur skips re-validating that cell — keeps 2-digit entry and auto-advance instant on iPad Air 2.
- Octave view scale is solved from the fixed row width including the keypad width, never from a sibling-dependent measurement — prevents resize feedback loops.
- Weight-entry rules and their user messages (2-digit cleaning, ranges, PD > PR, pedal band, entry verdict, range/pedal/mechanical/incomplete texts) live only in src/lib/weighing-engine.ts and are imported by both weighing views — one change applies to Full and Octave views alike.
- setTopbarState emits only when a value actually changes, Saisie subscribes to single values via useTopbarValue and calls setGateReady only when the gate flips, and resets the bar only on unmount — store emits force synchronous re-renders of the whole page on every weight commit.
- Full-view pair-exit guards read displayed weights, cancel pointerdown before native focus, and reject other focus synchronously without filter remapping; remember only accepted focus — prevents deferred commits and Safari timers from releasing an incoherent pair.
- Full-view tablet entry uses inputMode none plus the bottom CompactKeypad; both keypads compute values with keypadEntry/keypadErase from weighing-engine and the Full view writes the active cell directly (no synthetic input events), keypad shown only while a weight cell is selected — same engine as the Octave pad, Safari keeps focus moves.
- Weighing filters (Keys, DW/UW, Alerts) are shared between Full and Octave views through useSharedControl (src/lib/weighing-controls.ts, sessionStorage), re-read when the Octave view closes; rapid mode stays in localStorage — keeps both views' command buttons identical.
- Full-view tablet keypad commits row state inside startTransition after the pure check and focus move, like the input path — keeps the next cell responsive.
- FloatingPanel renders through a portal to document.body, and the Preferences dialog (and its sub-dialogs) sit at z-[1000]/z-[1001] — avoids being trapped under sticky chart toolbars.
- Weighing navigation (key visibility under Pesée/Touches filters, next key, next cell) lives only in weighing-engine (isWeighingKeyVisible/nextWeighingKey/nextWeighingCell) and both views call it — one navigation rule for Full and Octave.
- Full-view active cell is marked with a data-active attribute via markActiveWeightInput, never by :focus alone — iOS Safari drops the :focus style with inputMode none.
- SmartCombobox.open() never focuses the input and shows the full list until the user types — keeps the iOS keyboard from covering the list.
- On touch screens both weighing layouts (Octave and Full) render through TabletWeighingPage (layout prop) with one active-cell state, one typing/validation pipeline and a permanent one-line keypad in Full; the desktop full grid stays off-screen for PDF only — removes desktop mouse/focus handlers from touch entry.

- Averages use a sticky viewport-height pseudo-element scroll shield and source buttons outside the flow; scrolling is masked without changing the weighing-page baseline.
- Delta reference resolves in src/lib/delta-selection.ts before rendering; OFF stays OFF on source activation, an enabled delta uses the sole source directly, and multiple sources preserve a valid choice.
- Zoom editing shares OctaveKeypad with octave weighing and keypadEntry/keypadErase with both weighing views; its scaled panel is placed beside the selected dot using measured bounds — preserves one keypad and avoids covering the edited point.
- Chart end-label connectors render in a separate first SVG layer, while names render after curves — prevents connector strokes from covering measurements.
- The Atelier Cloud source toggle opens its existing FloatingPanel when enabled and closes it when disabled; the separate gear toggles only the panel — keeps source visibility and filter access coherent.
- Atelier reads the current piano only from local storage, and Pesée/Bilan saves queue the Cloud payload via enqueuePendingCloudSync when offline (replayed on 'online', any day) — the network is never needed to weigh, analyse or save.
- Cloud saves write one piano_profiles history row only (no buffer row, no pianos_diagnostics journal, no online history lookup by serial) — the local .kw file holds history.
- Atelier zoom window width is a SubChart context value (zoomWindow, steps 22/44/66/88) with event handlers reading zoomWindowRef — keeps wheel/keyboard handlers in sync without re-binding.
- Tablet weight-field sizes and positions are overridden only under .tablet-keyboard in styles.css — desktop grid and PDF geometry stay unchanged.
- Demo preferences hand off Piano Info through the piano-open-info event before toggling the existing demo engine; touch activation shows its pressed state for 500 ms — preserves the mounted weighing session without URL detours.
- Bilan consent hides its existing overlay immediately and records the session consent; Cloud failures remain visible, successful sharing is silent — prevents a repeated consent prompt during the save.
- Tablet keys are individually memoized with stable live handlers; draft writes wait for a typing pause, with explicit exit/lifecycle flushes and per-cell undo snapshots — avoids storage and unrelated input reconciliation during auto-advance.
- Weighing neighbor-based alert scans are removed in both entry views; keep their alert-key sets empty until a replacement is explicitly authorized — avoids unrequested calculations without altering entry validation or chart alerts.
- Shared chart tooltips use Recharts reverseDirection for touch and the local handedness preference — keeps native curve tracking without another overlay engine.
- Tablet second-digit entry defers validation, auto-advance and sound to requestAnimationFrame + setTimeout(0) after the DOM value is set — Safari paints the digit before any focus move.
- Weighing sounds are synthesized bells (Web Audio inharmonic partials) in weighing-feedback.ts — offline, no audio files.
- Tablet undo/redo stacks store references to the immutable rows arrays (never clones) and the Ctrl+Z listener binds once via a live ref — keeps memory and listeners constant as the keyboard fills.
- Tablet keypad second digit writes only rowsRef and the native input (no setRows); a 120 ms timer then renders, validates and advances, and rowsRef syncs from state only when the rows state changes — the digit paints with zero React work regardless of how full the keyboard is.

- Live charts retain one root portal and memoized plot elements; route presentation uses context, cache keys contain measurements only, and PDF mirrors stay export-only — avoids navigation-triggered SVG work.

- Bilan visual layout and display metrics live in components/bilan; its opt-in chart context renders PD only with bands, leaving Atelier and PDF chart callers unchanged — isolates the redesign from existing workflows.
- Bilan uses the supplied diagnosticEngine for ITS and findings; presentation maps its final label to the five UI categories and withholds empty-subset verdicts — preserves authored calculations without inventing missing measurements.
