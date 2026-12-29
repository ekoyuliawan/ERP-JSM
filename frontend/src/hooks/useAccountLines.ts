import { useState } from 'react';

import { type StatementReport, keepAccountLines, readAccountLines } from '../lib/reportView';

/** Whether a statement shows its Akun Detail, as the User last set it. */
export function useAccountLines(report: StatementReport) {
  const [shown, setShown] = useState(() => readAccountLines(report));
  return [
    shown,
    (next: boolean) => {
      setShown(next);
      keepAccountLines(report, next);
    },
  ] as const;
}
