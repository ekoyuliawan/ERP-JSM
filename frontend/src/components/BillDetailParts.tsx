import { CreditCardIcon } from '@phosphor-icons/react/dist/csr/CreditCard';
import { WalletIcon } from '@phosphor-icons/react/dist/csr/Wallet';
import { Link } from '@tanstack/react-router';
import { Alert } from 'antd';

import type { APBill, APBillLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, isPositive } from '../lib/money';
import { paymentTermName } from '../lib/paymentTermName';
import { sourceDocuments, vendorPayments } from '../lib/sourceDocuments';
import { Amount } from './Amount';
import { CreateVendorPaymentButton } from './CreateVendorPaymentButton';
import type { KeyFigure, KeyFigures } from './DocumentSheet';
import { RelatedDocuments } from './RelatedDocuments';
import { PaidShare } from './Settlement';
import { closingFacts, type SheetFact, SheetHead } from './SheetHead';
import { LineNote, LineTax } from './SheetLines';
import { SheetParty } from './SheetParty';
import type { DocumentActions } from './SourceDocumentPage';
import { taxInvoiceFact, taxInvoiceRecordedFact, useTaxInvoiceAction } from './TaxInvoiceAction';
import type { VoidBlock } from './VoidBlockedDialog';

// What the pages of a Tagihan Vendor and a Uang Muka Vendor share: they are the Vendor's own bill,
// which Pembayaran Vendor settle (ADR 0021).

type BillText = typeof messages.apBills | typeof messages.vendorDeposits;

/** What of either bill these parts read. */
type Bill = Pick<
  APBill,
  | 'id'
  | 'status'
  | 'vendor'
  | 'number'
  | 'draft_code'
  | 'currency'
  | 'exchange_rate'
  | 'settlement'
  | 'net_payable'
  | 'due_date'
  | 'vendor_bill_number'
  | 'bill_date'
  | 'posting_date'
  | 'billed_vendor'
  | 'tax_invoice'
  | 'duplicates'
  | 'trail'
>;

type Recording = Parameters<typeof useTaxInvoiceAction>[1]['record'];

/** What a bill offers beyond its cycle: its Faktur Pajak, a payment of it, and why not to void it. */
export function useBillActions(
  bill: Bill,
  {
    text,
    record,
    bearsPpn,
    pay,
    blocked,
  }: {
    text: BillText;
    record: Recording;
    bearsPpn: boolean;
    /** What the form of a Pembayaran Vendor opened from this bill is told. */
    pay: Parameters<typeof CreateVendorPaymentButton>[0]['from'];
    /** Why it cannot be voided, said ahead of its payments. */
    blocked?: VoidBlock | undefined;
  },
): DocumentActions {
  const taxInvoice = useTaxInvoiceAction(bill, {
    permission: 'vendor_tax_invoice.update',
    text,
    record,
    awaits: bearsPpn,
  });
  return {
    more: taxInvoice.more,
    buttons: (
      <>
        {taxInvoice.button}
        <CreateVendorPaymentButton bill={bill} from={pay} />
      </>
    ),
    dialogs: taxInvoice.dialog,
    voidBlock: blocked ?? paidVoidBlock(bill, text),
  };
}

/** A paid bill is not voided: its payments are voided first. */
function paidVoidBlock(bill: Bill, text: BillText): VoidBlock | undefined {
  const payments = bill.settlement?.payments ?? [];
  if (payments.length === 0) {
    return undefined;
  }
  return {
    title: text.voidPaidTitle,
    help: [text.voidPaidHelp],
    documents: payments.map((payment) => ({
      id: payment.vendor_payment_id,
      number: payment.number,
      link: vendorPayments.routes.detail(payment.vendor_payment_id),
    })),
  };
}

/** The Pembayaran Vendor that settled a posted bill, beside its sheet. */
function Payments({ bill, text }: { bill: Bill; text: BillText }) {
  const minorUnit = bill.currency.minor_unit;
  return (
    <RelatedDocuments
      title={vendorPayments.label}
      Icon={CreditCardIcon}
      empty={text.noPayments}
      entries={(bill.settlement?.payments ?? []).map((payment) => ({
        id: payment.vendor_payment_id,
        icon: WalletIcon,
        link: vendorPayments.routes.detail(payment.vendor_payment_id),
        number: payment.number,
        detail: formatDate(payment.document_date),
        value: formatAmount(payment.settled, minorUnit),
      }))}
    />
  );
}

/** The other documents of the Vendor with the same number, which a Draf is only warned about. */
function Duplicates({ bill, text }: { bill: Bill; text: BillText }) {
  const statusText = messages.documentStatus;
  return (
    <Alert
      type="warning"
      showIcon
      title={text.duplicateTitle}
      description={
        <ul>
          {bill.duplicates.map((other) => {
            const { label, routes } = sourceDocuments[other.kind];
            // Named with its kind: each kind numbers its drafts from 1.
            const code = `${label} ${other.number ?? other.draft_code}`;
            return (
              <li key={other.id}>
                <Link {...routes.detail(other.id)}>
                  {text.duplicateItem(code, statusText[other.status])}
                </Link>
              </li>
            );
          })}
        </ul>
      }
    />
  );
}

/** Beside the sheet of a bill: its duplicates and its payments. */
export function BillRelated({ bill, text }: { bill: Bill; text: BillText }) {
  return (
    <>
      {bill.duplicates.length > 0 && <Duplicates bill={bill} text={text} />}
      {bill.settlement !== undefined && <Payments bill={bill} text={text} />}
    </>
  );
}

/**
 * What is still owed on a posted bill, or what it owes to the Vendor otherwise; when it falls due,
 * and the number on the Vendor's own invoice.
 */
export function billFigures(bill: Bill, text: BillText, last?: KeyFigure): KeyFigures {
  const minorUnit = bill.currency.minor_unit;
  const { settlement } = bill;
  return [
    settlement === undefined
      ? {
          label: text.netPayableLabel,
          lead: true,
          value: (
            <Amount
              shown={formatAmount(bill.net_payable, minorUnit)}
              struck={bill.status === 'VOIDED'}
            />
          ),
        }
      : {
          label: text.outstandingLabel,
          lead: true,
          value: <Amount shown={formatAmount(settlement.outstanding, minorUnit)} />,
          note: (
            <PaidShare settlement={settlement} total={bill.net_payable} minorUnit={minorUnit} />
          ),
        },
    { label: text.dueDateLabel, value: formatDate(bill.due_date) },
    // The number is at the head of the sheet too, so a figure of its own takes its place.
    last ?? { label: text.billNumberLabel, value: bill.vendor_bill_number },
  ];
}

/** Who the bill is from and its own dates and numbers, at the head of its sheet. */
export function BillSheetHead({
  bill,
  text,
  label,
  bearsPpn,
  discounted,
}: {
  bill: Bill;
  text: BillText;
  /** The kind of document, as its Label UI. */
  label: string;
  bearsPpn: boolean;
  /** Whether paying it early takes the Termin's discount, which a Uang Muka never does. */
  discounted: boolean;
}) {
  const vendor = bill.billed_vendor;
  const facts: SheetFact[] = [
    { label: text.billNumberLabel, value: bill.vendor_bill_number },
    { label: text.billDateLabel, value: formatDate(bill.bill_date) },
    { label: text.postingDateLabel, value: formatDate(bill.posting_date) },
    {
      label: messages.customers.paymentTermLabel,
      value: paymentTermName(
        discounted ? vendor.payment_term : { net_days: vendor.payment_term.net_days },
        text,
      ),
    },
    ...closingFacts(text, label, bill),
    ...(bill.tax_invoice !== undefined || (bill.status === 'POSTED' && bearsPpn)
      ? [taxInvoiceFact(text, bill.tax_invoice), taxInvoiceRecordedFact(text, bill.tax_invoice)]
      : []),
  ];
  return (
    <SheetHead
      facts={facts}
      party={
        <SheetParty
          label={text.billedVendorLabel}
          name={vendor.name}
          lines={[
            vendor.npwp === undefined ? text.noNpwp : `${text.billedNpwpLabel} ${vendor.npwp}`,
            ...(vendor.nitku === undefined ? [] : [`${text.billedNitkuLabel} ${vendor.nitku}`]),
          ]}
        />
      }
    />
  );
}

/** What of a priced value says its taxes, as a line of a bill or the value of a Uang Muka does. */
type TaxedValue = Pick<
  APBillLine,
  | 'tax_code'
  | 'dpp_amount'
  | 'ppn_amount'
  | 'ppn_computed'
  | 'ppn_creditable'
  | 'pph23_amount'
  | 'pph23_computed'
>;

export const ppnChanged = (value: TaxedValue) =>
  compareAmounts(value.ppn_amount, value.ppn_computed) !== 0;
export const pph23Changed = (value: TaxedValue) =>
  compareAmounts(value.pph23_amount, value.pph23_computed) !== 0;

/** The Kode Pajak of a value with what it gave: DPP, PPN, PPh 23, and what the User changed. */
export function BillTax({
  value,
  text,
  minorUnit,
}: {
  value: TaxedValue;
  text: BillText;
  minorUnit: number;
}) {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return (
    <LineTax line={value} text={text} minorUnit={minorUnit}>
      {ppnChanged(value) && <LineNote>{text.ppnDiffers(money(value.ppn_computed))}</LineNote>}
      {!value.ppn_creditable && isPositive(value.ppn_amount) && (
        <LineNote>{text.ppnNotCredited}</LineNote>
      )}
      {(isPositive(value.pph23_amount) || pph23Changed(value)) && (
        <LineNote figure>
          <span>{text.pph23Label}</span>{' '}
          <span>
            <Amount shown={money(value.pph23_amount)} />
          </span>
        </LineNote>
      )}
      {pph23Changed(value) && <LineNote>{text.pph23Differs(money(value.pph23_computed))}</LineNote>}
    </LineTax>
  );
}
