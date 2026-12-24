import { useCallback } from 'react';

/**
 * A ref that focuses an element when it mounts inside a popup. A popup is not yet in the document
 * while React commits it, so `autoFocus` does nothing there; the focus waits one tick.
 */
export function useFocusOnMount() {
  return useCallback((element: { focus: (options: FocusOptions) => void } | null) => {
    if (element !== null) {
      setTimeout(() => {
        element.focus({ preventScroll: true });
      });
    }
  }, []);
}
