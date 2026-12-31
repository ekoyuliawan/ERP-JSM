import type { PayablesAging } from '../lib/api/client';
import { messages } from '../lib/messages';
import { type AgingFigures, AgingTable, type AgingText } from './AgingTable';

const source = messages.payablesAging;

const text: AgingText = {
  ...source,
  partyColumn: source.vendorOrBillLabel,
  dateColumn: source.billDateLabel,
  partyTotal: source.vendorTotal,
};

/** A bill is named as Pembayaran Vendor names it, with the number the Vendor gave it beside. */
function billLabel(bill: PayablesAging['vendors'][number]['bills'][number]): string {
  return bill.kind === 'OPENING_PAYABLE'
    ? messages.vendorPayments.oldBillName(bill.vendor_bill_number, bill.number)
    : messages.vendorPayments.oldBillName(bill.number, bill.vendor_bill_number);
}

function figuresOf(report: PayablesAging): AgingFigures {
  return {
    minorUnit: report.currency.minor_unit,
    parties: report.vendors.map(({ vendor, bills, buckets }) => ({
      id: vendor.id,
      code: vendor.code,
      name: vendor.name,
      lines: bills.map((bill) => ({
        id: bill.id,
        kind: bill.kind,
        label: billLabel(bill),
        // The Vendor's number is free text.
        freeText: true,
        date: bill.bill_date,
        dueDate: bill.due_date,
        daysOverdue: bill.days_overdue,
        bucket: bill.bucket,
        outstanding: bill.outstanding,
      })),
      buckets,
      balance: buckets.total,
    })),
    totals: { buckets: report.totals, balance: report.totals.total },
  };
}

interface PayablesAgingTableProps {
  /** Undefined while there is no report to show. */
  data: PayablesAging | undefined;
  loading: boolean;
  printed?: boolean;
}

/**
 * Umur Utang: each Vendor's open bills by age and the Vendor's total, then the total of every Vendor,
 * which is the balance of Utang Usaha.
 */
export function PayablesAgingTable({ data, loading, printed }: PayablesAgingTableProps) {
  return (
    <AgingTable
      text={text}
      figures={data === undefined ? undefined : figuresOf(data)}
      loading={loading}
      printed={printed}
    />
  );
}
