import { createContext, useCallback, useContext, useState } from 'react';

import { contentSelector } from '../lib/pageScroller';

/** How tall the head that stays above the page's content is; 0 where nothing stays. */
export const StickyOffsetContext = createContext(0);

/** Where something else that sticks, such as a table's column heads, has to stop. */
export function useStickyOffset(): number {
  return useContext(StickyOffsetContext);
}

/**
 * Measures the head that stays at the top of the page, which turns to more lines as the page
 * narrows. While it stays there, what takes the focus is scrolled out from under it.
 */
export function useStickyHead(stays: boolean) {
  const [height, setHeight] = useState(0);
  const ref = useCallback(
    (element: HTMLElement | null) => {
      if (element === null || !stays) {
        return;
      }
      // Where such a head stays, the page scrolls in its own box (AppShell).
      const scroller = element.closest<HTMLElement>(contentSelector);
      const observer = new ResizeObserver(() => {
        setHeight(element.offsetHeight);
        scroller?.style.setProperty('scroll-padding-top', `${String(element.offsetHeight)}px`);
      });
      observer.observe(element);
      return () => {
        observer.disconnect();
        scroller?.style.removeProperty('scroll-padding-top');
        setHeight(0);
      };
    },
    [stays],
  );
  return [ref, height] as const;
}
