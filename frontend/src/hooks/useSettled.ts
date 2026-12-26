import { useEffect, useState } from 'react';

const pause = 1000;

/**
 * `value` as a live region should hold it: a new one only once nothing has been typed for a
 * second, so what follows the typing is read out once. Null takes its place at once.
 */
export function useSettled<Value extends string | number>(value: Value | null): Value | null {
  const [held, setHeld] = useState<Value | null>(null);
  // Forgotten at once, so a warning that comes back waits again.
  if (value === null && held !== null) {
    setHeld(null);
  }
  const waiting = value !== null && value !== held;
  useEffect(() => {
    if (!waiting) {
      return undefined;
    }
    const settle = () => {
      setHeld(() => value);
    };
    let timer = setTimeout(settle, pause);
    const startOver = () => {
      clearTimeout(timer);
      timer = setTimeout(settle, pause);
    };
    // Any typing on the page: the sentence would otherwise cut in on the echo of the keys.
    document.addEventListener('input', startOver, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('input', startOver, true);
    };
  }, [waiting, value]);
  return value === null ? null : held;
}
