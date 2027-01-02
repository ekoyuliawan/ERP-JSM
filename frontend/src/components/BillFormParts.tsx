import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree';
import { type ReactNode, useRef } from 'react';
import { type FieldValues, type UseFormReturn, useFormState, useWatch } from 'react-hook-form';

import type { APBill, APBillFormOptions } from '../lib/api/client';
import {
  type BillHeaderValues,
  billHeaderForm,
  followBillDates,
  termDueDate,
} from '../lib/billForm';
import { fillValue } from '../lib/documentForm';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { asksFirstDate } from '../lib/taxInvoiceForm';
import { DateField, RefSelect } from './DocumentFormFields';
import { DuplicateBills } from './DuplicateBills';
import { FoldedFields } from './FoldedFields';
import { HeaderField, HeaderFields, HeaderPair } from './HeaderFields';
import { NotesField } from './NotesField';
import { PaymentTermPanel } from './PaymentTermPanel';
import { TextField } from './TextField';

// The header of the Vendor's own bill, which the forms of Tagihan Vendor and Uang Muka Vendor share
// (ADR 0021). Its words are the Tagihan Vendor's.

const text = messages.apBills;

/** What of a saved bill the form reads about its Vendor. */
type SavedBill = Pick<
  APBill,
  'vendor' | 'billed_vendor' | 'vendor_bill_number' | 'duplicates' | 'tax_invoice'
>;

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

interface BillHeaderFieldsProps<Values extends BillHeaderValues> {
  form: UseFormReturn<Values>;
  options: Pick<APBillFormOptions, 'vendors'>;
  saved: SavedBill | undefined;
  /** Makes the inputs' ids unique on the page, e.g. "ap-bill". */
  idPrefix: string;
  /** Said once another Vendor is chosen: its taxes are not this one's. */
  onVendorChosen: () => void;
  /** What the bill is for, as HeaderFields, where that is in the header too: before Catatan. */
  children?: ReactNode;
  /**
   * Folds the Faktur Pajak, which may come later, and Catatan behind Lainnya, so the fields stand
   * on one line and the lines of the bill have the room.
   */
  foldsRare?: boolean;
}

/** The fields of the Vendor's bill itself: who, its number and dates, its Faktur Pajak. */
export function BillHeaderFields<Values extends BillHeaderValues & FieldValues>({
  form: ownForm,
  options,
  saved,
  idPrefix,
  onVendorChosen,
  children,
  foldsRare = false,
}: BillHeaderFieldsProps<Values>) {
  const form = billHeaderForm(ownForm);
  const { control, getValues, trigger } = form;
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
    if (next.changes.posting_date !== undefined) {
      fillValue(form, 'posting_date', next.changes.posting_date);
    }
    if (next.changes.due_date !== undefined) {
      fillValue(form, 'due_date', next.changes.due_date);
    }
  };
  // Nomor and Tanggal Faktur Pajak are filled in together, so each is checked again when the
  // other changes.
  const recheckTaxInvoice = () => {
    if (form.formState.isSubmitted) {
      void trigger(['tax_invoice_number', 'tax_invoice_date', 'tax_invoice_first_date']);
    }
  };
  const taxInvoiceNumber = useWatch({ control, name: 'tax_invoice_number' }).trim();
  const held = saved?.tax_invoice;
  const [vendorId, number] = useWatch({ control, name: ['vendor_id', 'vendor_bill_number'] });
  const duplicates =
    vendorId === saved?.vendor.id && number === saved.vendor_bill_number ? saved.duplicates : [];
  const taxInvoice = (
    <>
      <HeaderField holds="number">
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="tax_invoice_number"
          label={text.taxInvoiceNumberLabel}
          placeholder={text.taxInvoicePlaceholder}
          // Only while the date shows an error: a date not reached yet is not missing until saved.
          revalidates={
            form.formState.errors.tax_invoice_date === undefined ? [] : ['tax_invoice_date']
          }
        />
      </HeaderField>
      <HeaderField>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="tax_invoice_date"
          label={text.taxInvoiceDateLabel}
          id={`${idPrefix}-tax-invoice-date`}
          onChanged={recheckTaxInvoice}
        />
      </HeaderField>
      {asksFirstDate(taxInvoiceNumber, held?.number ?? '') && (
        <HeaderField>
          <DateField
            control={control}
            idPrefix={idPrefix}
            name="tax_invoice_first_date"
            label={text.taxInvoiceFirstDateLabel}
            extra={
              held?.number === taxInvoiceNumber
                ? text.taxInvoiceFirstDateKept(formatDate(held.first_date))
                : text.taxInvoiceFirstDateHelp
            }
            id={`${idPrefix}-tax-invoice-first-date`}
            required={held?.number !== taxInvoiceNumber}
          />
        </HeaderField>
      )}
    </>
  );
  return (
    <HeaderFields>
      <HeaderField holds="name">
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="vendor_id"
          nameOnceChosen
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
      </HeaderField>
      <HeaderField holds="billNumber">
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="vendor_bill_number"
          label={text.billNumberLabel}
          required
          // A refusal of the number stands on the field; the bill holding it is one of these.
          extra={
            duplicates.length === 0 ? undefined : (
              <>
                <span>{text.duplicateUnderField}</span>
                <DuplicateBills duplicates={duplicates} text={text} compact />
              </>
            )
          }
        />
      </HeaderField>
      <HeaderField>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="bill_date"
          label={text.billDateLabel}
          id={`${idPrefix}-date`}
          required
          onChanged={follow}
        />
      </HeaderField>
      <HeaderField>
        <DateField
          posts
          control={control}
          idPrefix={idPrefix}
          name="posting_date"
          label={text.postingDateLabel}
          id={`${idPrefix}-posting-date`}
          required
        />
      </HeaderField>
      <HeaderField>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="due_date"
          label={text.dueDateLabel}
          id={`${idPrefix}-due-date`}
          required
        />
      </HeaderField>
      {foldsRare ? (
        <RareFields form={form}>
          {taxInvoice}
          <HeaderField holds="name">
            <TextField
              control={control}
              idPrefix={idPrefix}
              name="notes"
              label={text.notesLabel}
              multiline
            />
          </HeaderField>
        </RareFields>
      ) : (
        <HeaderPair>{taxInvoice}</HeaderPair>
      )}
      {children}
      {!foldsRare && (
        <NotesField control={control} idPrefix={idPrefix} name="notes" label={text.notesLabel} />
      )}
    </HeaderFields>
  );
}

/** The fields of a bill that are seldom filled in with it, behind Lainnya. */
function RareFields({
  form,
  children,
}: {
  form: UseFormReturn<BillHeaderValues>;
  children: ReactNode;
}) {
  const names = [
    'tax_invoice_number',
    'tax_invoice_date',
    'tax_invoice_first_date',
    'notes',
  ] as const;
  const held = useWatch({ control: form.control, name: names });
  const { errors } = useFormState({ control: form.control, name: names });
  return (
    <FoldedFields
      label={messages.documentForm.moreFields}
      icon={<DotsThreeIcon aria-hidden />}
      isFilled={held.some((value) => value.trim() !== '')}
      isInvalid={names.some((name) => errors[name] !== undefined)}
    >
      <HeaderFields>{children}</HeaderFields>
    </FoldedFields>
  );
}

/** The Termin pembayaran of the Vendor chosen, and what its tax data means for the taxes. */
export function VendorTermAside({
  options,
  saved,
  vendorId,
  discounted,
}: {
  options: Pick<APBillFormOptions, 'vendors'>;
  saved: SavedBill | undefined;
  vendorId: string;
  /** Whether paying it early takes the Termin's discount, which a Uang Muka never does. */
  discounted: boolean;
}) {
  const vendor = chosenVendor(options, saved, vendorId);
  const offered = vendor.offered?.payment_term;
  const term =
    offered === undefined || discounted
      ? offered
      : { id: offered.id, name: offered.name, net_days: offered.net_days };
  const note = [
    ...(vendor.isPkp ? [] : [text.notPkpHelp]),
    ...(vendor.hasNpwp ? [] : [text.noNpwpHelp]),
  ].join('\n');
  return (
    <PaymentTermPanel
      term={term}
      text={text}
      note={note === '' ? undefined : note}
      missing={vendorId === '' ? text.termNoVendor : text.termInactiveVendor}
    />
  );
}
