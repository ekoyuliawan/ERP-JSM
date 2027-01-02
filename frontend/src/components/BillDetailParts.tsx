import { billDueFigure } from './BillFigures';
import { Alert } from 'antd';

import type { APBill, APBillLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, isPositive } from '../lib/money';
import { paymentTermName } from '../lib/paymentTermName';
import { vendorPayments, documentPage } from '../lib/sourceDocuments';
import { Amount } from './Amount';
import { CreateVendorPaymentButton } from './CreateVendorPaymentButton';
import { amountFigure, type DocumentFact, type DocumentFacts } from './DocumentSheet';
import { RelatedDocuments } from './RelatedDocuments';
import { PaidShare, waitingEntries } from './Settlement';
import { closingFacts, type SheetFact, SheetDetails } from './SheetDetails';
import { LineNote, LineTax } from './SheetLines';
import { SheetParty } from './SheetParty';
import type { DocumentActions } from './SourceDocumentPage';
import { DuplicateBills } from './DuplicateBills';
import { TaxInvoiceRow, useTaxInvoiceAction } from './TaxInvoiceAction';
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
      page: documentPage(vendorPayments, payment.vendor_payment_id),
    })),
  };
}

/** The Pembayaran Vendor that settled a posted bill, beside its sheet. */
function Payments({ bill, text }: { bill: Bill; text: BillText }) {
  const minorUnit = bill.currency.minor_unit;
  return (
    <RelatedDocuments
      title={vendorPayments.label}
      empty={text.noPayments}
      foot={
        bill.settlement !== undefined && bill.settlement.payments.length > 0 ? (
          <PaidShare settlement={bill.settlement} total={bill.net_payable} minorUnit={minorUnit} />
        ) : undefined
      }
      entries={(bill.settlement?.payments ?? []).map((payment) => ({
        id: payment.vendor_payment_id,
        page: documentPage(vendorPayments, payment.vendor_payment_id),
        number: payment.number,
        detail: formatDate(payment.document_date),
        value: formatAmount(payment.settled, minorUnit),
      }))}
      waiting={waitingEntries(
        (bill.settlement?.pending_payments ?? []).map((pending) => ({
          ...pending,
          id: pending.vendor_payment_id,
        })),
        vendorPayments,
        minorUnit,
      )}
    />
  );
}

/** The other documents of the Vendor with the same number, which a Draf is only warned about. */
function Duplicates({ bill, text }: { bill: Bill; text: BillText }) {
  return (
    <Alert
      type="warning"
      showIcon
      title={text.duplicateTitle}
      description={<DuplicateBills duplicates={bill.duplicates} text={text} />}
    />
  );
}

/** The Pembayaran Vendor of a posted bill, beside its sheet. */
export function BillSettlement({ bill, text }: { bill: Bill; text: BillText }) {
  return bill.settlement === undefined ? null : <Payments bill={bill} text={text} />;
}

/** Above the sheet of a bill: the other documents with its number. */
export function BillWarnings({ bill, text }: { bill: Bill; text: BillText }) {
  return bill.duplicates.length > 0 ? <Duplicates bill={bill} text={text} /> : null;
}

/** The Vendor's Faktur Pajak among the related documents. */
export function BillTaxInvoiceRow({
  bill,
  text,
  bearsPpn,
}: {
  bill: Bill;
  text: BillText;
  bearsPpn: boolean;
}) {
  return (
    <TaxInvoiceRow
      text={text}
      taxInvoice={bill.tax_invoice}
      awaited={bill.status === 'POSTED' && bearsPpn}
    />
  );
}

/** What a void of a bill leaves to do about the Vendor's Faktur Pajak. */
export const billVoidWarning = (bill: Bill) =>
  bill.tax_invoice && messages.taxInvoiceVoid.received(bill.tax_invoice.number);

/**
 * Its dates and number on the Vendor's own invoice, what it owes to the Vendor, and once posted
 * what it still owes; `left` is what a Uang Muka has left, in place of the number.
 */
export function billFacts(
  bill: Bill,
  text: BillText,
  left?: DocumentFact,
  provisional = false,
): DocumentFacts {
  const minorUnit = bill.currency.minor_unit;
  const { settlement } = bill;
  return [
    { label: text.postingDateLabel, value: formatDate(bill.posting_date) },
    // With the days left, in the words every due date uses.
    billDueFigure(
      { ...messages.salesInvoices, dueDateLabel: text.dueDateLabel },
      bill.due_date,
      settlement,
    ),
    // Also at the foot of the sheet, where a Uang Muka's balance takes its place.
    left === undefined
      ? { label: text.billNumberLabel, value: bill.vendor_bill_number || '–' }
      : undefined,
    {
      ...amountFigure(
        provisional ? text.provisionalNetPayableLabel : text.netPayableLabel,
        bill.net_payable,
        bill,
      ),
      lead: true,
    },
    settlement === undefined
      ? undefined
      : {
          label: text.outstandingLabel,
          money: true,
          value: <Amount shown={formatAmount(settlement.outstanding, minorUnit)} />,
        },
    left,
  ];
}

/** At the foot of a bill's sheet: who it is from, and the facts the strip leaves out. */
export function BillSheetDetails({
  bill,
  text,
  label,
  discounted,
  numbered,
}: {
  bill: Bill;
  text: BillText;
  /** The kind of document, as its Label UI. */
  label: string;
  /** Whether paying it early takes the Termin's discount, which a Uang Muka never does. */
  discounted: boolean;
  /** Set when the strip has no room for the Vendor's number. */
  numbered: boolean;
}) {
  const vendor = bill.billed_vendor;
  const facts: SheetFact[] = [
    { label: text.billNumberLabel, value: numbered ? bill.vendor_bill_number || '–' : undefined },
    { label: text.billDateLabel, value: formatDate(bill.bill_date) },
    {
      label: messages.customers.paymentTermLabel,
      value: paymentTermName(
        discounted ? vendor.payment_term : { net_days: vendor.payment_term.net_days },
        text,
      ),
    },
    ...closingFacts(text, label, bill),
  ];
  return (
    <SheetDetails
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

// An incomplete line has no computed tax yet, so nothing it holds differs from one.
const differsFrom = (value: TaxedValue, held: string | undefined, computed: string) =>
  value.dpp_amount !== undefined && compareAmounts(held ?? '0', computed) !== 0;
export const ppnChanged = (value: TaxedValue) =>
  differsFrom(value, value.ppn_amount, value.ppn_computed);
export const pph23Changed = (value: TaxedValue) =>
  differsFrom(value, value.pph23_amount, value.pph23_computed);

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
    <LineTax
      line={value}
      text={text}
      minorUnit={minorUnit}
      {...((isPositive(value.pph23_amount ?? '0') || pph23Changed(value)) && {
        withheld: {
          label: text.pph23Label,
          amount: value.pph23_amount ?? '0',
          changed: pph23Changed(value),
        },
      })}
    >
      {ppnChanged(value) && <LineNote>{text.ppnDiffers(money(value.ppn_computed))}</LineNote>}
      {!value.ppn_creditable && isPositive(value.ppn_amount ?? '0') && (
        <LineNote>{text.ppnNotCredited}</LineNote>
      )}
      {pph23Changed(value) && <LineNote>{text.pph23Differs(money(value.pph23_computed))}</LineNote>}
    </LineTax>
  );
}
