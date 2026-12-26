import { useCallback } from 'react';

/**
 * A ref for what takes the place of a page or part of it: where the focus left with what was there,
 * it goes to the page's content instead of back to the start of the document.
 */
export function useTakeLostFocus() {
  return useCallback((element: HTMLElement | null) => {
    if (element !== null && document.activeElement === document.body) {
      element.closest('main')?.focus({ preventScroll: true });
    }
  }, []);
}
