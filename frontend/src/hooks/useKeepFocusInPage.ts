import { useCallback } from 'react';

/**
 * A ref for what may leave the page while it holds the focus, such as Coba lagi once it succeeds:
 * the focus then goes to the page's content instead of back to the start of the document.
 */
export function useKeepFocusInPage() {
  return useCallback((element: HTMLElement | null) => {
    if (element === null) {
      return;
    }
    const page = element.closest('main');
    return () => {
      if (element.contains(document.activeElement)) {
        page?.focus({ preventScroll: true });
      }
    };
  }, []);
}
