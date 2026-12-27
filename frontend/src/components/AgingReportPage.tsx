import type { ReactNode } from 'react';

import type { ReportFile } from '../hooks/useReportExports';
import { PermissionDeniedError, ServerValidationError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { DateFilter } from './DateFilter';
import { ExcelExportButton } from './ExcelExportButton';
import { Forbidden } from './Forbidden';
import { type FailableQuery, LoadedContent } from './LoadedContent';
import { ReportPage } from './ReportPage';

interface AgingReportPageProps {
  title: string;
  note: string;
  /** The id of the date filter. */
  filterId: string;
  /** The date the report is asked for. */
  asOf: string;
  report: FailableQuery & { isFetching: boolean; error: Error | null; data: unknown };
  onAsOfChange: (date: string) => void;
  download: () => Promise<ReportFile>;
  /** The button that opens the printed view. */
  printLink: ReactNode;
  table: (loading: boolean) => ReactNode;
}

/** An aging report on screen: its date, its export and print, and its table. */
export function AgingReportPage({
  title,
  note,
  filterId,
  asOf,
  report,
  onAsOfChange,
  download,
  printLink,
  table,
}: AgingReportPageProps) {
  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const asOfError =
    report.error instanceof ServerValidationError
      ? report.error.fields.find((f) => f.field === 'as_of')?.message
      : undefined;
  return (
    <ReportPage
      title={title}
      actions={
        <>
          <ExcelExportButton download={download} disabled={report.data === undefined} />
          {printLink}
        </>
      }
      filters={
        <DateFilter
          id={filterId}
          label={messages.reports.asOfLabel}
          value={asOf}
          {...(asOfError === undefined ? {} : { error: asOfError })}
          onChange={onAsOfChange}
        />
      }
      note={note}
    >
      {/* A refused date is said on its field, and leaves nothing to show. */}
      {asOfError === undefined && (
        <LoadedContent message={messages.reports.loadFailed} query={report}>
          {table}
        </LoadedContent>
      )}
    </ReportPage>
  );
}
