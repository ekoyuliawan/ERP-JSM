import { useEffect, useRef } from 'react';

/**
 * A ref for a message that takes the focus when it appears, or `shown` changes: the text it
 * says, or the failure it reports, so the same failure happening again takes it back. The
 * button of the action may be gone or far below, which would leave the message unseen.
 * `mayTake`, asked then, can leave the focus where it is. The element needs a tabIndex to be
 * focusable.
 */
export function useFocusWhenShown<Target extends HTMLElement>(
  shown: unknown,
  mayTake?: () => boolean,
) {
  const ref = useRef<Target>(null);
  useEffect(() => {
    if (shown !== undefined && (mayTake?.() ?? true)) {
      ref.current?.focus();
    }
  }, [shown, mayTake]);
  return ref;
}
