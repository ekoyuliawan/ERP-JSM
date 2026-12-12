import { Link, getRouteApi } from '@tanstack/react-router';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Form,
  Input,
  Select,
  Table,
  theme,
  type TableColumnsType,
} from 'antd';
import { useState } from 'react';

import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { useMe } from '../hooks/useAuth';
import { useGeneralLedgerOptions, useProfitAndLoss } from '../hooks/useReports';
import type { AccountRef, ProfitAndLoss, ProfitAndLossRow } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatStatementAmount } from '../lib/money';
import { can } from '../lib/permissions';
import {
  type ProfitAndLossSearch,
  type ReportRange,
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

/** A row of the statement table: a report row, or one Account inside it. */
interface StatementRow {
  key: string;
  kind: ProfitAndLossRow['kind'] | 'ACCOUNT';
  label: string;
  account?: AccountRef;
  amount: string;
  comparative: string | null;
  /** Whether the row holds Accounts that can be shown under it. */
  openable: boolean;
}

/** The report's rows, each opened one followed by its Accounts. */
function statementRows(report: ProfitAndLoss, opened: ReadonlySet<string>): StatementRow[] {
  return report.rows.flatMap((row) => {
    const reportRow: StatementRow = {
      key: row.code,
      kind: row.kind,
      label: row.label,
      amount: row.amount,
      comparative: row.comparative_amount,
      openable: row.accounts.length > 0,
    };
    if (!opened.has(row.code)) {
      return [reportRow];
    }
    return [
      reportRow,
      ...row.accounts.map(({ account, amount, comparative_amount }): StatementRow => ({
        key: `${row.code}/${account.id}`,
        kind: 'ACCOUNT',
        label: text.refLabel(account.code, account.name),
        account,
        amount,
        comparative: comparative_amount,
        openable: false,
      })),
    ];
  });
}

function rangeTitle({ date_from, date_to }: ReportRange): string {
  return `${formatDate(date_from)} – ${formatDate(date_to)}`;
}

function ProfitAndLossContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const options = useGeneralLedgerOptions();
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const range = fiscalYearToDate(search, new Date(), me.data?.fiscal_year_start_month ?? 1);
  const rangeValid = isRangeValid(range);
  const report = useProfitAndLoss(
    profitAndLossQuery(search, range),
    rangeValid && me.data !== undefined,
  );

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  const refine = (change: Partial<ProfitAndLossSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const toggle = (key: string) => {
    setOpened((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) {
        next.add(key);
      }
      return next;
    });
  };
  const data = rangeValid ? report.data : undefined;
  const minorUnit = data?.currency.minor_unit ?? 0;
  const ledgerReadable = me.data !== undefined && can(me.data, 'journal_entry.read');
  const strong = (row: StatementRow, content: string) =>
    row.kind === 'SUBTOTAL' ? <strong>{content}</strong> : content;

  const columns: TableColumnsType<StatementRow> = [
    {
      title: text.descriptionLabel,
      key: 'label',
      render: (_, row) => {
        if (row.account !== undefined) {
          // Indented under the Report Line it belongs to.
          return (
            <span style={{ paddingLeft: token.marginLG }}>
              {ledgerReadable ? (
                <Link
                  to="/finance/general-ledger"
                  search={{
                    account_id: row.account.id,
                    ...range,
                    cost_center_id: search.cost_center_id,
                    page: 1,
                  }}
                >
                  {row.label}
                </Link>
              ) : (
                row.label
              )}
            </span>
          );
        }
        if (row.openable) {
          return (
            <Button
              type="link"
              style={{ padding: 0 }}
              aria-expanded={opened.has(row.key)}
              onClick={() => {
                toggle(row.key);
              }}
            >
              {row.label}
            </Button>
          );
        }
        return strong(row, row.label);
      },
    },
    {
      title: data === undefined ? '' : rangeTitle(data),
      key: 'amount',
      align: 'right',
      render: (_, row) => strong(row, formatStatementAmount(row.amount, minorUnit)),
    },
  ];
  if (data?.comparative != null) {
    columns.push({
      title: rangeTitle(data.comparative),
      key: 'comparative',
      align: 'right',
      render: (_, row) =>
        row.comparative === null
          ? ''
          : strong(row, formatStatementAmount(row.comparative, minorUnit)),
    });
  }

  return (
    <Card
      title={
        <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.profitAndLossTitle}</h1>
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
      {data?.has_unmapped === true && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.unmappedWarning}
          action={
            <Link to="/finance/accounts" search={{ unmapped: true }}>
              {text.unmappedLink}
            </Link>
          }
        />
      )}
      <Table<StatementRow>
        rowKey="key"
        columns={columns}
        dataSource={data === undefined ? [] : statementRows(data, opened)}
        loading={report.isFetching}
        pagination={false}
      />
    </Card>
  );
}
