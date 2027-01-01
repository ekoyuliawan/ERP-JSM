import { getRouteApi } from '@tanstack/react-router';
import { Alert } from 'antd';

import { BalanceStatus } from '../components/BalanceStatus';
import { ReportRangeFilter } from '../components/DateFilter';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { PrintLink } from '../components/PrintLink';
import { ReportNotice } from '../components/ReportNotice';
import { ReportPage } from '../components/ReportPage';
import { ReportSheet } from '../components/ReportSheet';
import { RequirePermission } from '../components/RequirePermission';
import { isBalanced, TrialBalanceTable } from '../components/TrialBalanceTable';
import { useTrialBalance } from '../hooks/useReports';
import { exportTrialBalance } from '../hooks/useReportExports';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDateRange } from '../lib/dates';
import { messages } from '../lib/messages';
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
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const range = reportRange(search, new Date());
  const rangeValid = isRangeValid(range);
  const report = useTrialBalance(range, rangeValid);
  const printable = rangeValid && report.data !== undefined;

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  const setRange = (change: Partial<TrialBalanceSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const data = rangeValid ? report.data : undefined;

  const period = formatDateRange(range.date_from, range.date_to);
  return (
    <ReportPage
      title={text.trialBalanceTitle}
      subtitle={data === undefined ? period : text.subtitle(period, data.currency.code)}
      actions={
        <>
          <ExcelExportButton download={() => exportTrialBalance(range)} disabled={!printable} />
          <PrintLink to="/print/finance/trial-balance" search={search} disabled={!printable} />
        </>
      }
      filters={
        <>
          <ReportRangeFilter idPrefix="trial-balance" range={range} onChange={setRange} />
          {data !== undefined && data.rows.length > 0 && (
            <BalanceStatus balanced={isBalanced(data.totals)} />
          )}
        </>
      }
      note={text.cumulativeNote}
    >
      {rangeValid ? (
        <LoadedContent fill message={text.loadFailed} query={report}>
          {(loading) => (
            // With no rows, their Total still stands at the end of the window.
            <ReportSheet label={text.trialBalanceTitle} footAtEnd={data?.rows.length === 0}>
              <TrialBalanceTable data={data} loading={loading} ledger={range} />
            </ReportSheet>
          )}
        </LoadedContent>
      ) : (
        <ReportNotice>
          <Alert type="warning" showIcon title={text.invalidRange} />
        </ReportNotice>
      )}
    </ReportPage>
  );
}
