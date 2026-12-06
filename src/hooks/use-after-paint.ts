import { useEffect, useState } from "react";

/** Give the browser a painting opportunity before mounting expensive charts. */
export function useAfterPaint(immediate = false) {
  const [ready, setReady] = useState(immediate);
  useEffect(() => {
    if (immediate) { setReady(true); return; }
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setReady(true));
    });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, [immediate]);
  return immediate || ready;
}