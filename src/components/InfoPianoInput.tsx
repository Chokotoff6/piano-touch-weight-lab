import { forwardRef, useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { Button } from "@/components/ui/button";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value"> & {
  value: string;
  en: boolean;
  letters?: boolean;
  onValueChange: (value: string) => void;
  onDone: (value: string) => void;
  onList?: () => void;
};

/** Touch-only entry: the existing desktop input and its handlers remain unchanged. */
export const InfoPianoInput = forwardRef<HTMLInputElement, Props>(function InfoPianoInput(
  { value, en, letters = false, onValueChange, onDone, onList, ...props }, ref,
) {
  const [touch, setTouch] = useState(false);
  const [open, setOpen] = useState(false);
  const [alphabet, setAlphabet] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const latest = useRef({ value, onDone });
  latest.current = { value, onDone };
  useEffect(() => { setTouch(window.matchMedia("(pointer: coarse)").matches); }, []);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) {
        latest.current.onDone(latest.current.value);
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return <div ref={wrap} className="info-entry-wrap">
    <input {...props} ref={ref} value={value} readOnly={touch || props.readOnly}
      inputMode={touch ? "none" : props.inputMode}
      onChange={event => { onValueChange(event.currentTarget.value); props.onChange?.(event); }}
      onPointerDown={event => {
        if (touch && !props.disabled) { event.preventDefault(); setOpen(true); }
        props.onPointerDown?.(event);
      }}
      onClick={event => {
        if (touch && !props.disabled) { event.preventDefault(); setOpen(true); }
        else props.onClick?.(event);
      }} />
    {open && !props.disabled && <div className="info-entry-pad" onClick={event => event.preventDefault()}>
      <div className="info-entry-tools">
        {letters && <Button variant="outline" type="button" onClick={() => setAlphabet(!alphabet)}>{alphabet ? "123" : "ABC"}</Button>}
        {onList && <Button variant="outline" type="button" onClick={() => { setOpen(false); onList(); }}>{en ? "Years" : "Années"} ▾</Button>}
        <Button variant="outline" type="button" aria-label={en ? "Erase" : "Effacer"} onClick={() => onValueChange(value.slice(0, -1))}>⌫</Button>
        <Button variant="outline" type="button" onClick={() => { onDone(value); setOpen(false); }}>{en ? "Done" : "Valider"}</Button>
      </div>
      <div className={`info-entry-keys ${alphabet ? "info-entry-alphabet" : ""}`}>
        {(alphabet ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ-" : "1234567890").split("").map(key => <Button key={key} variant="outline" type="button" onClick={() => onValueChange(value + key)}>{key}</Button>)}
      </div>
    </div>}
  </div>;
});