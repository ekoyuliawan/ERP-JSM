import { useEffect, useRef } from 'react';

import { focusLeftBehind } from './useActionFocus';

/**
 * A ref for the title of a page that has just been loaded: it takes the focus, so the title is
 * read out, unless something else holds it already, such as a message or what the User moved to.
 * The element needs a tabIndex to be focusable.
 */
export function useFocusOnArrival<Target extends HTMLElement>() {
  const ref = useRef<Target>(null);
  useEffect(() => {
    if (focusLeftBehind()) {
      ref.current?.focus({ preventScroll: true });
    }
  }, []);
  return ref;
}
