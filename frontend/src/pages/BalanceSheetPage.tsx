import { getRouteApi } from '@tanstack/react-router';
import { Alert, theme } from 'antd';

import { AccountMappingsLink } from '../components/AccountMappingsLink';
import { DateFilter } from '../components/DateFilter';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { FilterToggle } from '../components/FilterToggle';
import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { PrintLink } from '../components/PrintLink';
import { ReportPage } from '../components/ReportPage';
import { RequirePermission } from '../components/RequirePermission';
import { StatementTable, UnmappedWarning } from '../components/StatementTable';
import { useMe } from '../hooks/useAuth';
import { exportBalanceSheet } from '../hooks/useReportExports';
import { useBalanceSheet } from '../hooks/useReports';
import {
  AccountMappingMissingError,
  PermissionDeniedError,
  ReceivableSubledgerMismatchError,
  ServerValidationError,
} from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { receivableMismatchMessage } from '../lib/receivableMismatch';
import { type BalanceSheetSearch, balanceSheetQuery } from '../lib/reportSearch';

const text = messages.reports;
const route = getRouteApi('/shell/finance/balance-sheet');

export function BalanceSheetPage() {
  return (
    <RequirePermission permission="financial_report.read">
      <BalanceSheetContent />
    </RequirePermission>
  );
}

function BalanceSheetContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const query = balanceSheetQuery(search, new Date());
  const report = useBalanceSheet(query);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  const refine = (change: Partial<BalanceSheetSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const data = report.data;
  // A date outside every Fiscal Year is refused on the date field.
  const asOfError =
    report.error instanceof ServerValidationError
      ? report.error.fields.find((f) => f.field === 'as_of')?.message
      : undefined;
  const ledgerReadable = me.data !== undefined && can(me.data, 'journal_entry.read');

  const table = (
    <LoadedContent
      message={(failure) =>
        failure instanceof ReceivableSubledgerMismatchError
          ? receivableMismatchMessage(failure.mismatch)
          : text.loadFailed
      }
      query={report}
    >
      {(loading) => (
        <>
          {data?.has_unmapped === true && (
            <UnmappedWarning message={text.balanceSheetUnmappedWarning} />
          )}
          <StatementTable
            title={text.balanceSheetTitle}
            rows={data?.rows ?? []}
            minorUnit={data?.currency.minor_unit ?? 0}
            amountTitle={data === undefined ? '' : formatDate(data.as_of)}
            comparativeTitle={
              data?.comparative_as_of == null ? undefined : formatDate(data.comparative_as_of)
            }
            ledger={
              data !== undefined && ledgerReadable
                ? { date_from: data.fiscal_year_start, date_to: data.as_of }
                : undefined
            }
            loading={loading}
          />
        </>
      )}
    </LoadedContent>
  );

  return (
    <ReportPage
      title={text.balanceSheetTitle}
      actions={
        <>
          <ExcelExportButton
            download={() => exportBalanceSheet(query)}
            disabled={data === undefined}
          />
          <PrintLink
            to="/print/finance/balance-sheet"
            search={search}
            disabled={data === undefined}
          />
        </>
      }
      filters={
        <>
          <DateFilter
            id="balance-sheet-as-of"
            label={text.asOfLabel}
            value={query.as_of}
            {...(asOfError === undefined ? {} : { error: asOfError })}
            onChange={(date) => {
              refine({ as_of: date });
            }}
          />
          <FilterToggle
            label={text.compareYearEndLabel}
            checked={search.compare}
            onChange={(compare) => {
              refine({ compare });
            }}
          />
        </>
      }
    >
      {report.error instanceof AccountMappingMissingError ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.retainedEarningsUnmapped}
          action={<AccountMappingsLink />}
        />
      ) : (
        // A refused date is said on its field, and leaves nothing to show.
        asOfError === undefined && table
      )}
    </ReportPage>
  );
}
