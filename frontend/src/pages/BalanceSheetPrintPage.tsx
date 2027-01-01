import { getRouteApi } from '@tanstack/react-router';

import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { PrintedReport } from '../components/PrintedReport';
import { RequirePermission } from '../components/RequirePermission';
import { StatementTable } from '../components/StatementTable';
import { useBalanceSheet } from '../hooks/useReports';
import {
  AccountMappingMissingError,
  PermissionDeniedError,
  ReceivableSubledgerMismatchError,
  ServerValidationError,
} from '../lib/api/errors';
import { formatDate, formatLongDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { receivableMismatchMessage } from '../lib/receivableMismatch';
import { balanceSheetQuery } from '../lib/reportSearch';
import { printStanding } from '../lib/printStanding';
import { asSentence } from '../lib/serverErrors';

const text = messages.reports;
const route = getRouteApi('/print/finance/balance-sheet');

export function BalanceSheetPrintPage() {
  return (
    <RequirePermission permission="financial_report.read">
      <BalanceSheetPrint />
    </RequirePermission>
  );
}

/** Why the report cannot be printed, as the User can act on it. */
function failure(error: Error): string {
  if (error instanceof AccountMappingMissingError) {
    return text.retainedEarningsUnmapped;
  }
  if (error instanceof ReceivableSubledgerMismatchError) {
    return receivableMismatchMessage(error.mismatch);
  }
  if (error instanceof ServerValidationError) {
    return asSentence(error.fields.map((f) => f.message).join('; '));
  }
  return text.loadFailed;
}

function BalanceSheetPrint() {
  const query = balanceSheetQuery(route.useSearch(), new Date());
  const report = useBalanceSheet(query);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const data = report.data;
  return (
    <PrintedReport
      title={text.balanceSheetTitle}
      period={text.printAsOf(formatLongDate(query.as_of))}
      currencyCode={data?.currency.code}
      orientation="portrait"
      cannotPrint={printStanding(data, report.error !== null)}
    >
      <LoadedContent message={failure} query={report}>
        {(loading) => (
          <StatementTable
            title={text.balanceSheetTitle}
            printed
            rows={data?.rows}
            minorUnit={data?.currency.minor_unit ?? 0}
            amountTitle={formatDate(data?.as_of ?? query.as_of)}
            comparativeTitle={
              data?.comparative_as_of == null ? undefined : formatDate(data.comparative_as_of)
            }
            loading={loading}
          />
        )}
      </LoadedContent>
    </PrintedReport>
  );
}
