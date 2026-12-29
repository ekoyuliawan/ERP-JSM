import { getRouteApi } from '@tanstack/react-router';
import { Alert } from 'antd';

import { CostCenterFilter } from '../components/CostCenterFilter';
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
import { exportProfitAndLoss } from '../hooks/useReportExports';
import { useGeneralLedgerOptions, useProfitAndLoss } from '../hooks/useReports';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDateRange, formatRange } from '../lib/dates';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import {
  type ProfitAndLossSearch,
  fiscalYearToDate,
  isRangeValid,
  profitAndLossQuery,
} from '../lib/reportSearch';

const text = messages.reports;
const route = getRouteApi('/shell/finance/profit-and-loss');

export function ProfitAndLossPage() {
  return (
    <RequirePermission permission="financial_report.read">
      <ProfitAndLossContent />
    </RequirePermission>
  );
}

function ProfitAndLossContent() {
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const options = useGeneralLedgerOptions();
  const range = fiscalYearToDate(search, new Date(), me.data?.fiscal_year_start_month ?? 1);
  const rangeValid = isRangeValid(range);
  const query = profitAndLossQuery(search, range);
  const report = useProfitAndLoss(query, rangeValid && me.data !== undefined);
  const [accountsShown, showAccounts] = useAccountLines('profit-and-loss');

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  const refine = (change: Partial<ProfitAndLossSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const data = rangeValid ? report.data : undefined;
  const minorUnit = data?.currency.minor_unit ?? 0;
  const ledgerReadable = me.data !== undefined && can(me.data, 'journal_entry.read');
  const period = formatDateRange((data ?? range).date_from, (data ?? range).date_to);
  const costCenter = options.data?.cost_centers.find(({ id }) => id === search.cost_center_id);
  const filterValue = messages.documentList.filterValue;
  return (
    <ReportPage
      title={text.profitAndLossTitle}
      subtitle={data === undefined ? period : text.subtitle(period, data.currency.code)}
      choices={[
        costCenter &&
          filterValue(text.costCenterLabel, text.refLabel(costCenter.code, costCenter.name)),
        search.compare ? filterValue(text.compareLabel, text.lastYearRange) : undefined,
        accountsShown ? undefined : text.accountsHidden,
      ]}
      actions={
        <>
          <ExcelExportButton
            download={() => exportProfitAndLoss(query)}
            disabled={data === undefined}
          />
          <PrintLink
            to="/print/finance/profit-and-loss"
            search={search}
            disabled={data === undefined}
          />
        </>
      }
      options={options}
      filters={
        <>
          <ReportRangeFilter idPrefix="profit-and-loss" range={range} onChange={refine} />
          <CompareFilter
            id="profit-and-loss-compare"
            option={text.lastYearRange}
            checked={search.compare}
            onChange={(compare) => {
              refine({ compare });
            }}
          />
          <CostCenterFilter
            id="profit-and-loss-cost-center"
            value={search.cost_center_id}
            choices={options.data?.cost_centers ?? []}
            loading={options.isPending}
            onChange={(costCenterId) => {
              refine({ cost_center_id: costCenterId });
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
                unmapped={data?.has_unmapped === true ? text.unmappedWarning : undefined}
                analysed
                accountsShown={accountsShown}
                title={text.profitAndLossTitle}
                rows={data?.rows}
                minorUnit={minorUnit}
                amountTitle={formatRange(data ?? range)}
                comparativeTitle={
                  data?.comparative == null ? undefined : formatRange(data.comparative)
                }
                ledger={
                  ledgerReadable ? { ...range, cost_center_id: search.cost_center_id } : undefined
                }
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
