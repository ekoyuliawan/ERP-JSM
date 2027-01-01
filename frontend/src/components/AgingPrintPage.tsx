import type { ReactNode } from 'react';

import { PermissionDeniedError, ServerValidationError } from '../lib/api/errors';
import { formatLongDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { printStanding } from '../lib/printStanding';
import { asSentence } from '../lib/serverErrors';
import { Forbidden } from './Forbidden';
import { type FailableQuery, LoadedContent } from './LoadedContent';
import { PrintedReport } from './PrintedReport';

/** Why the report cannot be printed, as the User can act on it. */
function failure(error: Error): string {
  if (error instanceof ServerValidationError) {
    return asSentence(error.fields.map((f) => f.message).join('; '));
  }
  return messages.reports.loadFailed;
}

interface AgingPrintPageProps {
  title: string;
  asOf: string;
  currencyCode: string | undefined;
  report: FailableQuery & { isFetching: boolean; error: Error | null };
  table: (loading: boolean) => ReactNode;
}

/** An aging report on paper, A4 landscape. */
export function AgingPrintPage({ title, asOf, currencyCode, report, table }: AgingPrintPageProps) {
  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  return (
    <PrintedReport
      title={title}
      period={messages.reports.printAsOf(formatLongDate(asOf))}
      currencyCode={currencyCode}
      orientation="landscape"
      cannotPrint={printStanding(report.data, report.error !== null)}
    >
      <LoadedContent message={failure} query={report}>
        {table}
      </LoadedContent>
    </PrintedReport>
  );
}
