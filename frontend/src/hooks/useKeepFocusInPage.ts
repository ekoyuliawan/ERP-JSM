import { useCallback } from 'react';

/**
 * A ref for what may leave the page while it holds the focus, such as Coba lagi once it succeeds:
 * the focus then goes to the page's content instead of back to the start of the document, or to
 * the element `toId` names, such as the input it loaded the choices of, in a dialog too.
 */
export function useKeepFocusInPage(toId?: string) {
  return useCallback(
    (element: HTMLElement | null) => {
      if (element === null) {
        return;
      }
      const page = element.closest('main');
      return () => {
        if (element.contains(document.activeElement)) {
          const target = toId === undefined ? page : document.getElementById(toId);
          target?.focus({ preventScroll: true });
        }
      };
    },
    [toId],
  );
}

/** A ref for Coba lagi: should it leave while its message stays, the message takes the focus. */
export function useKeepFocusOnMessage() {
  return useCallback((button: HTMLElement | null) => {
    const message = button?.closest<HTMLElement>('[data-load-failed]');
    return () => {
      if (button?.contains(document.activeElement)) {
        message?.focus({ preventScroll: true });
      }
    };
  }, []);
}
