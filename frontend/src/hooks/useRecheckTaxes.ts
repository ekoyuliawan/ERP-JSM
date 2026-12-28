import { useEffect, useEffectEvent, useRef } from 'react';

import type { TaxField } from '../lib/billForm';

/**
 * Asks for both taxes to be checked again each time the priced value changes: a tax typed against
 * the old value then shows as worked out, and what was said of the typed one no longer applies.
 * Not on the first render, which would take a server's message along.
 */
export function useRecheckTaxes(value: string, recheck: (field: TaxField) => void): void {
  const last = useRef(value);
  const changed = useEffectEvent(() => {
    recheck('ppn_amount');
    recheck('pph23_amount');
  });
  useEffect(() => {
    if (last.current !== value) {
      last.current = value;
      changed();
    }
  }, [value]);
}
