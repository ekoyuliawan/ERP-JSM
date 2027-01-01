import type { ReactNode } from 'react';

import { useFocusWhenShown } from '../hooks/useFocusWhenShown';

interface FailureMessageProps {
  /** The failure to move the focus here for, once per new value; undefined for none. */
  failure: unknown;
  /** Given for an action, which the User may have walked away from (useActionFocus). */
  mayFocus?: (() => boolean) | undefined;
  children: ReactNode;
}

/**
 * Holds why a save or an action failed. It takes the focus without becoming a stop for the Tab
 * key.
 */
export function FailureMessage({ failure, mayFocus, children }: FailureMessageProps) {
  const ref = useFocusWhenShown<HTMLDivElement>(failure, mayFocus);
  return (
    <div ref={ref} tabIndex={-1} data-message>
      {children}
    </div>
  );
}
