import { type RefObject, useEffect } from 'react';

const scrollKeys = new Set(['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' ']);

/** Whether element, or something around it inside shell, scrolls by itself. */
function scrollsAlone(element: Element, shell: Element): boolean {
  for (let at: Element | null = element; at !== null && at !== shell; at = at.parentElement) {
    if (at.scrollHeight > at.clientHeight && getComputedStyle(at).overflowY === 'auto') {
      return true;
    }
  }
  return false;
}

/**
 * Beside the rail the page scrolls in a box of its own, and a browser sends the keys that scroll to
 * what has the focus. With the focus nowhere the box takes it, before the key scrolls; with the
 * focus elsewhere in shell, such as the bar, a page up or down moves the box and the focus stays.
 */
export function useScrollKeys(
  shell: RefObject<HTMLElement | null>,
  box: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    const scroll = (event: KeyboardEvent) => {
      const focused = document.activeElement;
      if (event.defaultPrevented || !scrollKeys.has(event.key) || box.current === null) {
        return;
      }
      if (focused === document.body) {
        box.current.focus({ preventScroll: true });
        return;
      }
      if (
        (event.key === 'PageDown' || event.key === 'PageUp') &&
        focused !== null &&
        shell.current?.contains(focused) === true &&
        !box.current.contains(focused) &&
        !scrollsAlone(focused, shell.current)
      ) {
        event.preventDefault();
        const page = box.current.clientHeight * 0.9;
        box.current.scrollBy({ top: event.key === 'PageDown' ? page : -page });
      }
    };
    window.addEventListener('keydown', scroll);
    return () => {
      window.removeEventListener('keydown', scroll);
    };
  }, [shell, box]);
}
