import { getRouteApi } from '@tanstack/react-router';
import { Alert } from 'antd';

import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { PrintedReport } from '../components/PrintedReport';
import { RequirePermission } from '../components/RequirePermission';
import { StatementTable } from '../components/StatementTable';
import { useMe } from '../hooks/useAuth';
import { useCashFlow } from '../hooks/useReports';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatLongRange, formatRange } from '../lib/dates';
import { messages } from '../lib/messages';
import { cashFlowQuery, fiscalYearToDate, isRangeValid } from '../lib/reportSearch';
import { printStanding } from '../lib/printStanding';

const text = messages.reports;
const route = getRouteApi('/print/finance/cash-flow');

export function CashFlowPrintPage() {
  return (
    <RequirePermission permission="financial_report.read">
      <CashFlowPrint />
    </RequirePermission>
  );
}

function CashFlowPrint() {
  const me = useMe();
  const search = route.useSearch();
  const range = fiscalYearToDate(search, new Date(), me.data?.fiscal_year_start_month ?? 1);
  const rangeValid = isRangeValid(range);
  const report = useCashFlow(cashFlowQuery(search, range), rangeValid && me.data !== undefined);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const data = rangeValid ? report.data : undefined;
  return (
    <PrintedReport
      title={text.cashFlowTitle}
      period={formatLongRange(range)}
      currencyCode={data?.currency.code}
      orientation="portrait"
      cannotPrint={printStanding(data, !rangeValid || report.error !== null)}
    >
      {rangeValid ? (
        <LoadedContent message={text.loadFailed} query={report}>
          {(loading) => (
            <StatementTable
              title={text.cashFlowTitle}
              printed
              rows={data?.rows}
              minorUnit={data?.currency.minor_unit ?? 0}
              amountTitle={formatRange(data ?? range)}
              comparativeTitle={
                data?.comparative == null ? undefined : formatRange(data.comparative)
              }
              loading={loading}
            />
          )}
        </LoadedContent>
      ) : (
        <Alert type="warning" showIcon title={text.invalidRange} />
      )}
    </PrintedReport>
  );
}
