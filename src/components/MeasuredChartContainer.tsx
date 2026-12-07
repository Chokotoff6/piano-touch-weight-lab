import { cloneElement, useLayoutEffect, useRef, useState, type ReactElement } from "react";

/** Measure before paint; never build an SVG at zero dimensions or guess screen width. */
export function MeasuredChartContainer({ children }: { children: ReactElement<{ width?: number; height?: number }> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      const width = Math.round(node.clientWidth);
      const height = Math.round(node.clientHeight);
      if (width <= 0 || height <= 0) return;
      setSize((previous) => previous?.width === width && previous.height === height ? previous : { width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className="h-full w-full">{size && cloneElement(children, size)}</div>;
}