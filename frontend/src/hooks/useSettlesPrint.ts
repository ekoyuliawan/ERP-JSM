import { useContext, useEffect } from 'react';

import { PrintBatchContext } from '../lib/printBatch';

/** Tells the print of several documents that `of` has finished loading; undefined says nothing. */
export function useSettlesPrint(of: string | undefined): void {
  const batch = useContext(PrintBatchContext);
  useEffect(() => {
    if (of !== undefined) {
      batch?.settle(of);
    }
  }, [batch, of]);
}
