import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { fuzzyFilter, resolveEntry, normalizeEntry } from "@/lib/piano-constants";

type Group = { label: string; options: string[] };

type Props = {
  value: string;
  options: string[];
  groups?: Group[];
  disabled?: boolean;
  placeholder?: string;
  openOnFocus?: boolean;
  className?: string;
  keepOpenSelector?: string;
  onCommit: (value: string) => void;
  /** Appelé après un choix dans la liste (la liste est déjà refermée). */
  onPick?: (value: string) => void;
  /** Appelé à chaque frappe (avant commit) — sert à marquer le formulaire « dirty ». */
  onTyping?: () => void;
};

export type SmartComboboxHandle = {
  open: () => void;
  focus: () => void;
};

export const SmartCombobox = forwardRef<SmartComboboxHandle, Props>(
  ({ value, options, groups, disabled, placeholder, openOnFocus, className, keepOpenSelector, onCommit, onPick, onTyping }, ref) => {
    const [draft, setDraft] = useState(value);
    const [open, setOpen] = useState(false);
    const [typed, setTyped] = useState(false);
    const [touch, setTouch] = useState(false);
    const [manual, setManual] = useState(false);
    useEffect(() => { setTouch(window.matchMedia("(pointer: coarse)").matches); }, []);
    const wrap = useRef<HTMLDivElement | null>(null);
    const input = useRef<HTMLInputElement | null>(null);
    const disabledRef = useRef(disabled);
    useEffect(() => {
      disabledRef.current = disabled;
    }, [disabled]);
    /** Interaction sur un contrôle « ami » (ex : Type de piano) : la liste ouverte reste affichée. */
    const keepOpen = useRef(false);
    /** Demande d'ouverture différée si le champ est encore disabled au moment de l'appel. */
    const pendingOpen = useRef(false);
    /** Choix dans la liste en cours : le blur ne doit pas réenregistrer l'ancienne frappe. */
    const picking = useRef(false);

    useImperativeHandle(ref, () => ({
      open: () => {
        if (disabledRef.current) {
          pendingOpen.current = true;
        } else {
          setOpen(true);
          setTyped(false);
        }
        // Aucun focus : la liste s'affiche sans faire jaillir le clavier iOS par-dessus.
      },
      focus: () => input.current?.focus(),
    }));

    useEffect(() => {
      if (pendingOpen.current && !disabled) {
        pendingOpen.current = false;
        setOpen(true);
        setTyped(false);
      }
    }, [disabled]);

    useEffect(() => setDraft(value), [value]);

    const filtered = useMemo(() => {
      const list: Group[] = groups?.length ? groups : [{ label: "", options }];
      return list
        // Liste rouverte sans frappe (radio, clic) : tous les modèles du type, même si un modèle est déjà saisi.
        .map((g) => ({ label: g.label, options: typed ? fuzzyFilter(g.options, draft) : g.options }))
        .filter((g) => g.options.length > 0);
    }, [groups, options, draft, typed]);

    const commit = (raw: string) => {
      const next = resolveEntry(raw, options);
      setDraft(next);
      setOpen(false);
      setTyped(false);
      setManual(false);
      if (next !== value) onCommit(next);
    };

    const pick = (option: string) => {
      setDraft(option);
      setOpen(false);
      setTyped(false);
      setManual(false);
      if (option !== value) onCommit(option);
      // Choix dans la liste : le clavier iOS se referme, sans réécrire l'ancienne frappe.
      // Différé après le clic : sur iPad le champ est dans un <label> qui lui redonnait le focus après le blur.
      picking.current = true;
      input.current?.blur();
      window.setTimeout(() => {
        input.current?.blur();
        const active = document.activeElement as HTMLElement | null;
        if (active && active.tagName === "INPUT") active.blur();
        picking.current = false;
      }, 0);
      onPick?.(option);
    };

    useEffect(() => {
      const selector = keepOpenSelector ?? "[data-keep-combobox-open]";
      const onDown = (e: MouseEvent) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest(selector)) {
          // le filtre change mais la liste ouverte reste affichée
          keepOpen.current = true;
          window.setTimeout(() => {
            keepOpen.current = false;
            if (open && document.activeElement === input.current) input.current?.focus();
          }, 0);
          return;
        }
        if (wrap.current && !wrap.current.contains(target as Node)) setOpen(false);
      };
      document.addEventListener("mousedown", onDown);
      return () => document.removeEventListener("mousedown", onDown);
    }, [open, keepOpenSelector]);

    return (
      <div ref={wrap} className="relative">
        <input
          ref={input}
          value={draft}
          disabled={disabled}
          placeholder={placeholder}
          readOnly={touch && !manual}
          inputMode={touch && !manual ? "none" : "text"}
          onPointerDown={(e) => {
            if (touch && !manual && !disabled) {
              e.preventDefault();
              setOpen(true);
              setTyped(false);
            }
          }}
          onClick={(e) => {
            if (touch && !manual && !disabled) {
              e.preventDefault();
              setOpen(true);
              setTyped(false);
            }
          }}
          onFocus={() => {
            if (!disabled && openOnFocus) {
              setOpen(true);
              setTyped(false);
            }
          }}
          onChange={(e) => {
            setDraft(e.target.value);
            setTyped(e.target.value.length > 0);
            setOpen(true);
            onTyping?.();
          }}
          onBlur={() => {
            if (keepOpen.current || picking.current) return;
            commit(draft);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit(draft);
            } else if (e.key === "Tab") {
              commit(draft);
            } else if (e.key === "Escape") {
              setOpen(false);
              setTyped(false);
            }
          }}
          className={`mt-1 h-8 w-full rounded border border-input bg-background px-2 text-sm text-foreground outline-none focus:border-ring focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground ${className ?? ""}`}
        />
        {open && !disabled && (
          <ul className="absolute left-0 z-50 mt-1 block h-auto max-h-60 w-full overflow-y-auto rounded border border-input bg-popover py-1 text-sm shadow-md">
            {touch && !manual && <li><button type="button" className="block w-full border-b px-2 py-2 text-left font-semibold text-foreground"
              onPointerDown={e => e.preventDefault()}
              onClick={e => {
                e.preventDefault();
                setManual(true);
                if (input.current) { input.current.readOnly = false; input.current.inputMode = "text"; input.current.focus(); }
              }}>{document.documentElement.lang === "en" ? "Type manually…" : "Saisir librement…"}</button></li>}
            {filtered.map((g) => (
              <li key={g.label || "all"}>
                {g.label && (
                  <div className="px-2 py-1 text-[0.65rem] uppercase tracking-wide text-muted-foreground">
                    {g.label}
                  </div>
                )}
                <ul>
                  {g.options.map((o) => (
                    <li key={`${g.label}-${o}`}>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          // Empêche le <label> parent de redonner le focus au champ (clavier iOS rouvert).
                          e.preventDefault();
                          pick(o);
                        }}
                        className="block w-full px-2 py-1 text-left text-foreground hover:bg-accent"
                      >
                        {o}
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  },
);
SmartCombobox.displayName = "SmartCombobox";
