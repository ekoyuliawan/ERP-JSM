import { getRouteApi } from '@tanstack/react-router';
import { Alert, Card, Checkbox, Form, Input, Flex, theme } from 'antd';

import { AccountMappingsLink } from '../components/AccountMappingsLink';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { PrintLink } from '../components/PrintLink';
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
  // Books that disagree take the figures already loaded off the page too.
  const data = report.error instanceof ReceivableSubledgerMismatchError ? undefined : report.data;
  // A date outside every Fiscal Year is refused on the date field.
  const asOfError =
    report.error instanceof ServerValidationError
      ? report.error.fields.find((f) => f.field === 'as_of')?.message
      : undefined;
  const ledgerReadable = me.data !== undefined && can(me.data, 'journal_entry.read');

  return (
    <Card
      title={
        <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.balanceSheetTitle}</h1>
      }
      extra={
        <Flex align="center" gap="small">
          <ExcelExportButton
            download={() => exportBalanceSheet(query)}
            disabled={data === undefined}
          />
          <PrintLink
            to="/print/finance/balance-sheet"
            search={search}
            disabled={data === undefined}
          />
        </Flex>
      }
    >
      <Form layout="inline" style={{ marginBottom: token.marginMD, rowGap: token.marginSM }}>
        <Form.Item
          label={text.asOfLabel}
          htmlFor="balance-sheet-as-of"
          validateStatus={asOfError === undefined ? '' : 'error'}
          help={asOfError}
        >
          <Input
            id="balance-sheet-as-of"
            aria-invalid={asOfError !== undefined}
            type="date"
            value={query.as_of}
            onChange={(event) => {
              refine({ as_of: event.target.value });
            }}
          />
        </Form.Item>
        <Form.Item>
          <Checkbox
            checked={search.compare}
            onChange={(event) => {
              refine({ compare: event.target.checked });
            }}
          >
            {text.compareYearEndLabel}
          </Checkbox>
        </Form.Item>
      </Form>
      {report.error instanceof AccountMappingMissingError ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.retainedEarningsUnmapped}
          action={<AccountMappingsLink />}
        />
      ) : (
        report.isError &&
        asOfError === undefined && (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: token.marginMD }}
            title={
              report.error instanceof ReceivableSubledgerMismatchError
                ? receivableMismatchMessage(report.error.mismatch)
                : text.loadFailed
            }
          />
        )
      )}
      {data?.has_unmapped === true && (
        <UnmappedWarning message={text.balanceSheetUnmappedWarning} />
      )}
      <StatementTable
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
        loading={report.isFetching}
      />
    </Card>
  );
}
