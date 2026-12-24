import { useEffect, useRef } from 'react';

/**
 * A ref for what has to be seen when it appears, or `shown` changes, while the focus stays where
 * it is: the page scrolls to it, clear of a head that stays on screen.
 */
export function useScrollToWhenShown<Target extends HTMLElement>(shown: unknown) {
  const ref = useRef<Target>(null);
  useEffect(() => {
    if (shown !== undefined) {
      ref.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [shown]);
  return ref;
}
