import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Col, Typography } from 'antd';
import { useMemo, useRef } from 'react';
import { type Control, useWatch } from 'react-hook-form';

import { Amount } from '../components/Amount';
import { DateField, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import { HeaderFields } from '../components/HeaderFields';
import { PaymentTermPanel } from '../components/PaymentTermPanel';
import { pricedLineColumns } from '../components/PricedLineColumns';
import { ReadValue } from '../components/ReadValue';
import { TextField } from '../components/TextField';
import { apBillFormApi } from '../hooks/useAPBills';
import {
  type APBillLineValues,
  type APBillValues,
  apBillFields,
  apBillInput,
  apBillSchema,
  apBillValues,
  emptyLine,
  followBillDates,
  newAPBillValues,
  termDueDate,
} from '../lib/apBillForm';
import type { APBill, APBillFormOptions, APBillInput, Currency } from '../lib/api/client';
import { lineAt, linePath } from '../lib/documentForm';
import { type TaxRule, documentTotals, forPayee, previewLine, taxRuleOf } from '../lib/lineTax';
import { messages } from '../lib/messages';
import { formatAmount, subtractAmounts } from '../lib/money';
import { apBills } from '../lib/sourceDocuments';

const text = messages.apBills;
const { inLine } = messages.documentForm;
const editRoute = getRouteApi('/shell/purchasing/bills/$apBillId/edit');

type PartProps = DocumentPartProps<APBill, APBillFormOptions, APBillValues>;

/** What the form knows of the Vendor chosen: as offered, or as the Draf holds one no longer. */
function chosenVendor(options: APBillFormOptions, saved: APBill | undefined, vendorId: string) {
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

function BillHeader({ form, options, saved, idPrefix }: PartProps) {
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
          id="ap-bill-vendor"
          required
          width="100%"
          offered={options.vendors}
          onChosen={() => {
            follow();
            // A Vendor not PKP refuses the Kode Pajak with PPN already on the lines.
            void trigger(getValues('lines').map((_, index) => linePath(index, 'tax_code_id')));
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
          id="ap-bill-date"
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
          id="ap-bill-posting-date"
          required
        />
      </Col>
      <Col span={6}>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="due_date"
          label={text.dueDateLabel}
          id="ap-bill-due-date"
          required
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

/** The Termin pembayaran of the Vendor chosen, and what its tax data means for the lines. */
function BillAside({ form, options, saved }: PartProps) {
  const vendorId = useWatch({ control: form.control, name: 'vendor_id' });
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

type LineCellProps = DocumentLineProps<APBill, APBillFormOptions, APBillValues>;

function AccountCell({ form, options, idPrefix, index }: LineCellProps) {
  return (
    <RefSelect
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, 'account_id')}
      label={text.accountLabel}
      line={index + 1}
      required
      width="100%"
      offered={options.accounts}
    />
  );
}

function rulesOf(options: APBillFormOptions): Map<string, TaxRule> {
  return new Map(options.tax_codes.map((t) => [t.id, taxRuleOf(t)]));
}

function previewOf(
  line: APBillLineValues,
  rules: Map<string, TaxRule>,
  hasNpwp: boolean,
  currency: Currency,
) {
  const rule = rules.get(line.tax_code_id);
  return previewLine(
    line.quantity,
    line.unit_price,
    rule === undefined ? null : forPayee(rule, hasNpwp),
    currency,
  );
}

/** Jumlah of one line, recomputed as the User types. */
function AmountCell({ form, options, currency, index }: LineCellProps) {
  const rules = useMemo(() => rulesOf(options), [options]);
  const line = useWatch({ control: form.control, name: lineAt(index) });
  // The NPWP changes only what is withheld, never the Jumlah.
  const preview = previewOf(line, rules, true, currency);
  return (
    <ReadValue aria-label={inLine(text.amountLabel, index + 1)}>
      {preview !== null && <Amount shown={formatAmount(preview.amount, currency.minor_unit)} />}
    </ReadValue>
  );
}

const lineColumns = pricedLineColumns<APBillValues, LineCellProps>(text, {
  first: {
    key: 'account',
    title: text.accountLabel,
    required: true,
    holds: 'name',
    Cell: AccountCell,
  },
  Amount: AmountCell,
});

/** The totals of the form as the server will work them out, with what is owed to the Vendor. */
function usePreview(
  control: Control<APBillValues>,
  options: APBillFormOptions,
  saved: APBill | undefined,
  currency: Currency,
) {
  const rules = useMemo(() => rulesOf(options), [options]);
  const [vendorId, lines] = useWatch({ control, name: ['vendor_id', 'lines'] });
  const { hasNpwp } = chosenVendor(options, saved, vendorId);
  const totals = documentTotals(lines.map((line) => previewOf(line, rules, hasNpwp, currency)));
  return { ...totals, netPayable: subtractAmounts(totals.total, totals.estimatedPph23) };
}

function BillTotals({ form, options, saved, currency }: PartProps) {
  const totals = usePreview(form.control, options, saved, currency);
  return (
    <DocumentTotals
      minorUnit={currency.minor_unit}
      rows={[
        { id: 'ap-bill-subtotal', label: text.subtotalLabel, amount: totals.subtotal },
        { id: 'ap-bill-total-dpp', label: text.totalDppLabel, amount: totals.totalDpp },
        { id: 'ap-bill-total-ppn', label: text.totalPpnLabel, amount: totals.totalPpn },
        { id: 'ap-bill-total', label: text.totalLabel, amount: totals.total },
        { id: 'ap-bill-total-pph23', label: text.totalPph23Label, amount: totals.estimatedPph23 },
      ]}
    >
      <Typography.Text type="secondary">{text.previewHelp}</Typography.Text>
    </DocumentTotals>
  );
}

/** The Utang ke Vendor, in the bar; the saved bill shows the server's own number. */
function BillNetPayable({ form, options, saved, currency }: PartProps) {
  const totals = usePreview(form.control, options, saved, currency);
  return (
    <TotalFigure
      id="ap-bill-net-payable"
      label={text.netPayableLabel}
      amount={totals.netPayable}
      minorUnit={currency.minor_unit}
    />
  );
}

const apBillForm: DocumentFormDeclaration<APBill, APBillFormOptions, APBillValues, APBillInput> = {
  document: apBills,
  text,
  idPrefix: 'ap-bill',
  fetchOptions: apBillFormApi.fetchOptions,
  create: apBillFormApi.create,
  update: apBillFormApi.update,
  resolver: (_, options) => zodResolver(apBillSchema(options)),
  defaults: (bill, day) => (bill === undefined ? newAPBillValues(day) : apBillValues(bill)),
  fields: apBillFields,
  toInput: apBillInput,
  emptyLine,
  held: (bill) => [
    bill.vendor,
    ...bill.lines.flatMap((line) => [line.account, line.tax_code, line.cost_center]),
  ],
  focusFirstEmpty: ['vendor_id', 'vendor_bill_number', 'bill_date'],
  Header: BillHeader,
  framed: { columns: lineColumns, Aside: BillAside, Total: BillNetPayable },
  Totals: BillTotals,
};

export function NewAPBillPage() {
  return <DocumentFormPage form={apBillForm} />;
}

export function EditAPBillPage() {
  const { apBillId } = editRoute.useParams();
  return <DocumentFormPage form={apBillForm} id={apBillId} />;
}
