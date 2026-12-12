import { getRouteApi } from '@tanstack/react-router';
import { Alert, Card, Flex, Form, Input, Table, Tag, theme, type TableColumnsType } from 'antd';

import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { useTrialBalance } from '../hooks/useReports';
import { exportTrialBalance } from '../hooks/useReportExports';
import type { TrialBalance, TrialBalanceRow } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { formatAmount, isPositive, subtractAmounts } from '../lib/money';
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

type Amounts = TrialBalance['totals'];
type AmountKey = keyof Amounts;

/** Each pair of columns, Debit first, under the heading it belongs to. */
const columnPairs: { title: string; debit: AmountKey; credit: AmountKey }[] = [
  { title: text.openingGroup, debit: 'opening_debit', credit: 'opening_credit' },
  { title: text.movementGroup, debit: 'debit', credit: 'credit' },
  { title: text.closingGroup, debit: 'closing_debit', credit: 'closing_credit' },
];

const amountKeys = columnPairs.flatMap(({ debit, credit }) => [debit, credit]);

function isBalanced(totals: Amounts): boolean {
  return columnPairs.every(
    ({ debit, credit }) => subtractAmounts(totals[debit], totals[credit]) === '0',
  );
}

function columns(minorUnit: number): TableColumnsType<TrialBalanceRow> {
  // A zero sits blank, so each balance stands out in the column of its side.
  const amount = (key: AmountKey) => (_: unknown, row: TrialBalanceRow) =>
    isPositive(row[key]) ? formatAmount(row[key], minorUnit) : '';
  return [
    {
      title: text.accountLabel,
      key: 'account',
      render: (_, { account }) => text.refLabel(account.code, account.name),
    },
    ...columnPairs.map(({ title, debit, credit }) => ({
      title,
      key: title,
      children: [
        { title: text.debit, key: debit, align: 'right' as const, render: amount(debit) },
        { title: text.credit, key: credit, align: 'right' as const, render: amount(credit) },
      ],
    })),
  ];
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

  const setDate = (bound: keyof TrialBalanceSearch, value: string) => {
    void navigate({ search: (prev) => ({ ...prev, [bound]: value }) });
  };
  const data = rangeValid ? report.data : undefined;
  const minorUnit = data?.currency.minor_unit ?? 0;

  return (
    <Card
      title={
        <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.trialBalanceTitle}</h1>
      }
      extra={
        <Flex align="center" gap="small">
          {data !== undefined &&
            (isBalanced(data.totals) ? (
              <Tag color="success">{text.balanced}</Tag>
            ) : (
              <Tag color="error">{text.unbalanced}</Tag>
            ))}
          <ExcelExportButton download={() => exportTrialBalance(range)} disabled={!rangeValid} />
        </Flex>
      }
    >
      <Form layout="inline" style={{ marginBottom: token.marginMD }}>
        <Form.Item label={text.dateFromLabel} htmlFor="trial-balance-date-from">
          <Input
            id="trial-balance-date-from"
            type="date"
            value={range.date_from}
            onChange={(event) => {
              setDate('date_from', event.target.value);
            }}
          />
        </Form.Item>
        <Form.Item label={text.dateToLabel} htmlFor="trial-balance-date-to">
          <Input
            id="trial-balance-date-to"
            type="date"
            value={range.date_to}
            onChange={(event) => {
              setDate('date_to', event.target.value);
            }}
          />
        </Form.Item>
      </Form>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: token.marginMD }}
        title={text.cumulativeNote}
      />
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
      <Table<TrialBalanceRow>
        rowKey={(row) => row.account.id}
        bordered
        columns={columns(minorUnit)}
        dataSource={data?.rows}
        loading={report.isFetching}
        locale={{ emptyText: text.trialBalanceEmpty }}
        pagination={false}
        summary={() =>
          data !== undefined && (
            <Table.Summary.Row aria-label={text.totalLabel}>
              <Table.Summary.Cell index={0}>
                <strong>{text.totalLabel}</strong>
              </Table.Summary.Cell>
              {amountKeys.map((key, i) => (
                <Table.Summary.Cell key={key} index={i + 1} align="right">
                  <strong>{formatAmount(data.totals[key], minorUnit)}</strong>
                </Table.Summary.Cell>
              ))}
            </Table.Summary.Row>
          )
        }
      />
    </Card>
  );
}
