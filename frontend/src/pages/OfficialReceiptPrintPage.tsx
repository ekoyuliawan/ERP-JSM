import { getRouteApi } from '@tanstack/react-router';
import { Alert } from 'antd';

import { OfficialReceipt } from '../components/OfficialReceipt';
import { PrintedSourceDocument } from '../components/PrintedSourceDocument';
import type {
  CustomerDeposit,
  CustomerPayment,
  CustomerPaymentAllocation,
  Me,
  SalesInvoice,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatAmount, isPositive, sumAmounts } from '../lib/money';
import { hasInvoiceReceipt, hasPaymentReceipt, receiptPpnCollected } from '../lib/officialReceipt';
import { customerDeposits, customerPayments, salesInvoices } from '../lib/sourceDocuments';

const text = messages.officialReceipt;
const invoiceRoute = getRouteApi('/print/sales/invoices/$salesInvoiceId/receipt');
const depositRoute = getRouteApi('/print/sales/deposits/$customerDepositId/receipt');
const paymentRoute = getRouteApi('/print/sales/customer-payments/$customerPaymentId/receipt');

/** The Kuitansi of a posted Faktur Penjualan: what it bills, less its Nota Kredit. */
export function SalesInvoiceReceiptPage() {
  const { salesInvoiceId } = invoiceRoute.useParams();
  return (
    <PrintedSourceDocument document={salesInvoices} id={salesInvoiceId} text={text.invoice}>
      {(invoice, company) => <InvoiceReceipt invoice={invoice} company={company} />}
    </PrintedSourceDocument>
  );
}

/** The Kuitansi of a posted Uang Muka Pelanggan: its Tagihan bersih. */
export function CustomerDepositReceiptPage() {
  const { customerDepositId } = depositRoute.useParams();
  return (
    <PrintedSourceDocument document={customerDeposits} id={customerDepositId} text={text.deposit}>
      {(deposit, company) => <DepositReceipt deposit={deposit} company={company} />}
    </PrintedSourceDocument>
  );
}

/** The Kuitansi of a posted Penerimaan Pelanggan: the Tunai it received. */
export function CustomerPaymentReceiptPage() {
  const { customerPaymentId } = paymentRoute.useParams();
  return (
    <PrintedSourceDocument document={customerPayments} id={customerPaymentId} text={text.payment}>
      {(payment, company) => <PaymentReceipt payment={payment} company={company} />}
    </PrintedSourceDocument>
  );
}

function Refusal({ title }: { title: string }) {
  return <Alert type="warning" showIcon title={title} />;
}

function InvoiceReceipt({ invoice, company }: { invoice: SalesInvoice; company: Me['company'] }) {
  const { total_after_credit_notes: amount, settlement, lines } = invoice;
  // A voided invoice has neither.
  if (amount === undefined || settlement === undefined) {
    return <Refusal title={text.invoice.notPrintable} />;
  }
  if (!hasInvoiceReceipt(invoice)) {
    return <Refusal title={text.invoice.nothingToReceipt} />;
  }
  const number = invoice.number ?? invoice.draft_code;
  return (
    <OfficialReceipt
      company={company}
      source={{ label: text.invoiceNumberLabel, number }}
      receivedFrom={invoice.billed_customer?.name ?? invoice.customer.name}
      currency={invoice.currency}
      amount={amount}
      ppnCollected={receiptPpnCollected(invoice)}
      purpose={[text.invoicePurpose(number, lines[0]?.description ?? '', lines.length > 1)]}
      date={invoice.invoice_date}
      awaitingFunds={isPositive(settlement.outstanding)}
    />
  );
}

function DepositReceipt({
  deposit,
  company,
}: {
  deposit: CustomerDeposit;
  company: Me['company'];
}) {
  const { settlement } = deposit;
  // A voided deposit has none.
  if (settlement === undefined) {
    return <Refusal title={text.deposit.notPrintable} />;
  }
  const number = deposit.number ?? deposit.draft_code;
  return (
    <OfficialReceipt
      company={company}
      source={{ label: text.depositNumberLabel, number }}
      receivedFrom={deposit.billed_customer?.name ?? deposit.customer.name}
      currency={deposit.currency}
      amount={deposit.net_total}
      ppnCollected={deposit.ppn_collected}
      purpose={[text.depositPurpose(number, deposit.description)]}
      date={deposit.invoice_date}
      awaitingFunds={isPositive(settlement.outstanding)}
    />
  );
}

/** The numbers a Penerimaan received, of its Uang Muka Pelanggan or of everything else. */
function numbersOf(allocations: readonly CustomerPaymentAllocation[], deposits: boolean): string[] {
  return allocations
    .filter(({ invoice }) => (invoice.kind === 'CUSTOMER_DEPOSIT') === deposits)
    .map(({ invoice }) => invoice.number);
}

function PaymentReceipt({
  payment,
  company,
}: {
  payment: CustomerPayment;
  company: Me['company'];
}) {
  if (payment.status !== 'POSTED') {
    return <Refusal title={text.payment.notPrintable} />;
  }
  if (!hasPaymentReceipt(payment)) {
    return <Refusal title={text.payment.nothingToReceipt} />;
  }
  const { currency, allocations } = payment;
  const withheld = sumAmounts(allocations.map((allocation) => allocation.pph23_withheld));
  return (
    <OfficialReceipt
      company={company}
      source={{ label: text.paymentNumberLabel, number: payment.number ?? payment.draft_code }}
      receivedFrom={payment.customer.name}
      currency={currency}
      amount={payment.cash_received}
      purpose={[
        text.paymentPurpose(numbersOf(allocations, false), numbersOf(allocations, true)),
        ...(isPositive(withheld)
          ? [text.withheld(text.amount(currency.code, formatAmount(withheld, currency.minor_unit)))]
          : []),
      ]}
      date={payment.document_date}
      awaitingFunds={false}
    />
  );
}
