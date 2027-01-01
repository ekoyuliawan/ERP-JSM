import type { ReactNode } from 'react';

import type { ReportFile } from '../lib/api/reportFile';
import { PermissionDeniedError, ServerValidationError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { asSentence } from '../lib/serverErrors';
import { DateFilter } from './DateFilter';
import { ExcelExportButton } from './ExcelExportButton';
import { Forbidden } from './Forbidden';
import { type FailableQuery, LoadedContent } from './LoadedContent';
import { ReportPage } from './ReportPage';
import { ReportSheet } from './ReportSheet';

interface AgingReportPageProps {
  title: string;
  note: string;
  /** The id of the date filter. */
  filterId: string;
  /** The date the report is asked for. */
  asOf: string;
  /** The currency of its figures, once it has loaded. */
  currency?: string | undefined;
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
  currency,
  report,
  onAsOfChange,
  download,
  printLink,
  table,
}: AgingReportPageProps) {
  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const refusedAsOf =
    report.error instanceof ServerValidationError
      ? report.error.fields.find((f) => f.field === 'as_of')?.message
      : undefined;
  const asOfError = refusedAsOf === undefined ? undefined : asSentence(refusedAsOf);
  const period = messages.reports.printAsOf(formatDate(asOf));
  return (
    <ReportPage
      title={title}
      subtitle={currency === undefined ? period : messages.reports.subtitle(period, currency)}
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
        <LoadedContent fill message={messages.reports.loadFailed} query={report}>
          {(loading) => <ReportSheet label={title}>{table(loading)}</ReportSheet>}
        </LoadedContent>
      )}
    </ReportPage>
  );
}
