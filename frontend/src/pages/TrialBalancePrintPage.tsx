import { getRouteApi } from '@tanstack/react-router';
import { Alert } from 'antd';

import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { PrintedReport } from '../components/PrintedReport';
import { RequirePermission } from '../components/RequirePermission';
import { TrialBalanceTable } from '../components/TrialBalanceTable';
import { useTrialBalance } from '../hooks/useReports';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatLongRange } from '../lib/dates';
import { messages } from '../lib/messages';
import { isRangeValid, reportRange } from '../lib/reportSearch';
import { printStanding } from '../lib/printStanding';

const text = messages.reports;
const route = getRouteApi('/print/finance/trial-balance');

export function TrialBalancePrintPage() {
  return (
    <RequirePermission permission="journal_entry.read">
      <TrialBalancePrint />
    </RequirePermission>
  );
}

function TrialBalancePrint() {
  const range = reportRange(route.useSearch(), new Date());
  const rangeValid = isRangeValid(range);
  const report = useTrialBalance(range, rangeValid);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  return (
    <PrintedReport
      title={text.trialBalanceTitle}
      period={formatLongRange(range)}
      currencyCode={rangeValid ? report.data?.currency.code : undefined}
      orientation="landscape"
      cannotPrint={printStanding(report.data, !rangeValid || report.error !== null)}
    >
      {rangeValid ? (
        <LoadedContent message={text.loadFailed} query={report}>
          {(loading) => <TrialBalanceTable printed data={report.data} loading={loading} />}
        </LoadedContent>
      ) : (
        <Alert type="warning" showIcon title={text.invalidRange} />
      )}
    </PrintedReport>
  );
}
