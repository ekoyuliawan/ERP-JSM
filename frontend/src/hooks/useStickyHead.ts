import { createContext, useCallback, useContext, useState } from 'react';

/** How tall the head that stays above the page's content is; 0 where nothing stays. */
export const StickyOffsetContext = createContext(0);

/** Where something else that sticks, such as a table's column heads, has to stop. */
export function useStickyOffset(): number {
  return useContext(StickyOffsetContext);
}

/**
 * Measures the head that stays at the top of the window, which turns to more lines as the page
 * narrows. While it stays there, what takes the focus is scrolled out from under it.
 */
export function useStickyHead(stays: boolean) {
  const [height, setHeight] = useState(0);
  const ref = useCallback(
    (element: HTMLElement | null) => {
      if (element === null || !stays) {
        return;
      }
      const root = document.documentElement;
      const observer = new ResizeObserver(() => {
        setHeight(element.offsetHeight);
        root.style.scrollPaddingTop = `${String(element.offsetHeight)}px`;
      });
      observer.observe(element);
      return () => {
        observer.disconnect();
        root.style.scrollPaddingTop = '';
        setHeight(0);
      };
    },
    [stays],
  );
  return [ref, height] as const;
}
