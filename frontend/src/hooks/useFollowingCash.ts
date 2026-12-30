import { useEffect, useEffectEvent, useRef } from 'react';
import { type UseFormReturn, useWatch } from 'react-hook-form';

import type { CustomerPaymentValues } from '../lib/customerPaymentForm';

/** The Tunai the first line should hold, and what the User entered that it follows from. */
export interface FollowedCash {
  cash: string;
  from: string;
}

/**
 * Puts `followed.cash` on the first line each time `followed.from` changes, and after a spell with
 * nothing to follow. A new figure from the same entries, such as a sisa faktur loaded again after
 * a refused save, changes nothing: what is on screen is not rewritten under the User. A second
 * line calls `onSecondLine`, however it came in, and `onResumed` follows the first figure put on a
 * line that had nothing to follow, such as one checked again.
 */
export function useFollowingCash(
  { control, getValues, setValue, getFieldState }: UseFormReturn<CustomerPaymentValues>,
  followed: FollowedCash | undefined,
  onSecondLine: () => void,
  onResumed: () => void,
): void {
  const several = useWatch({
    control,
    name: 'lines',
    compute: (lines: CustomerPaymentValues['lines']) => lines.length > 1,
  });
  const added = useEffectEvent(onSecondLine);
  useEffect(() => {
    if (several) {
      added();
    }
  }, [several]);
  const appliedFrom = useRef<string>(undefined);
  const apply = useEffectEvent((next: FollowedCash) => {
    if (next.from === appliedFrom.current) {
      return;
    }
    const resumed = appliedFrom.current === undefined;
    appliedFrom.current = next.from;
    if (getValues('lines.0.cash') !== next.cash) {
      setValue('lines.0.cash', next.cash, {
        shouldDirty: true,
        // An error shown on it, such as "Tunai wajib diisi", goes once the value answers it.
        shouldValidate: getFieldState('lines.0.cash').invalid,
      });
    }
    if (resumed) {
      onResumed();
    }
  });
  useEffect(() => {
    if (followed === undefined) {
      appliedFrom.current = undefined;
    } else {
      apply(followed);
    }
  }, [followed]);
}
