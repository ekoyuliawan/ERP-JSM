import { useState } from 'react';

/**
 * Whether what a part is read with has arrived at least once: a part already shown is not held back
 * again while it loads anew (#750).
 */
export function useHasArrived(arrived: boolean): boolean {
  const [seen, setSeen] = useState(arrived);
  if (arrived && !seen) {
    setSeen(true);
  }
  return seen || arrived;
}

/** Whether a query has been answered, by what was asked or by its first failure. */
export function answered({
  data,
  errorUpdateCount,
}: {
  data: unknown;
  errorUpdateCount: number;
}): boolean {
  return data !== undefined || errorUpdateCount > 0;
}
