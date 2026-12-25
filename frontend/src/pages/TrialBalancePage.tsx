import { getRouteApi } from '@tanstack/react-router';
import { Alert, theme } from 'antd';

import { BalanceStatus } from '../components/BalanceStatus';
import { ReportRangeFilter } from '../components/DateFilter';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { PrintLink } from '../components/PrintLink';
import { ReportPage } from '../components/ReportPage';
import { RequirePermission } from '../components/RequirePermission';
import { isBalanced, TrialBalanceTable } from '../components/TrialBalanceTable';
import { useTrialBalance } from '../hooks/useReports';
import { exportTrialBalance } from '../hooks/useReportExports';
import { PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { hasOwnData } from '../lib/queryState';
import { type TrialBalanceSearch, isRangeValid, reportRange } from '../lib/reportSearch';

const text = messages.reports;
const route = getRouteApi('/shell/finance/trial-balance');

export function TrialBalancePage() {
  return (
    <RequirePermission permission="journal_entry.read">
      <TrialBalanceContent />
    </RequirePermission>
  );
}

function TrialBalanceContent() {
  const { token } = theme.useToken();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const range = reportRange(search, new Date());
  const rangeValid = isRangeValid(range);
  const report = useTrialBalance(range, rangeValid);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  const setRange = (change: Partial<TrialBalanceSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const data = rangeValid ? report.data : undefined;

  return (
    <ReportPage
      title={text.trialBalanceTitle}
      actions={
        <>
          <ExcelExportButton download={() => exportTrialBalance(range)} disabled={!rangeValid} />
          <PrintLink to="/print/finance/trial-balance" search={search} disabled={!rangeValid} />
        </>
      }
      filters={
        <>
          <ReportRangeFilter idPrefix="trial-balance" range={range} onChange={setRange} />
          {data !== undefined && <BalanceStatus balanced={isBalanced(data.totals)} />}
        </>
      }
      note={text.cumulativeNote}
    >
      {rangeValid ? (
        <LoadedContent message={text.loadFailed} query={report}>
          <TrialBalanceTable data={data} loading={report.isFetching || !hasOwnData(report)} />
        </LoadedContent>
      ) : (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.invalidRange}
        />
      )}
    </ReportPage>
  );
}
