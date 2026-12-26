import type { ComponentProps } from 'react';

/**
 * A value the User reads and cannot type, as an `output` that is not a live region. Its default
 * role, status, would have a screen reader speak every figure a form recomputes, on each
 * character typed. The role and the name stay.
 */
export function ReadValue(props: Omit<ComponentProps<'output'>, 'aria-live'>) {
  return <output {...props} aria-live="off" />;
}
