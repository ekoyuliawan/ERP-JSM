import { Col } from 'antd';
import { useRef } from 'react';
import { type FieldValues, type UseFormReturn, useWatch } from 'react-hook-form';

import type { APBill, APBillFormOptions } from '../lib/api/client';
import { type BillHeaderValues, followBillDates, termDueDate } from '../lib/billForm';
import { messages } from '../lib/messages';
import { DateField, RefSelect } from './DocumentFormFields';
import { HeaderFields } from './HeaderFields';
import { PaymentTermPanel } from './PaymentTermPanel';
import { TextField } from './TextField';

// The header of the Vendor's own bill, which the forms of Tagihan Vendor and Uang Muka Vendor share
// (ADR 0021). Its words are the Tagihan Vendor's.

const text = messages.apBills;

/** What of a saved bill the form reads about its Vendor. */
type SavedBill = Pick<APBill, 'vendor' | 'billed_vendor' | 'vendor_bill_number' | 'duplicates'>;

/** What the form knows of the Vendor chosen: as offered, or as the Draf holds one no longer. */
export function chosenVendor(
  options: Pick<APBillFormOptions, 'vendors'>,
  saved: SavedBill | undefined,
  vendorId: string,
) {
  const offered = options.vendors.find(({ id }) => id === vendorId);
  const held = saved?.vendor.id === vendorId ? saved.billed_vendor : undefined;
  const known = offered ?? held;
  return {
    offered,
    known,
    // Unknown counts as having an NPWP, so nothing is doubled before a Vendor is chosen.
    hasNpwp: known === undefined || known.npwp !== undefined,
    isPkp: known?.is_pkp ?? true,
  };
}

/**
 * The form of either bill, seen as only the header they share, so one component can draw it. Like
 * cashMovementControl, it only reads and writes those fields by path.
 */
function billHeaderForm<Values extends BillHeaderValues>(
  form: UseFormReturn<Values>,
): UseFormReturn<BillHeaderValues> {
  return form as unknown as UseFormReturn<BillHeaderValues>;
}

interface BillHeaderFieldsProps<Values extends BillHeaderValues> {
  form: UseFormReturn<Values>;
  options: Pick<APBillFormOptions, 'vendors'>;
  saved: SavedBill | undefined;
  /** Makes the inputs' ids unique on the page, e.g. "ap-bill". */
  idPrefix: string;
  /** Said once another Vendor is chosen: its taxes are not this one's. */
  onVendorChosen: () => void;
}

/** The fields of the Vendor's bill itself: who, its number and dates, its Faktur Pajak. */
export function BillHeaderFields<Values extends BillHeaderValues & FieldValues>({
  form: ownForm,
  options,
  saved,
  idPrefix,
  onVendorChosen,
}: BillHeaderFieldsProps<Values>) {
  const form = billHeaderForm(ownForm);
  const { control, getValues, setValue, trigger } = form;
  // A Draf's Vendor no longer offered still says which Termin filled its Jatuh tempo.
  const vendorOf = (id: string) => chosenVendor(options, saved, id).known;
  // What the form filled in by itself; it starts from what the dates hold when the form opens.
  const filled = useRef({
    posting_date: getValues('bill_date'),
    due_date: termDueDate(vendorOf(getValues('vendor_id')), getValues('bill_date')) ?? '',
  });
  const follow = () => {
    const current = getValues();
    const next = followBillDates(current, vendorOf(current.vendor_id), filled.current);
    filled.current = next.filled;
    const change = { shouldDirty: true, shouldValidate: form.formState.isSubmitted };
    if (next.changes.posting_date !== undefined) {
      setValue('posting_date', next.changes.posting_date, change);
    }
    if (next.changes.due_date !== undefined) {
      setValue('due_date', next.changes.due_date, change);
    }
  };
  // Nomor and Tanggal Faktur Pajak are filled in together, so each is checked again when the
  // other changes.
  const recheckTaxInvoice = () => {
    if (form.formState.isSubmitted) {
      void trigger(['tax_invoice_number', 'tax_invoice_date']);
    }
  };
  const [vendorId, number] = useWatch({ control, name: ['vendor_id', 'vendor_bill_number'] });
  const duplicates =
    vendorId === saved?.vendor.id && number === saved.vendor_bill_number ? saved.duplicates : [];
  return (
    <HeaderFields>
      <Col span={12}>
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="vendor_id"
          label={text.vendorLabel}
          id={`${idPrefix}-vendor`}
          required
          width="100%"
          offered={options.vendors}
          onChosen={() => {
            follow();
            onVendorChosen();
          }}
        />
      </Col>
      <Col span={12}>
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="vendor_bill_number"
          label={text.billNumberLabel}
          required
          extra={duplicates.length === 0 ? undefined : text.duplicateTitle}
        />
      </Col>
      <Col span={6}>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="bill_date"
          label={text.billDateLabel}
          id={`${idPrefix}-date`}
          required
          onChanged={follow}
        />
      </Col>
      <Col span={6}>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="posting_date"
          label={text.postingDateLabel}
          id={`${idPrefix}-posting-date`}
          required
        />
      </Col>
      <Col span={6}>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="due_date"
          label={text.dueDateLabel}
          id={`${idPrefix}-due-date`}
          required
        />
      </Col>
      <Col span={12}>
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="tax_invoice_number"
          label={text.taxInvoiceNumberLabel}
          extra={text.taxInvoiceFormHelp}
          revalidates={['tax_invoice_date']}
        />
      </Col>
      <Col span={6}>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="tax_invoice_date"
          label={text.taxInvoiceDateLabel}
          id={`${idPrefix}-tax-invoice-date`}
          onChanged={recheckTaxInvoice}
        />
      </Col>
      <Col span={24}>
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="notes"
          label={text.notesLabel}
          multiline
        />
      </Col>
    </HeaderFields>
  );
}

/** The Termin pembayaran of the Vendor chosen, and what its tax data means for the taxes. */
export function VendorTermAside({
  options,
  saved,
  vendorId,
}: {
  options: Pick<APBillFormOptions, 'vendors'>;
  saved: SavedBill | undefined;
  vendorId: string;
}) {
  const vendor = chosenVendor(options, saved, vendorId);
  const note = [
    ...(vendor.isPkp ? [] : [text.notPkpHelp]),
    ...(vendor.hasNpwp ? [] : [text.noNpwpHelp]),
  ].join('\n');
  return (
    <PaymentTermPanel
      term={vendor.offered?.payment_term}
      text={text}
      note={note === '' ? undefined : note}
      missing={vendorId === '' ? text.termNoVendor : text.termInactiveVendor}
    />
  );
}
