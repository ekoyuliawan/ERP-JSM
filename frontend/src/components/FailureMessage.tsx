import type { ReactNode } from 'react';

import { useFocusWhenShown } from '../hooks/useFocusWhenShown';

interface FailureMessageProps {
  /** The failure to move the focus here for, once per new value; undefined for none. */
  failure: unknown;
  children: ReactNode;
}

/** Holds why a save failed. It takes the focus without becoming a stop for the Tab key. */
export function FailureMessage({ failure, children }: FailureMessageProps) {
  const ref = useFocusWhenShown<HTMLDivElement>(failure);
  return (
    <div ref={ref} tabIndex={-1}>
      {children}
    </div>
  );
}
