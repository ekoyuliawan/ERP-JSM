import { getRouteApi } from '@tanstack/react-router';
import { Alert } from 'antd';

import { AccountMappingsLink } from '../components/AccountMappingsLink';
import { DateFilter } from '../components/DateFilter';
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
import { exportBalanceSheet } from '../hooks/useReportExports';
import { useBalanceSheet } from '../hooks/useReports';
import { usePageHelp } from '../hooks/useScreenShortcuts';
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
import { asSentence } from '../lib/serverErrors';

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
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const query = balanceSheetQuery(search, new Date());
  const report = useBalanceSheet(query);
  const [accountsShown, showAccounts] = useAccountLines('balance-sheet');
  usePageHelp(messages.help.balanceSheet);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  const refine = (change: Partial<BalanceSheetSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const data = report.data;
  // A date outside every Fiscal Year is refused on the date field.
  const refusedAsOf =
    report.error instanceof ServerValidationError
      ? report.error.fields.find((f) => f.field === 'as_of')?.message
      : undefined;
  const asOfError = refusedAsOf === undefined ? undefined : asSentence(refusedAsOf);
  const ledgerReadable = me.data !== undefined && can(me.data, 'journal_entry.read');

  const table = (
    <LoadedContent
      fill
      message={(failure) =>
        failure instanceof ReceivableSubledgerMismatchError
          ? receivableMismatchMessage(failure.mismatch)
          : text.loadFailed
      }
      query={report}
    >
      {(loading) => (
        <>
          <StatementSheet
            unmapped={data?.has_unmapped === true ? text.balanceSheetUnmappedWarning : undefined}
            accountsShown={accountsShown}
            title={text.balanceSheetTitle}
            rows={data?.rows}
            minorUnit={data?.currency.minor_unit ?? 0}
            amountTitle={formatDate(data?.as_of ?? query.as_of)}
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

  const period = text.printAsOf(formatDate(data?.as_of ?? query.as_of));
  return (
    <ReportPage
      title={text.balanceSheetTitle}
      subtitle={data === undefined ? period : text.subtitle(period, data.currency.code)}
      choices={[
        search.compare
          ? messages.documentList.filterValue(text.compareLabel, text.previousYearEnd)
          : undefined,
        accountsShown ? undefined : text.accountsHidden,
      ]}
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
          <CompareFilter
            id="balance-sheet-compare"
            option={text.previousYearEnd}
            checked={search.compare}
            onChange={(compare) => {
              refine({ compare });
            }}
          />
          <FilterToggle label={text.showAccounts} checked={accountsShown} onChange={showAccounts} />
        </>
      }
    >
      {report.error instanceof AccountMappingMissingError ? (
        <ReportNotice>
          <Alert
            type="warning"
            showIcon
            title={text.retainedEarningsUnmapped}
            action={<AccountMappingsLink />}
          />
        </ReportNotice>
      ) : (
        // A refused date is said on its field, and leaves nothing to show.
        asOfError === undefined && table
      )}
    </ReportPage>
  );
}
