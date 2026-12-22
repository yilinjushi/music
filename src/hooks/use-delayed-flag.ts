import { useEffect, useState } from "react";

/**
 * True only once `active` has lasted `delayMs`. Songs stored on the phone load
 * in a blink; showing a spinner for that long only makes switching look slow.
 */
export function useDelayedFlag(active: boolean, delayMs: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setElapsed(true), delayMs);
    return () => {
      clearTimeout(timer);
      setElapsed(false);
    };
  }, [active, delayMs]);
  return active && elapsed;
}
