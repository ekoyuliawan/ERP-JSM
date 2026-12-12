import { PrinterOutlined } from '@ant-design/icons';
import { getRouteApi } from '@tanstack/react-router';
import { Alert, Card, Checkbox, Form, Input, Flex, Select, theme } from 'antd';

import { ButtonLink } from '../components/ButtonLink';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { StatementTable, UnmappedWarning } from '../components/StatementTable';
import { useMe } from '../hooks/useAuth';
import { exportProfitAndLoss } from '../hooks/useReportExports';
import { useGeneralLedgerOptions, useProfitAndLoss } from '../hooks/useReports';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatRange } from '../lib/dates';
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
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const options = useGeneralLedgerOptions();
  const range = fiscalYearToDate(search, new Date(), me.data?.fiscal_year_start_month ?? 1);
  const rangeValid = isRangeValid(range);
  const query = profitAndLossQuery(search, range);
  const report = useProfitAndLoss(query, rangeValid && me.data !== undefined);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  const refine = (change: Partial<ProfitAndLossSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const data = rangeValid ? report.data : undefined;
  const minorUnit = data?.currency.minor_unit ?? 0;
  const ledgerReadable = me.data !== undefined && can(me.data, 'journal_entry.read');
  return (
    <Card
      title={
        <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.profitAndLossTitle}</h1>
      }
      extra={
        <Flex align="center" gap="small">
          <ExcelExportButton
            download={() => exportProfitAndLoss(query)}
            disabled={data === undefined}
          />
          <ButtonLink
            to="/print/finance/profit-and-loss"
            search={search}
            target="_blank"
            icon={<PrinterOutlined aria-hidden />}
            disabled={data === undefined}
          >
            {text.print}
          </ButtonLink>
        </Flex>
      }
    >
      <Form layout="inline" style={{ marginBottom: token.marginMD, rowGap: token.marginSM }}>
        <Form.Item label={text.dateFromLabel} htmlFor="profit-and-loss-date-from">
          <Input
            id="profit-and-loss-date-from"
            type="date"
            value={range.date_from}
            onChange={(event) => {
              refine({ date_from: event.target.value });
            }}
          />
        </Form.Item>
        <Form.Item label={text.dateToLabel} htmlFor="profit-and-loss-date-to">
          <Input
            id="profit-and-loss-date-to"
            type="date"
            value={range.date_to}
            onChange={(event) => {
              refine({ date_to: event.target.value });
            }}
          />
        </Form.Item>
        <Form.Item label={text.costCenterLabel} htmlFor="profit-and-loss-cost-center">
          <Select
            id="profit-and-loss-cost-center"
            aria-label={text.costCenterLabel}
            style={{ minWidth: 220 }}
            allowClear
            placeholder={text.allCostCenters}
            loading={options.isPending}
            value={search.cost_center_id === '' ? null : search.cost_center_id}
            options={(options.data?.cost_centers ?? []).map((c) => ({
              value: c.id,
              label: text.refLabel(c.code, c.name),
            }))}
            onChange={(costCenterId: string | null | undefined) => {
              refine({ cost_center_id: costCenterId ?? '' });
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
            {text.compareLabel}
          </Checkbox>
        </Form.Item>
      </Form>
      {!rangeValid && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.invalidRange}
        />
      )}
      {report.isError && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.loadFailed}
        />
      )}
      {data?.has_unmapped === true && <UnmappedWarning message={text.unmappedWarning} />}
      <StatementTable
        rows={data?.rows ?? []}
        minorUnit={minorUnit}
        amountTitle={data === undefined ? '' : formatRange(data)}
        comparativeTitle={data?.comparative == null ? undefined : formatRange(data.comparative)}
        ledger={ledgerReadable ? { ...range, cost_center_id: search.cost_center_id } : undefined}
        loading={report.isFetching}
      />
    </Card>
  );
}
