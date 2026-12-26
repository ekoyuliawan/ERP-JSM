import { useEffect, useState } from 'react';

const pause = 1000;

interface SettledOptions {
  /** A first value takes its place at once; only the ones that follow it wait. */
  firstAtOnce?: boolean;
  /** When this changes, the value takes its place at once, as after a save refused again. */
  atOnceOn?: number;
}

/**
 * `value` as a live region should hold it: a new one only once nothing has been typed for a
 * second, so what follows the typing is read out once. Null takes its place at once.
 */
export function useSettled<Value extends string | number>(
  value: Value | null,
  { firstAtOnce = false, atOnceOn = 0 }: SettledOptions = {},
): Value | null {
  const [held, setHeld] = useState<{ value: Value | null; on: number }>({
    value: null,
    on: atOnceOn,
  });
  const atOnce = value === null || atOnceOn !== held.on || (firstAtOnce && held.value === null);
  if (atOnce && (held.value !== value || held.on !== atOnceOn)) {
    setHeld({ value, on: atOnceOn });
  }
  const waiting = !atOnce && value !== held.value;
  useEffect(() => {
    if (!waiting) {
      return undefined;
    }
    const settle = () => {
      setHeld({ value, on: atOnceOn });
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
  }, [waiting, value, atOnceOn]);
  return atOnce ? value : held.value;
}
