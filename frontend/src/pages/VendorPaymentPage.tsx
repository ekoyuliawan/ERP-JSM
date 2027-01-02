import { getRouteApi } from '@tanstack/react-router';
import type { TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import { amountFigure, type DocumentFacts } from '../components/DocumentSheet';
import { type DocumentReview, noReview } from '../components/DocumentChecks';
import { type DocumentTotal, DocumentTotals } from '../components/DocumentTotals';
import { pendingNotes } from '../components/pendingNotes';
import { PrintLink } from '../components/PrintLink';
import { closingFacts, SheetDetails } from '../components/SheetDetails';
import { LineName, LineNumber, LineText, SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetNotes } from '../components/SheetParty';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import type { VendorPayment, VendorPaymentAllocation } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, isPositive, sumAmounts } from '../lib/money';
import { isPrintable, vendorPayments, sourceDocuments, documentPage } from '../lib/sourceDocuments';
import { DocumentNumber } from '../components/DocumentNumber';

const text = messages.vendorPayments;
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
        facts: paymentFacts,
        sheet: (payment) => <PaymentSheet payment={payment} />,
        useActions: usePaymentActions,
        useReview: paymentReview,
      }}
    />
  );
}

/** What Perlu diperiksa says of a Diajukan payment: a bill another one is about to pay too. */
function paymentReview(payment: VendorPayment): DocumentReview {
  if (payment.status !== 'SUBMITTED') {
    return noReview;
  }
  return {
    passed: [],
    notes: pendingNotes(
      payment.allocations.map(({ bill, outstanding, settled, pending_payments }) => ({
        key: bill.id,
        name:
          bill.kind === 'OPENING_PAYABLE'
            ? text.oldBillName(bill.vendor_bill_number, bill.number)
            : bill.number,
        outstanding,
        settled,
        pending: pending_payments.map((other) => ({
          ...other,
          page: documentPage(vendorPayments, other.vendor_payment_id),
        })),
      })),
      payment.currency.minor_unit,
      text.claims,
    ),
  };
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

function paymentFacts(payment: VendorPayment): DocumentFacts {
  return [
    { label: text.dateLabel, value: formatDate(payment.document_date) },
    {
      label: text.cashAccountLabel,
      value: shared.refLabel(payment.cash_account.code, payment.cash_account.name),
    },
    payment.reference === undefined
      ? undefined
      : { label: text.referenceLabel, value: payment.reference },
    { ...amountFigure(text.totalCashLabel, payment.total_cash, payment), lead: true },
  ];
}

/** The payment as a document: who is paid, from which account, and each bill it settles. */
function PaymentSheet({ payment }: { payment: VendorPayment }) {
  const minorUnit = payment.currency.minor_unit;
  const bank = payment.vendor_bank;
  const facts = [
    {
      label: text.vendorBankLabel,
      value:
        bank === undefined
          ? undefined
          : text.vendorBank(bank.bank_name, bank.account_number, bank.account_holder),
    },
    ...feeFacts(payment),
    ...closingFacts(text, vendorPayments.label, payment),
  ];
  return (
    <>
      <SheetLines<VendorPaymentAllocation>
        rowKey="line_no"
        columns={allocationColumns(minorUnit, isPositive(payment.total_discount))}
        dataSource={payment.allocations}
      />
      <SheetFoot
        notes={<SheetNotes label={text.notesLabel} notes={payment.notes} />}
        details={<SheetDetails facts={facts} />}
      >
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
      {/* The number is never cut. */}
      <LineNumber>
        <DocumentNumber page={documentPage(sourceDocuments[bill.kind], bill.document_id)}>
          {bill.number}
        </DocumentNumber>
      </LineNumber>
      {/* The due date first: a long number of the Vendor's is what is cut. */}
      <LineText
        row="second"
        text={`${text.dueDateLabel} ${formatDate(bill.due_date)} · ${text.billNumberLabel} ${bill.vendor_bill_number}`}
      >
        <span>{text.dueDateLabel}</span> <span>{formatDate(bill.due_date)}</span>
        {' · '}
        <span>{text.billNumberLabel}</span> <span>{bill.vendor_bill_number}</span>
      </LineText>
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
