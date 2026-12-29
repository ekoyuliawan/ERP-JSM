import type { ComponentProps } from 'react';

import { ReportNotice } from './ReportNotice';
import { ReportSheet } from './ReportSheet';
import { StatementTable, UnmappedWarning } from './StatementTable';

interface StatementSheetProps extends ComponentProps<typeof StatementTable> {
  /** Said over the table when some figures sit on no Report Line. */
  unmapped: string | undefined;
}

/** A statement on screen: its warning, then its table in the box that scrolls. */
export function StatementSheet({ unmapped, ...table }: StatementSheetProps) {
  return (
    <>
      {unmapped !== undefined && (
        <ReportNotice>
          <UnmappedWarning message={unmapped} />
        </ReportNotice>
      )}
      <ReportSheet label={table.title}>
        {/* Lines the User turned one by one start over when all of them are set. */}
        <StatementTable key={String(table.accountsShown)} {...table} />
      </ReportSheet>
    </>
  );
}
