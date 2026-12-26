import { useCallback, useRef } from 'react';

/**
 * Whether nothing the User chose holds the focus: a button that leaves the page with it leaves it
 * on the content (useKeepFocusInPage).
 */
export function focusLeftBehind(focused: Element | null = document.activeElement): boolean {
  return focused === null || focused === document.body || focused.tagName === 'MAIN';
}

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
    return focusLeftBehind(focused) || left.current.includes(focused);
  }, []);
  return { sentFrom, mayFocus };
}
