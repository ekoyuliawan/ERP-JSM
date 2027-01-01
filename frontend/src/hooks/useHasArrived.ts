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

/**
 * Whether a query has been answered since its page opened, or is not being asked: what is kept from
 * an earlier visit may still change.
 */
export function answeredSinceOpened({
  isFetching,
  isFetchedAfterMount,
}: {
  isFetching: boolean;
  isFetchedAfterMount: boolean;
}): boolean {
  return isFetchedAfterMount || !isFetching;
}

/**
 * Whether a query has been answered: with what was asked, or with a failure that is not being asked
 * again. A part asked again after it failed draws its outline, which is not its last size.
 */
export function answered({
  data,
  errorUpdateCount,
  fetchStatus,
}: {
  data: unknown;
  errorUpdateCount: number;
  fetchStatus: 'fetching' | 'paused' | 'idle';
}): boolean {
  return data !== undefined || (errorUpdateCount > 0 && fetchStatus !== 'fetching');
}
