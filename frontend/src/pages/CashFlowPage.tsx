import { getRouteApi } from '@tanstack/react-router';
import { Alert, theme } from 'antd';

import { ReportRangeFilter } from '../components/DateFilter';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { FilterToggle } from '../components/FilterToggle';
import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { PrintLink } from '../components/PrintLink';
import { ReportPage } from '../components/ReportPage';
import { RequirePermission } from '../components/RequirePermission';
import { StatementTable, UnmappedWarning } from '../components/StatementTable';
import { useMe } from '../hooks/useAuth';
import { exportCashFlow } from '../hooks/useReportExports';
import { useCashFlow } from '../hooks/useReports';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatRange } from '../lib/dates';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import {
  type CashFlowSearch,
  cashFlowQuery,
  fiscalYearToDate,
  isRangeValid,
} from '../lib/reportSearch';

const text = messages.reports;
const route = getRouteApi('/shell/finance/cash-flow');

export function CashFlowPage() {
  return (
    <RequirePermission permission="financial_report.read">
      <CashFlowContent />
    </RequirePermission>
  );
}

function CashFlowContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const range = fiscalYearToDate(search, new Date(), me.data?.fiscal_year_start_month ?? 1);
  const rangeValid = isRangeValid(range);
  const query = cashFlowQuery(search, range);
  const report = useCashFlow(query, rangeValid && me.data !== undefined);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  const refine = (change: Partial<CashFlowSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const data = rangeValid ? report.data : undefined;
  const ledgerReadable = me.data !== undefined && can(me.data, 'journal_entry.read');
  return (
    <ReportPage
      title={text.cashFlowTitle}
      actions={
        <>
          <ExcelExportButton download={() => exportCashFlow(query)} disabled={data === undefined} />
          <PrintLink to="/print/finance/cash-flow" search={search} disabled={data === undefined} />
        </>
      }
      filters={
        <>
          <ReportRangeFilter idPrefix="cash-flow" range={range} onChange={refine} />
          <FilterToggle
            label={text.compareLabel}
            checked={search.compare}
            onChange={(compare) => {
              refine({ compare });
            }}
          />
        </>
      }
    >
      {rangeValid ? (
        <LoadedContent message={text.loadFailed} query={report}>
          {(loading) => (
            <>
              {data?.has_unmapped === true && (
                <UnmappedWarning message={text.cashFlowUnmappedWarning} />
              )}
              <StatementTable
                title={text.cashFlowTitle}
                rows={data?.rows}
                minorUnit={data?.currency.minor_unit ?? 0}
                amountTitle={formatRange(data ?? range)}
                comparativeTitle={
                  data?.comparative == null ? undefined : formatRange(data.comparative)
                }
                ledger={ledgerReadable ? range : undefined}
                loading={loading}
              />
            </>
          )}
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
