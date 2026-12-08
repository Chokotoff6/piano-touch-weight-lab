import { createContext, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

// One browser-session tree, not a cache of whole pages or PDF mirrors.
export const ChartVisibility = createContext(true);
export const ChartDashboard = createContext(false);
type Snapshot = { content: ReactNode; slot: HTMLDivElement | null; revision: number; dashboard: boolean };
let snapshot: Snapshot = { content: null, slot: null, revision: 0, dashboard: false };
const serverSnapshot = snapshot;
let weights = "";
let container: HTMLDivElement | null = null;
let parking: HTMLDivElement | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const publish = (next: Snapshot) => { snapshot = next; listeners.forEach((listener) => listener()); };

function place(slot: HTMLDivElement | null) {
  if (!container) return;
  const destination = slot ?? parking;
  if (!destination) return;
  if (!slot) {
    const width = container.getBoundingClientRect().width;
    if (width > 0) container.style.width = `${width}px`;
  } else container.style.width = "100%";
  destination.appendChild(container);
}

/** The route owns only this anchor; the root retains the actual React/SVG tree. */
export function PersistentChartSlot({ children, signature, dashboard }: { children: ReactNode; signature: string; dashboard: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slot = ref.current;
    return () => {
      if (snapshot.slot !== slot) return;
      place(null);
      publish({ ...snapshot, slot: null });
    };
  }, []);
  useLayoutEffect(() => {
    const slot = ref.current;
    if (!slot) return;
    const changed = weights !== signature;
    weights = signature;
    place(slot);
    publish({ content: children, slot, revision: snapshot.revision + (dashboard && changed ? 1 : 0), dashboard });
  }, [children, signature, dashboard]);
  return <div ref={ref} className="w-full" />;
}

export function PersistentChartHost() {
  const state = useSyncExternalStore(subscribe, () => snapshot, () => serverSnapshot);
  const parkRef = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const animatedRevision = useRef(0);
  useLayoutEffect(() => {
    parking = parkRef.current;
    container = document.createElement("div");
    container.className = "persistent-chart-tree";
    place(snapshot.slot);
    setTarget(container);
    return () => { container?.remove(); container = null; parking = null; weights = ""; snapshot = serverSnapshot; };
  }, []);
  useLayoutEffect(() => {
    place(state.slot);
    if (!target) return;
    if (!state.slot || state.revision === animatedRevision.current) {
      target.classList.remove("bilan-chart-fade");
      return;
    }
    let frame = 0;
    const start = () => {
      if (!target.querySelector(".recharts-line-curve")) return false;
      animatedRevision.current = state.revision;
      target.classList.remove("bilan-chart-fade");
      frame = requestAnimationFrame(() => target.classList.add("bilan-chart-fade"));
      return true;
    };
    if (start()) return () => cancelAnimationFrame(frame);
    const observer = new MutationObserver(() => { if (start()) observer.disconnect(); });
    observer.observe(target, { childList: true, subtree: true });
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [state.slot, state.revision, target]);
  return <>
    <div ref={parkRef} aria-hidden="true" className="persistent-chart-parking" />
    {target && createPortal(<ChartVisibility.Provider value={state.slot !== null}><ChartDashboard.Provider value={state.dashboard}>{state.content}</ChartDashboard.Provider></ChartVisibility.Provider>, target)}
  </>;
}