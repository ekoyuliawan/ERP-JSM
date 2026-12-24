import { useCallback, useRef } from 'react';

/**
 * Focuses an element each time the popup holding it opens: pass `ref` to the element and tell
 * `onOpenChange` what the popup does. AntD hands the element over again on each render of the
 * popup, so `useFocusOnMount` would take the focus back while the popup stays open.
 */
export function useFocusOnOpen() {
  const opening = useRef(false);
  const ref = useCallback((element: HTMLElement | null) => {
    if (element !== null && opening.current) {
      opening.current = false;
      // The popup is not yet in the document while React commits it.
      setTimeout(() => {
        element.focus({ preventScroll: true });
      });
    }
  }, []);
  const onOpenChange = useCallback((open: boolean) => {
    opening.current = open;
  }, []);
  return { ref, onOpenChange };
}
