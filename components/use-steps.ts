import { useEffect, useState } from "react";

/** How many of a long list's items to draw: the first ones at once, then some more in each frame. */
export function useSteps(total: number, step: number) {
  const [ready, setReady] = useState(step);
  useEffect(() => {
    if (ready >= total) return;
    const frame = requestAnimationFrame(() => setReady((current) => current + step));
    return () => cancelAnimationFrame(frame);
  }, [ready, total, step]);
  return ready;
}
