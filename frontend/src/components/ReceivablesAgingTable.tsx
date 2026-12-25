import { Table, type TableColumnsType } from 'antd';

import type { AgingAmounts, AgingInvoice, ReceivablesAging } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatStatementAmount, subtractAmounts } from '../lib/money';
import { wholeClass } from './pageTable';
import { ReportName, ReportTable } from './ReportTable';

const text = messages.receivablesAging;

/** The age groups in the order of their columns. */
const bucketColumns: {
  key: keyof Omit<AgingAmounts, 'total'>;
  bucket: AgingInvoice['bucket'];
  title: string;
}[] = [
  { key: 'current', bucket: 'CURRENT', title: text.current },
  { key: 'days_1_30', bucket: 'DAYS_1_30', title: text.days1To30 },
  { key: 'days_31_60', bucket: 'DAYS_31_60', title: text.days31To60 },
  { key: 'days_61_90', bucket: 'DAYS_61_90', title: text.days61To90 },
  { key: 'over_90', bucket: 'OVER_90', title: text.over90 },
];

/** One line of the table: a Customer's heading, an open invoice, a credit deduction, or a Customer's total. */
type AgingRow =
  | { key: string; kind: 'customer'; label: string }
  | { key: string; kind: 'invoice'; invoice: AgingInvoice }
  | { key: string; kind: 'credit'; amount: string }
  | { key: string; kind: 'total'; label: string; buckets: AgingAmounts; balance: string };

/** The Kredit Pelanggan row shows what is deducted, so it reads as a negative amount. */
function creditRow(key: string, credit: string): AgingRow[] {
  return credit === '0' ? [] : [{ key, kind: 'credit', amount: subtractAmounts('0', credit) }];
}

function rowsOf(report: ReceivablesAging): AgingRow[] {
  return report.customers.flatMap(
    ({ customer, invoices, buckets, credit, balance }): AgingRow[] => [
      {
        key: `${customer.id}:customer`,
        kind: 'customer',
        label: messages.reports.refLabel(customer.code, customer.name),
      },
      ...invoices.map((invoice): AgingRow => ({
        key: `${customer.id}:${invoice.id}`,
        kind: 'invoice',
        invoice,
      })),
      ...creditRow(`${customer.id}:credit`, credit),
      {
        key: `${customer.id}:total`,
        kind: 'total',
        label: text.customerTotal(customer.code),
        buckets,
        balance,
      },
    ],
  );
}

const columnCount = bucketColumns.length + 5;

function columns(minorUnit: number): TableColumnsType<AgingRow> {
  const money = (amount: string) => formatStatementAmount(amount, minorUnit);
  // A Customer's heading runs across the table; the other columns of its row give way.
  const cell = (row: AgingRow) => ({ colSpan: row.kind === 'customer' ? 0 : 1 });
  const figure = (render: (row: AgingRow) => string) => (_: unknown, row: AgingRow) => render(row);
  const date = (render: (invoice: AgingInvoice) => string) => (_: unknown, row: AgingRow) =>
    row.kind === 'invoice' ? <span className={wholeClass}>{render(row.invoice)}</span> : '';
  return [
    {
      title: text.customerOrInvoiceLabel,
      key: 'label',
      onCell: (row) => ({ colSpan: row.kind === 'customer' ? columnCount : 1 }),
      render: (_, row) => {
        switch (row.kind) {
          case 'customer':
            return (
              <ReportName>
                <strong>{row.label}</strong>
              </ReportName>
            );
          case 'invoice':
            return row.invoice.number;
          case 'credit':
            return text.creditLabel;
          case 'total':
            return <strong>{row.label}</strong>;
        }
      },
    },
    {
      title: text.invoiceDateLabel,
      key: 'invoice-date',
      onCell: cell,
      render: date((invoice) => formatDate(invoice.invoice_date)),
    },
    {
      title: text.dueDateLabel,
      key: 'due-date',
      onCell: cell,
      render: date((invoice) => formatDate(invoice.due_date)),
    },
    {
      title: text.daysOverdueLabel,
      key: 'days-overdue',
      align: 'right',
      onCell: cell,
      render: figure((row) => (row.kind === 'invoice' ? String(row.invoice.days_overdue) : '')),
    },
    ...bucketColumns.map(({ key, bucket, title }) => ({
      title,
      key,
      align: 'right' as const,
      onCell: cell,
      render: figure((row) => {
        if (row.kind === 'invoice') {
          return row.invoice.bucket === bucket ? money(row.invoice.outstanding) : '';
        }
        return row.kind === 'total' ? money(row.buckets[key]) : '';
      }),
    })),
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      onCell: cell,
      render: (_, row) => {
        switch (row.kind) {
          case 'invoice':
            return money(row.invoice.outstanding);
          case 'credit':
            return money(row.amount);
          case 'total':
            return <strong>{money(row.balance)}</strong>;
          case 'customer':
            return '';
        }
      },
    },
  ];
}

interface ReceivablesAgingTableProps {
  /** Undefined while there is no report to show. */
  data: ReceivablesAging | undefined;
  loading: boolean;
  printed?: boolean;
}

/**
 * Umur Piutang: each Customer's open invoices by age, its Kredit Pelanggan as a deduction, and the
 * Customer's total, then the total of every Customer, which is the balance of Piutang Usaha.
 */
export function ReceivablesAgingTable({ data, loading, printed }: ReceivablesAgingTableProps) {
  const minorUnit = data?.currency.minor_unit ?? 0;
  const money = (amount: string) => formatStatementAmount(amount, minorUnit);
  return (
    <ReportTable<AgingRow>
      label={text.title}
      printed={printed}
      rowKey="key"
      paper={{ bordered: true, size: 'small' }}
      columns={columns(minorUnit)}
      dataSource={data === undefined ? undefined : rowsOf(data)}
      loading={loading}
      locale={{ emptyText: text.empty }}
      summary={() => {
        if (data === undefined || data.customers.length === 0) {
          return null;
        }
        const { buckets, credit, balance } = data.totals;
        // Every column has a cell of its own, as in the rows above.
        const blanks = (from: number, count: number) =>
          Array.from({ length: count }, (_, i) => (
            <Table.Summary.Cell key={from + i} index={from + i} />
          ));
        return (
          <>
            {credit !== '0' && (
              <Table.Summary.Row>
                <Table.Summary.Cell index={0}>{text.creditLabel}</Table.Summary.Cell>
                {blanks(1, columnCount - 2)}
                <Table.Summary.Cell index={columnCount - 1} align="right">
                  {money(subtractAmounts('0', credit))}
                </Table.Summary.Cell>
              </Table.Summary.Row>
            )}
            <Table.Summary.Row aria-label={messages.reports.totalLabel}>
              <Table.Summary.Cell index={0}>
                <strong>{messages.reports.totalLabel}</strong>
              </Table.Summary.Cell>
              {blanks(1, 3)}
              {bucketColumns.map(({ key }, i) => (
                <Table.Summary.Cell key={key} index={i + 4} align="right">
                  <strong>{money(buckets[key])}</strong>
                </Table.Summary.Cell>
              ))}
              <Table.Summary.Cell index={columnCount - 1} align="right">
                <strong>{money(balance)}</strong>
              </Table.Summary.Cell>
            </Table.Summary.Row>
          </>
        );
      }}
    />
  );
}
