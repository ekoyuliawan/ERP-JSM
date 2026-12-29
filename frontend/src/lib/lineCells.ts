import { createContext } from 'react';

/** Whether the field stands in a line grid, where the column names it. */
export const InGrid = createContext(false);

/**
 * Ctrl D in a cell: hands `take` what the line above holds of the field `name`. The form that
 * holds the lines gives it, as it is what can take the copy back.
 */
export const CopyAbove = createContext<(name: string, take: (value: string) => void) => void>(
  () => undefined,
);
