import { getRouteApi } from '@tanstack/react-router';

import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { PrintedReport } from '../components/PrintedReport';
import { ReceivablesAgingTable } from '../components/ReceivablesAgingTable';
import { RequirePermission } from '../components/RequirePermission';
import { useReceivablesAging } from '../hooks/useReports';
import { PermissionDeniedError, ServerValidationError } from '../lib/api/errors';
import { formatLongDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { receivablesAgingPermissions } from '../lib/permissions';
import { receivablesAgingQuery } from '../lib/reportSearch';

const text = messages.receivablesAging;
const route = getRouteApi('/print/sales/receivables-aging');

export function ReceivablesAgingPrintPage() {
  return (
    <RequirePermission permission={receivablesAgingPermissions}>
      <ReceivablesAgingPrint />
    </RequirePermission>
  );
}

/** Why the report cannot be printed, as the User can act on it. */
function failure(error: Error): string {
  if (error instanceof ServerValidationError) {
    return error.fields.map((f) => f.message).join('; ');
  }
  return messages.reports.loadFailed;
}

function ReceivablesAgingPrint() {
  const query = receivablesAgingQuery(route.useSearch(), new Date());
  const report = useReceivablesAging(query);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  return (
    <PrintedReport
      title={text.title}
      period={messages.reports.printAsOf(formatLongDate(query.as_of))}
      currencyCode={report.data?.currency.code}
      orientation="landscape"
    >
      <LoadedContent message={failure} query={report}>
        {(loading) => <ReceivablesAgingTable printed data={report.data} loading={loading} />}
      </LoadedContent>
    </PrintedReport>
  );
}
