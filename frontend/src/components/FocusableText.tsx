import type { ReactNode } from 'react';

/**
 * A text of a row with nothing to press, which the keyboard can still rest on to read it whole
 * where it is cut short (useCutText).
 */
export function FocusableText({ children }: { children: ReactNode }) {
  return <div tabIndex={0}>{children}</div>;
}
