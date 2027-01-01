import { getRouteApi } from '@tanstack/react-router';
import { Table, theme, type TableColumnsType } from 'antd';

import { PrintedPage } from '../components/PrintedPage';
import {
  PrintedSourceDocument,
  PrintedTotals,
  SignatureRow,
  VoidedStamp,
  VoucherHeading,
} from '../components/PrintedSourceDocument';
import type { Me, VendorPayment, VendorPaymentAllocation } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, isPositive, sumAmounts } from '../lib/money';
import { runningWords } from '../lib/printRunning';
import { vendorPayments } from '../lib/sourceDocuments';
import { terbilangRupiah } from '../lib/terbilang';

const text = messages.vendorPaymentPrint;
const route = getRouteApi('/print/purchasing/payments/$vendorPaymentId');
const signers = [text.preparedBy, text.approvedBy, text.receivedBy];

function columns(
  minorUnit: number,
  discounted: boolean,
): TableColumnsType<VendorPaymentAllocation> {
  return [
    { title: text.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    { title: text.billLabel, key: 'bill', render: (_, { bill }) => bill.number },
    {
      title: text.billNumberLabel,
      key: 'bill-number',
      // The Vendor's number is free text: one with nowhere to break would push Tunai off the paper.
      render: (_, { bill }) => (
        <span style={{ display: 'inline-block', minWidth: '16ch', overflowWrap: 'anywhere' }}>
          {bill.vendor_bill_number}
        </span>
      ),
    },
    {
      title: text.dueDateLabel,
      key: 'due-date',
      render: (_, { bill }) => formatDate(bill.due_date),
    },
    {
      title: text.cashLabel,
      key: 'cash',
      align: 'right',
      render: (_, { cash }) => formatAmount(cash, minorUnit),
    },
    ...(discounted
      ? [
          {
            title: text.discountLabel,
            key: 'discount',
            align: 'right' as const,
            render: (_: unknown, { discount }: VendorPaymentAllocation) =>
              formatAmount(discount, minorUnit),
          },
        ]
      : []),
  ];
}

/** Total Tunai, and, when the payment has them, the Potongan and Biaya transfer beside it. */
function printedTotals(payment: VendorPayment) {
  const { total_cash: cash, total_discount: discount, fee_amount: fee } = payment;
  return [
    // What the Terbilang spells, whatever the bank took on top.
    { label: text.totalCashLabel, amount: cash, due: true },
    ...(isPositive(discount) ? [{ label: text.discountTotalLabel, amount: discount }] : []),
    ...(fee === undefined
      ? []
      : [
          { label: text.feeLabel, amount: fee },
          { label: text.outflowLabel, amount: sumAmounts([cash, fee]) },
        ]),
  ];
}

function Proof({ payment, company }: { payment: VendorPayment; company: Me['company'] }) {
  const { token } = theme.useToken();
  const minorUnit = payment.currency.minor_unit;
  const bank = payment.vendor_bank;
  const heading = [
    { label: text.numberLabel, value: payment.number ?? payment.draft_code },
    { label: text.dateLabel, value: formatDate(payment.document_date) },
    {
      label: text.vendorLabel,
      value: messages.documentForm.refLabel(payment.vendor.code, payment.vendor.name),
    },
    ...(bank === undefined
      ? []
      : [
          {
            label: text.vendorBankLabel,
            value: messages.vendorPayments.vendorBank(
              bank.bank_name,
              bank.account_number,
              bank.account_holder,
            ),
          },
        ]),
    {
      label: text.cashAccountLabel,
      value: messages.documentForm.refLabel(payment.cash_account.code, payment.cash_account.name),
    },
    ...(payment.reference === undefined
      ? []
      : [{ label: text.referenceLabel, value: payment.reference }]),
    ...(payment.notes === undefined ? [] : [{ label: text.notesLabel, value: payment.notes }]),
  ];
  const discounted = isPositive(payment.total_discount);
  const listed = columns(minorUnit, discounted);
  // The label spans every column ahead of the amounts.
  const amounts = discounted ? 2 : 1;
  return (
    <PrintedPage
      orientation="portrait"
      company={company}
      running={runningWords(
        `${text.runningTitle} ${payment.number ?? payment.draft_code}`,
        payment.vendor.name,
        payment.status === 'VOIDED' && text.voided,
      )}
    >
      <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>
      {payment.status === 'VOIDED' && <VoidedStamp>{text.voided}</VoidedStamp>}
      <VoucherHeading items={heading} />
      <Table<VendorPaymentAllocation>
        rowKey="line_no"
        columns={listed}
        dataSource={payment.allocations}
        pagination={false}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0} colSpan={listed.length - amounts}>
              {text.totalLabel}
            </Table.Summary.Cell>
            <Table.Summary.Cell index={listed.length - amounts} align="right">
              {formatAmount(payment.total_cash, minorUnit)}
            </Table.Summary.Cell>
            {discounted && (
              <Table.Summary.Cell index={listed.length - 1} align="right">
                {formatAmount(payment.total_discount, minorUnit)}
              </Table.Summary.Cell>
            )}
          </Table.Summary.Row>
        )}
      />
      <PrintedTotals
        id="printed-vendor-payment-totals"
        title={text.totalsTitle}
        rows={printedTotals(payment)}
        minorUnit={minorUnit}
      />
      {payment.currency.code === 'IDR' && (
        <p style={{ margin: `${String(token.marginSM)}px 0 0`, fontStyle: 'italic' }}>
          {text.inWords(terbilangRupiah(payment.total_cash))}
        </p>
      )}
      <SignatureRow
        signers={signers}
        approval={{ role: text.approvedBy, name: payment.trail.approved_by?.name }}
      />
    </PrintedPage>
  );
}

export function VendorPaymentPrintPage() {
  const { vendorPaymentId } = route.useParams();
  return <VendorPaymentPrint id={vendorPaymentId} />;
}

/** The print of one document, on its own or among several. */
export function VendorPaymentPrint({ id }: { id: string }) {
  return (
    <PrintedSourceDocument document={vendorPayments} id={id} text={text}>
      {(payment, company) => <Proof payment={payment} company={company} />}
    </PrintedSourceDocument>
  );
}
