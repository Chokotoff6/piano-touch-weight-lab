import { useEffect, useRef, useState } from "react";
import { nextCurveSelection } from "./curve-switch-state";

export type CurveSwitchItem = { id: string; label: string; name: string };

/** Barre verticale des six boutons de courbes de l'Atelier.
 *  En mode TOUS, la poignée à picots déplace un bouton dans la pile (PointerEvents, compatible iPad). */
export function AtelierCurveSwitch({ items, active, order, en, onSelect, onMove, onReset }: {
  items: CurveSwitchItem[]; active: string | undefined; order: string[]; en: boolean;
  onSelect: (id: string) => void; onMove: (id: string, target: string) => void; onReset: () => void;
}) {
  const [drag, setDrag] = useState<{ id: string; dy: number } | null>(null);
  const origin = useRef({ y: 0, step: 54 });
  const previousMode = useRef(active && active !== "all" ? active : "wd");
  useEffect(() => {
    if (active && active !== "all") previousMode.current = active;
  }, [active]);
  const reorder = active === "all";
  const defaultOrder = ["wd", "wa", "fric", "bal"];
  const customized = order.some((id, index) => id !== defaultOrder[index]);
  const displayedItems = reorder ? items : [
    ...items.filter(item => item.id === "combined"),
    ...defaultOrder.flatMap(id => items.filter(item => item.id === id)),
    ...items.filter(item => item.id === "all"),
  ];
  return (
    <nav className={`atelier-curve-switch${reorder ? " is-reordering" : ""}`} aria-label={en ? "Displayed curve" : "Courbe affichée"}>
      {displayedItems.map((item) => {
        const index = order.indexOf(item.id);
        const movable = reorder && index >= 0;
        const dragging = drag !== null && drag.id === item.id;
        const finish = () => {
          if (!drag || drag.id !== item.id) return;
          const target = order[index + Math.round(drag.dy / origin.current.step)];
          setDrag(null);
          if (target && target !== item.id) onMove(item.id, target);
        };
        return (
          <div key={item.id}
            className={`atelier-mode-control${movable ? " atelier-reorder-control" : ""}${dragging ? " is-dragging" : ""}`}
            style={dragging ? { transform: `translate(-14px, ${drag.dy}px)` } : undefined}>
            <button type="button" aria-label={item.name} aria-pressed={active === item.id} className={active === item.id ? "is-active" : ""} onClick={() => {
              if (active && active !== "all") previousMode.current = active;
              onSelect(nextCurveSelection(item.id, active, previousMode.current));
            }}>
              <span>{item.label}</span>
            </button>
            {item.id === "all" && reorder && customized && (
              <button type="button" aria-label={en ? "Reset curve order" : "Réinitialiser l’ordre des courbes"}
                title={en ? "Reset curve order" : "Réinitialiser l’ordre des courbes"}
                style={{ position: "absolute", left: -24, width: 22, minWidth: 22, border: 0, background: "transparent", fontSize: 20 }}
                onClick={() => { setDrag(null); onReset(); }}>↺</button>
            )}
            {movable && (
              <span role="button" tabIndex={-1} className="atelier-order-handle"
                aria-label={`${en ? "Move" : "Déplacer"} ${item.label}`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  origin.current = { y: e.clientY, step: (e.currentTarget.parentElement?.offsetHeight ?? 46) + 8 };
                  setDrag({ id: item.id, dy: 0 });
                }}
                onPointerMove={(e) => {
                  if (!dragging) return;
                  const { y, step } = origin.current;
                  setDrag({ id: item.id, dy: Math.max(-index * step, Math.min((order.length - 1 - index) * step, e.clientY - y)) });
                }}
                onPointerUp={finish}
                onPointerCancel={() => setDrag(null)}>
                <svg aria-hidden="true" width="10" height="16" viewBox="0 0 10 16">
                  {[2, 8, 14].flatMap((cy) => [2, 8].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.1" fill="currentColor" />))}
                </svg>
              </span>
            )}
          </div>
        );
      })}
    </nav>
  );
}
