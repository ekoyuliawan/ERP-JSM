import { useRef } from 'react';

/**
 * For an isian whose leaving changes something: `onLeft` runs as it is left only after the User
 * changed it, so a mere visit changes nothing.
 */
export function useLeftAfterTyping(onLeft: (() => void) | undefined) {
  const typed = useRef(false);
  return {
    onTyped: () => {
      typed.current = true;
    },
    onLeft: () => {
      if (typed.current) {
        typed.current = false;
        onLeft?.();
      }
    },
  };
}
