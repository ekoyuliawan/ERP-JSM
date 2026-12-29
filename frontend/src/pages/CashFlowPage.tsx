import { getRouteApi } from '@tanstack/react-router';
import { Alert } from 'antd';

import { ReportRangeFilter } from '../components/DateFilter';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { CompareFilter } from '../components/CompareFilter';
import { FilterToggle } from '../components/FilterToggle';
import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { PrintLink } from '../components/PrintLink';
import { ReportNotice } from '../components/ReportNotice';
import { ReportPage } from '../components/ReportPage';
import { RequirePermission } from '../components/RequirePermission';
import { StatementSheet } from '../components/StatementSheet';
import { useAccountLines } from '../hooks/useAccountLines';
import { useMe } from '../hooks/useAuth';
import { exportCashFlow } from '../hooks/useReportExports';
import { useCashFlow } from '../hooks/useReports';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDateRange, formatRange } from '../lib/dates';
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
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const range = fiscalYearToDate(search, new Date(), me.data?.fiscal_year_start_month ?? 1);
  const rangeValid = isRangeValid(range);
  const query = cashFlowQuery(search, range);
  const report = useCashFlow(query, rangeValid && me.data !== undefined);
  const [accountsShown, showAccounts] = useAccountLines('cash-flow');

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  const refine = (change: Partial<CashFlowSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const data = rangeValid ? report.data : undefined;
  const ledgerReadable = me.data !== undefined && can(me.data, 'journal_entry.read');
  const period = formatDateRange((data ?? range).date_from, (data ?? range).date_to);
  return (
    <ReportPage
      title={text.cashFlowTitle}
      subtitle={data === undefined ? period : text.subtitle(period, data.currency.code)}
      choices={[
        search.compare
          ? messages.documentList.filterValue(text.compareLabel, text.lastYearRange)
          : undefined,
        accountsShown ? undefined : text.accountsHidden,
      ]}
      actions={
        <>
          <ExcelExportButton download={() => exportCashFlow(query)} disabled={data === undefined} />
          <PrintLink to="/print/finance/cash-flow" search={search} disabled={data === undefined} />
        </>
      }
      filters={
        <>
          <ReportRangeFilter idPrefix="cash-flow" range={range} onChange={refine} />
          <CompareFilter
            id="cash-flow-compare"
            option={text.lastYearRange}
            checked={search.compare}
            onChange={(compare) => {
              refine({ compare });
            }}
          />
          <FilterToggle label={text.showAccounts} checked={accountsShown} onChange={showAccounts} />
        </>
      }
    >
      {rangeValid ? (
        <LoadedContent fill message={text.loadFailed} query={report}>
          {(loading) => (
            <>
              <StatementSheet
                unmapped={data?.has_unmapped === true ? text.cashFlowUnmappedWarning : undefined}
                accountsShown={accountsShown}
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
        <ReportNotice>
          <Alert type="warning" showIcon title={text.invalidRange} />
        </ReportNotice>
      )}
    </ReportPage>
  );
}
