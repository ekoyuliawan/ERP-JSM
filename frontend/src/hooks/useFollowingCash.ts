import { useEffect, useEffectEvent } from 'react';
import { type UseFormReturn, useWatch } from 'react-hook-form';

import type { CustomerPaymentValues } from '../lib/customerPaymentForm';

/**
 * Holds the Tunai of the first line at `cash`; leaves it alone while that is undefined. A second
 * line calls `onSecondLine`, however it came in.
 */
export function useFollowingCash(
  { control, setValue, getFieldState }: UseFormReturn<CustomerPaymentValues>,
  cash: string | undefined,
  onSecondLine: () => void,
): void {
  const held = useWatch({ control, name: 'lines.0.cash' });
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
  useEffect(() => {
    if (cash !== undefined && held !== cash) {
      setValue('lines.0.cash', cash, {
        shouldDirty: true,
        // An error shown on it, such as "Tunai wajib diisi", goes once the value answers it.
        shouldValidate: getFieldState('lines.0.cash').invalid,
      });
    }
  }, [cash, held, setValue, getFieldState]);
}
