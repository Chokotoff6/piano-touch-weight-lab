import { useEffect, useState } from "react";

/** Give the browser a painting opportunity before mounting expensive charts. */
export function useAfterPaint() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setReady(true));
    });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, []);
  return ready;
}