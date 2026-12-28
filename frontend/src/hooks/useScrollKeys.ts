import { type RefObject, useEffect } from 'react';

const scrollKeys = new Set(['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' ']);

/**
 * Beside the rail the page scrolls in a box of its own, and a browser sends the keys that scroll to
 * the window while nothing has the focus. The box takes the focus then, before the key scrolls.
 */
export function useScrollKeys(box: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const takeFocus = (event: KeyboardEvent) => {
      if (document.activeElement === document.body && scrollKeys.has(event.key)) {
        box.current?.focus({ preventScroll: true });
      }
    };
    window.addEventListener('keydown', takeFocus);
    return () => {
      window.removeEventListener('keydown', takeFocus);
    };
  }, [box]);
}
