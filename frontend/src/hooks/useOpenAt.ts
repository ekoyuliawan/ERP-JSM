import { useLocation } from '@tanstack/react-router';
import { useCallback, useRef } from 'react';

/**
 * Scrolls a part of a page into view when the address names it, once what is above it has loaded:
 * the router's own jump comes while the page is still short, and what loads then pushes the part
 * out of sight. Returns the ref of the part.
 */
export function useOpenAt(anchor: string, ready: boolean) {
  const hash = useLocation({ select: (location) => location.hash });
  const opened = useRef(false);
  return useCallback(
    (part: HTMLElement | null) => {
      if (part !== null && ready && hash === anchor && !opened.current) {
        opened.current = true;
        part.scrollIntoView();
      }
    },
    [anchor, hash, ready],
  );
}
