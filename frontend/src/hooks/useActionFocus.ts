import { useCallback, useRef } from 'react';

/**
 * Whether a failure message may take the focus: only from where an action left it, never from
 * somewhere the User went while the request ran. Call `sentFrom` as the action is sent, with its
 * button where the focus is elsewhere by then, as it is on a confirmation's.
 */
export function useActionFocus() {
  const left = useRef<readonly (Element | null)[]>([]);
  const sentFrom = useCallback((button?: Element | null) => {
    left.current = [document.activeElement, button ?? null];
  }, []);
  const mayFocus = useCallback(() => {
    const focused = document.activeElement;
    // A button that leaves the page with the focus leaves it on the content (useKeepFocusInPage).
    return (
      focused === null ||
      focused === document.body ||
      focused.tagName === 'MAIN' ||
      left.current.includes(focused)
    );
  }, []);
  return { sentFrom, mayFocus };
}
