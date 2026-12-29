import { type RefObject, useEffect } from 'react';

import { workScrollerSelector } from '../lib/pageScroller';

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
 * Beside the rail the page scrolls in a box of its own, or only its table does, and a browser sends
 * the keys that scroll to what has the focus. With the focus nowhere, or on the page as a whole, the
 * box that scrolls takes it before the key scrolls; with the focus elsewhere in shell, such as the
 * bar, a page up or down moves the box and the focus stays.
 */
export function useScrollKeys(
  shell: RefObject<HTMLElement | null>,
  content: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    const scroll = (event: KeyboardEvent) => {
      const focused = document.activeElement;
      if (event.defaultPrevented || !scrollKeys.has(event.key) || content.current === null) {
        return;
      }
      const table = content.current.querySelector<HTMLElement>(workScrollerSelector);
      const box = table !== null && scrollsAlone(table, content.current) ? table : content.current;
      if (focused === document.body || focused === content.current) {
        box.focus({ preventScroll: true });
        return;
      }
      if (
        (event.key === 'PageDown' || event.key === 'PageUp') &&
        focused !== null &&
        shell.current?.contains(focused) === true &&
        !box.contains(focused) &&
        !scrollsAlone(focused, shell.current)
      ) {
        event.preventDefault();
        const page = box.clientHeight * 0.9;
        box.scrollBy({ top: event.key === 'PageDown' ? page : -page });
      }
    };
    window.addEventListener('keydown', scroll);
    return () => {
      window.removeEventListener('keydown', scroll);
    };
  }, [shell, content]);
}
