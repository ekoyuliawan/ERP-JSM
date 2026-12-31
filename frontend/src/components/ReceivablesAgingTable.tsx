import type { ReceivablesAging } from '../lib/api/client';
import { messages } from '../lib/messages';
import { type AgingFigures, AgingTable, type AgingText } from './AgingTable';

const source = messages.receivablesAging;

const text: AgingText = {
  ...source,
  partyColumn: source.customerOrInvoiceLabel,
  dateColumn: source.invoiceDateLabel,
  partyTotal: source.customerTotal,
};

function figuresOf(report: ReceivablesAging): AgingFigures {
  return {
    minorUnit: report.currency.minor_unit,
    parties: report.customers.map(({ customer, invoices, buckets, credit, balance }) => ({
      id: customer.id,
      code: customer.code,
      name: customer.name,
      lines: invoices.map((invoice) => ({
        id: invoice.id,
        kind: invoice.kind,
        label: invoice.number,
        // The number of an old invoice is free text.
        freeText: invoice.kind === 'OPENING_RECEIVABLE',
        date: invoice.invoice_date,
        dueDate: invoice.due_date,
        daysOverdue: invoice.days_overdue,
        bucket: invoice.bucket,
        outstanding: invoice.outstanding,
      })),
      credit,
      buckets,
      balance,
    })),
    totals: report.totals,
  };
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
  return (
    <AgingTable
      text={text}
      figures={data === undefined ? undefined : figuresOf(data)}
      loading={loading}
      printed={printed}
    />
  );
}
