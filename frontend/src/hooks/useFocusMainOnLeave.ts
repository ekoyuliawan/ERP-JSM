import { useEffect } from 'react';

/**
 * For a screen that stands in for the whole application: once it is gone, the focus is in the
 * content of what took its place rather than back at the start of the document.
 */
export function useFocusMainOnLeave() {
  useEffect(
    () => () => {
      document.querySelector('main')?.focus({ preventScroll: true });
    },
    [],
  );
}
