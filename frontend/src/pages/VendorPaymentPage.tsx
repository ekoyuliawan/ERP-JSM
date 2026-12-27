import { Link, getRouteApi } from '@tanstack/react-router';
import { Typography, type TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import type { KeyFigures } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { PrintLink } from '../components/PrintLink';
import { closingFacts, SheetHead } from '../components/SheetHead';
import { LineName, LineNote, SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetNotes, SheetParty } from '../components/SheetParty';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import type { VendorPayment, VendorPaymentAllocation } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { apBills, isPrintable, vendorPayments } from '../lib/sourceDocuments';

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
        columns={allocationColumns(minorUnit)}
        dataSource={payment.allocations}
      />
      <SheetFoot>
        <SheetNotes label={text.notesLabel} notes={payment.notes} />
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            {
              id: 'vendor-payment-total-cash',
              label: text.totalCashLabel,
              amount: payment.total_cash,
              final: true,
            },
          ]}
        />
      </SheetFoot>
    </>
  );
}

/** Which bill a line settles: its number, linking to it, and the Vendor's number and due date. */
function SettledBill({ bill }: { bill: VendorPaymentAllocation['bill'] }) {
  return (
    <LineName>
      <Typography.Text strong>
        <Link {...apBills.routes.detail(bill.id)}>{bill.number}</Link>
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

function allocationColumns(minorUnit: number): TableColumnsType<VendorPaymentAllocation> {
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
  ];
}
