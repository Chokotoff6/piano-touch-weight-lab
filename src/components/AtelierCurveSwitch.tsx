import { useRef, useState } from "react";

// Point repère de chaque grandeur, identique aux couleurs du graphique 4 EN 1.
const DOT: Record<string, string> = { wd: "#7149ab", wa: "#1f8f8b", fric: "#b7791f", bal: "#2563eb" };

export type CurveSwitchItem = { id: string; label: string; name: string };

/** Barre verticale des six boutons de courbes de l'Atelier.
 *  En mode TOUS, la poignée à picots déplace un bouton dans la pile (PointerEvents, compatible iPad). */
export function AtelierCurveSwitch({ items, active, order, en, onSelect, onMove }: {
  items: CurveSwitchItem[]; active: string | undefined; order: string[]; en: boolean;
  onSelect: (id: string) => void; onMove: (id: string, target: string) => void;
}) {
  const [drag, setDrag] = useState<{ id: string; dy: number } | null>(null);
  const origin = useRef({ y: 0, step: 54 });
  const reorder = active === "all";
  return (
    <nav className="atelier-curve-switch" aria-label={en ? "Displayed curve" : "Courbe affichée"}>
      {items.map((item) => {
        const index = order.indexOf(item.id);
        const movable = reorder && index >= 0;
        const dragging = drag !== null && drag.id === item.id;
        const dot = DOT[item.id];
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
            <button type="button" aria-label={item.name} aria-pressed={active === item.id} className={active === item.id ? "is-active" : ""} onClick={() => onSelect(item.id)}>
              {dot && <span aria-hidden="true" className="atelier-curve-dot" style={{ background: dot }} />}
              <span>{item.label}</span>
            </button>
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
                  {[2, 8, 14].flatMap((cy) => [2, 8].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.6" fill="currentColor" />))}
                </svg>
              </span>
            )}
          </div>
        );
      })}
    </nav>
  );
}
