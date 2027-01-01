import { useEffect, useState } from 'react';

/** How long nothing may be typed before a new value is said. */
export const typingPause = 1000;

interface SettledOptions {
  /** A first value takes its place at once; only the ones that follow it wait. */
  firstAtOnce?: boolean;
  /** When this changes, the value takes its place at once, as after a save refused again. */
  atOnceOnChangeOf?: number;
  /** The value held as the caller is first drawn is there from the start. */
  heldFromStart?: boolean;
}

/**
 * `value` as a live region should hold it: a new one only once nothing has been typed for a
 * second, so what follows the typing is read out once. Null takes its place at once.
 */
export function useSettled<Value extends string | number>(
  value: Value | null,
  { firstAtOnce = false, atOnceOnChangeOf = 0, heldFromStart = false }: SettledOptions = {},
): Value | null {
  const [held, setHeld] = useState<{ value: Value | null; on: number }>({
    value: heldFromStart ? value : null,
    on: atOnceOnChangeOf,
  });
  const atOnce =
    value === null || atOnceOnChangeOf !== held.on || (firstAtOnce && held.value === null);
  if (atOnce && (held.value !== value || held.on !== atOnceOnChangeOf)) {
    setHeld({ value, on: atOnceOnChangeOf });
  }
  const waiting = !atOnce && value !== held.value;
  useEffect(() => {
    if (!waiting) {
      return undefined;
    }
    const settle = () => {
      setHeld({ value, on: atOnceOnChangeOf });
    };
    let timer = setTimeout(settle, typingPause);
    const startOver = () => {
      clearTimeout(timer);
      timer = setTimeout(settle, typingPause);
    };
    // Any typing on the page: the sentence would otherwise cut in on the echo of the keys.
    document.addEventListener('input', startOver, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('input', startOver, true);
    };
  }, [waiting, value, atOnceOnChangeOf]);
  return atOnce ? value : held.value;
}
