import { useEffect, useRef } from 'react';

/**
 * A ref for a message that takes the focus when it appears, or says something else: the button
 * of the action it reports on may be gone, which would drop the focus to the top of the page.
 * The element needs a tabIndex to be focusable.
 */
export function useFocusWhenShown<Element extends HTMLElement>(message: string | undefined) {
  const ref = useRef<Element>(null);
  useEffect(() => {
    if (message !== undefined) {
      ref.current?.focus();
    }
  }, [message]);
  return ref;
}
