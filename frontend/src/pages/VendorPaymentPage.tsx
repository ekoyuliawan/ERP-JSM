import { Link, getRouteApi } from '@tanstack/react-router';
import { Typography, type TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import type { KeyFigures } from '../components/DocumentSheet';
import { type DocumentTotal, DocumentTotals } from '../components/DocumentTotals';
import { PrintLink } from '../components/PrintLink';
import { closingFacts, SheetHead } from '../components/SheetHead';
import { LineName, LineNote, SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetNotes, SheetParty } from '../components/SheetParty';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import type { VendorPayment, VendorPaymentAllocation } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, isPositive, sumAmounts } from '../lib/money';
import {
  apBills,
  isPrintable,
  openingPayables,
  vendorDeposits,
  vendorPayments,
} from '../lib/sourceDocuments';

const text = messages.vendorPayments;
/** Which document each kind of bill is read on. */
const billDocuments = {
  AP_BILL: apBills,
  VENDOR_DEPOSIT: vendorDeposits,
  OPENING_PAYABLE: openingPayables,
};
const shared = messages.documentForm;
const route = getRouteApi('/shell/purchasing/payments/$vendorPaymentId');

export function VendorPaymentPage() {
  const { vendorPaymentId } = route.useParams();
  return (
    <SourceDocumentPage
      document={vendorPayments}
      id={vendorPaymentId}
      arrangement={{
        party: {
          label: text.vendorLabel,
          of: (payment) => shared.refLabel(payment.vendor.code, payment.vendor.name),
        },
        date: (payment) => payment.document_date,
        figures: paymentFigures,
        sheet: (payment) => <PaymentSheet payment={payment} />,
        useActions: usePaymentActions,
      }}
    />
  );
}

function usePaymentActions(payment: VendorPayment): DocumentActions {
  return {
    more: [],
    buttons: isPrintable(payment) && (
      <PrintLink
        to="/print/purchasing/payments/$vendorPaymentId"
        params={{ vendorPaymentId: payment.id }}
      />
    ),
  };
}

function paymentFigures(payment: VendorPayment): KeyFigures {
  return [
    {
      label: text.totalCashLabel,
      lead: true,
      value: (
        <Amount
          shown={formatAmount(payment.total_cash, payment.currency.minor_unit)}
          struck={payment.status === 'VOIDED'}
        />
      ),
    },
    { label: text.cashAccountLabel, value: payment.cash_account.code },
  ];
}

/** The payment as a document: who is paid, from which account, and each bill it settles. */
function PaymentSheet({ payment }: { payment: VendorPayment }) {
  const minorUnit = payment.currency.minor_unit;
  const bank = payment.vendor_bank;
  const facts = [
    { label: text.dateLabel, value: formatDate(payment.document_date) },
    {
      label: text.cashAccountLabel,
      value: shared.refLabel(payment.cash_account.code, payment.cash_account.name),
    },
    {
      label: text.vendorBankLabel,
      value:
        bank === undefined
          ? undefined
          : text.vendorBank(bank.bank_name, bank.account_number, bank.account_holder),
    },
    { label: text.referenceLabel, value: payment.reference },
    ...feeFacts(payment),
    ...closingFacts(text, vendorPayments.label, payment),
  ];
  return (
    <>
      <SheetHead
        facts={facts}
        party={<SheetParty label={text.vendorLabel} name={payment.vendor.name} />}
      />
      <SheetLines<VendorPaymentAllocation>
        rowKey="line_no"
        columns={allocationColumns(minorUnit, isPositive(payment.total_discount))}
        dataSource={payment.allocations}
      />
      <SheetFoot>
        <SheetNotes label={text.notesLabel} notes={payment.notes} />
        <DocumentTotals minorUnit={minorUnit} rows={totalRows(payment)} />
      </SheetFoot>
    </>
  );
}

/** The Akun and Pusat Biaya the Biaya transfer was booked to; none without one. */
function feeFacts({ fee_account: account, fee_cost_center: center }: VendorPayment) {
  if (account === undefined) {
    return [];
  }
  return [
    { label: text.feeAccountLabel, value: shared.refLabel(account.code, account.name) },
    ...(center === undefined
      ? []
      : [{ label: text.feeCostCenterLabel, value: shared.refLabel(center.code, center.name) }]),
  ];
}

/** Total Tunai, and, when the payment has them, what Potongan and Biaya transfer add to it. */
function totalRows(payment: VendorPayment): DocumentTotal[] {
  const { total_cash: cash, total_discount: discount, fee_amount: fee } = payment;
  return [
    { id: 'vendor-payment-total-cash', label: text.totalCashLabel, amount: cash, final: true },
    ...(isPositive(discount)
      ? [
          { id: 'vendor-payment-discount', label: text.discountTotalLabel, amount: discount },
          {
            id: 'vendor-payment-settled',
            label: text.settledTotalLabel,
            amount: sumAmounts([cash, discount]),
          },
        ]
      : []),
    ...(fee === undefined
      ? []
      : [
          { id: 'vendor-payment-fee', label: text.feeLabel, amount: fee },
          {
            id: 'vendor-payment-outflow',
            label: text.outflowLabel,
            amount: sumAmounts([cash, fee]),
          },
        ]),
  ];
}

/** Which bill a line settles: its number, linking to it, and the Vendor's number and due date. */
function SettledBill({ bill }: { bill: VendorPaymentAllocation['bill'] }) {
  return (
    <LineName>
      <Typography.Text strong>
        <Link {...billDocuments[bill.kind].routes.detail(bill.document_id)}>{bill.number}</Link>
      </Typography.Text>
      <LineNote>
        <span>{text.billNumberLabel}:</span> <span>{bill.vendor_bill_number}</span>
      </LineNote>
      <LineNote figure>
        <span>{text.dueDateLabel}:</span> <span>{formatDate(bill.due_date)}</span>
      </LineNote>
    </LineName>
  );
}

function allocationColumns(
  minorUnit: number,
  discounted: boolean,
): TableColumnsType<VendorPaymentAllocation> {
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.billLabel,
      key: 'bill',
      render: (_, { bill }) => <SettledBill bill={bill} />,
    },
    {
      title: text.cashLabel,
      key: 'cash',
      align: 'right',
      fixed: 'end',
      render: (_, { cash }) => <Amount shown={formatAmount(cash, minorUnit)} />,
    },
    ...(discounted
      ? [
          {
            title: text.discountLabel,
            key: 'discount',
            align: 'right' as const,
            fixed: 'end' as const,
            render: (_: unknown, { discount }: VendorPaymentAllocation) => (
              <Amount shown={formatAmount(discount, minorUnit)} />
            ),
          },
        ]
      : []),
  ];
}
