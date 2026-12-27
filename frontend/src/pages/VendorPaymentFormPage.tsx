import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Col, Typography } from 'antd';
import { useState } from 'react';
import { useWatch } from 'react-hook-form';

import { Amount } from '../components/Amount';
import { NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { TotalFigure } from '../components/DocumentTotals';
import { FilledDocumentForm } from '../components/FilledDocumentForm';
import { FoldedHelp } from '../components/FoldedHelp';
import { FormField } from '../components/FormField';
import { HeaderFields } from '../components/HeaderFields';
import { type LineColumn, LineFigure } from '../components/LineGrid';
import { LoadLines } from '../components/LoadLines';
import { MoneyHeaderFields } from '../components/MoneyHeaderFields';
import { ReadValue } from '../components/ReadValue';
import { RequirePermission } from '../components/RequirePermission';
import { SelectInput } from '../components/SelectInput';
import { SourceNotice } from '../components/SourceNotice';
import { useSourceDocument } from '../hooks/useSourceDocument';
import { useOpenBills, vendorPaymentFormApi } from '../hooks/useVendorPayments';
import type {
  APBill,
  OpenBill,
  VendorPayment,
  VendorPaymentFormOptions,
  VendorPaymentInput,
} from '../lib/api/client';
import { formatDate, isDate, today } from '../lib/dates';
import { lineAt, linePath, moneyHeaderControl } from '../lib/documentForm';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, parseAmount, subtractAmounts } from '../lib/money';
import { apBills, documentPermission, vendorPayments } from '../lib/sourceDocuments';
import {
  billLine,
  emptyVendorLine,
  newVendorPaymentValues,
  totalCash,
  type VendorPaymentValues,
  vendorPaymentFields,
  vendorPaymentFrom,
  vendorPaymentInput,
  vendorPaymentSchema,
  vendorPaymentValues,
} from '../lib/vendorPaymentForm';

const text = messages.vendorPayments;
const editRoute = getRouteApi('/shell/purchasing/payments/$vendorPaymentId/edit');
const newRoute = getRouteApi('/shell/purchasing/payments/new');

type PartProps = DocumentPartProps<VendorPayment, VendorPaymentFormOptions, VendorPaymentValues>;

/** Fills the lines with the bills the Vendor has open on the date, in due-date order. */
function LoadOpenBills({ form, currency, onLinesReplaced }: PartProps) {
  const { control, setValue } = form;
  const vendorId = useWatch({ control, name: 'vendor_id' });
  const date = useWatch({ control, name: 'document_date' });
  const open = useOpenBills(vendorId, date);
  return (
    <LoadLines
      helpId="vendor-payment-load-help"
      label={text.loadOpenBills}
      help={vendorId === '' || !isDate(date) ? text.chooseVendorAndDate : undefined}
      query={open}
      failedText={text.openBillsFailed}
      emptyText={text.noOpenBills}
      onLoad={(bills) => {
        const lines = bills.map((bill) => billLine(bill, currency.minor_unit));
        setValue('lines', lines, { shouldDirty: true });
        onLinesReplaced();
      }}
    >
      <FoldedHelp label={text.linesHelpToggle} help={[text.linesHelp, text.loadOpenBillsHelp]} />
    </LoadLines>
  );
}

function DocumentHeader(props: PartProps) {
  const { form, options, idPrefix, onLinesReplaced } = props;
  const { control, setValue } = form;
  return (
    <>
      <HeaderFields>
        <Col span={12}>
          <RefSelect
            control={control}
            idPrefix={idPrefix}
            name="vendor_id"
            label={text.vendorLabel}
            id="vendor-payment-vendor"
            required
            width="100%"
            offered={options.vendors}
            onChosen={() => {
              // Another Vendor's bills are no use here: the lines start over.
              setValue('lines', [], { shouldDirty: true });
              onLinesReplaced();
            }}
          />
        </Col>
        <MoneyHeaderFields
          control={moneyHeaderControl(control)}
          idPrefix={idPrefix}
          text={text}
          beside={
            <RefSelect
              control={control}
              idPrefix={idPrefix}
              name="cash_account_id"
              label={text.cashAccountLabel}
              id="vendor-payment-cash-account"
              required
              width="100%"
              offered={options.cash_accounts}
            />
          }
          notesSpan={12}
        />
      </HeaderFields>
      <LoadOpenBills {...props} />
    </>
  );
}

type LineCellProps = DocumentLineProps<
  VendorPayment,
  VendorPaymentFormOptions,
  VendorPaymentValues
>;

/**
 * A line beside the bill it pays, as the list of the date filled in has it: what the row holds is
 * what is saved, so nothing read from the list is kept in it. Unknown while the bill is not among
 * the open ones on this date, or the list is not in.
 */
function useLineBill({ form, index }: LineCellProps) {
  const { control } = form;
  const vendorId = useWatch({ control, name: 'vendor_id' });
  const date = useWatch({ control, name: 'document_date' });
  const line = useWatch({ control, name: lineAt(index) });
  const open = useOpenBills(vendorId, date);
  return { line, open, bill: open.data?.find(({ id }: OpenBill) => id === line.ap_bill_id) };
}

/** The bill of a line: chosen among those still open, then shown by its number. */
function BillCell(props: LineCellProps) {
  const { form, currency, idPrefix, index } = props;
  const { control, setValue } = form;
  const { line, open } = useLineBill(props);
  const label = messages.documentForm.inLine(text.billLabel, index + 1);
  const detailsId = `${idPrefix}-bill-${String(index)}-details`;
  const due = line.due_date === '' ? '' : `${text.dueDateLabel} ${formatDate(line.due_date)}`;
  // A bill already on another line is not offered here.
  const taken = new Set(
    useWatch({
      control,
      name: 'lines',
      compute: (lines: VendorPaymentValues['lines']) => lines.map(({ ap_bill_id }) => ap_bill_id),
    }),
  );
  return (
    <FormField control={control} name={linePath(index, 'ap_bill_id')} idPrefix={idPrefix} required>
      {(field, describedBy) =>
        line.ap_bill_id === '' ? (
          <SelectInput
            ref={field.ref}
            aria-label={label}
            value={null}
            placeholder={text.chooseBill}
            style={{ width: '100%' }}
            popupMatchSelectWidth={false}
            suffix={null}
            showSearch={{ optionFilterProp: 'label' }}
            options={(open.data ?? [])
              .filter((bill) => !taken.has(bill.id))
              .map((bill) => ({
                value: bill.id,
                label: text.openBillOption(
                  bill.number,
                  bill.vendor_bill_number,
                  formatAmount(bill.outstanding, currency.minor_unit),
                ),
              }))}
            onChange={(id: string) => {
              const chosen = open.data?.find((bill) => bill.id === id);
              if (chosen !== undefined) {
                const made = billLine(chosen, currency.minor_unit);
                field.onChange(made.ap_bill_id);
                setValue(linePath(index, 'number'), made.number);
                setValue(linePath(index, 'due_date'), made.due_date);
                setValue(linePath(index, 'cash'), made.cash);
              }
            }}
            {...describedBy}
          />
        ) : (
          <>
            {/* Focusable, so an error the server puts on the chosen bill can focus it. */}
            <ReadValue
              ref={field.ref}
              tabIndex={-1}
              aria-label={label}
              title={`${line.number}, ${due}`}
              aria-invalid={describedBy['aria-invalid']}
              aria-describedby={[detailsId, describedBy['aria-describedby']]
                .filter((id) => id !== undefined)
                .join(' ')}
            >
              {line.number}
            </ReadValue>
            <span id={detailsId} hidden>
              {due}
            </span>
          </>
        )
      }
    </FormField>
  );
}

function OutstandingCell(props: LineCellProps) {
  const { bill } = useLineBill(props);
  return bill === undefined ? null : (
    <LineFigure
      label={messages.documentForm.inLine(text.outstandingLabel, props.index + 1)}
      shown={formatAmount(bill.outstanding, props.currency.minor_unit)}
    />
  );
}

function CashCell({ form, currency, idPrefix, index }: LineCellProps) {
  return (
    <NumberInput
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, 'cash')}
      label={text.cashLabel}
      line={index + 1}
      required
      width="100%"
      format={(amount) => formatAmount(amount, currency.minor_unit)}
    />
  );
}

function RemainingCell(props: LineCellProps) {
  const { line, bill } = useLineBill(props);
  if (bill === undefined) {
    return null;
  }
  const remaining = subtractAmounts(bill.outstanding, parseAmount(line.cash) ?? '0');
  const shown = formatAmount(remaining, props.currency.minor_unit);
  return (
    <ReadValue
      aria-label={messages.documentForm.inLine(text.remainingAfterLabel, props.index + 1)}
      title={shown}
    >
      {compareAmounts(remaining, '0') < 0 ? (
        <Typography.Text type="danger">{shown}</Typography.Text>
      ) : (
        <Amount shown={shown} />
      )}
    </ReadValue>
  );
}

const lineColumns: readonly LineColumn<LineCellProps>[] = [
  { key: 'bill', title: text.billLabel, required: true, Cell: BillCell },
  {
    key: 'outstanding',
    title: text.outstandingLabel,
    align: 'end',
    holds: 'figure',
    Cell: OutstandingCell,
  },
  {
    key: 'cash',
    title: text.cashLabel,
    required: true,
    align: 'end',
    holds: 'figure',
    Cell: CashCell,
  },
  {
    key: 'remaining',
    title: text.remainingAfterLabel,
    align: 'end',
    holds: 'figure',
    Cell: RemainingCell,
  },
];

/** The Total Tunai the lines add up to, in the bar: it is computed, never typed. */
function DocumentTotal({ form, currency }: PartProps) {
  const lines = useWatch({ control: form.control, name: 'lines' });
  return (
    <TotalFigure
      id="vendor-payment-total"
      label={text.totalCashLabel}
      amount={totalCash(lines)}
      minorUnit={currency.minor_unit}
    />
  );
}

const vendorPaymentForm: DocumentFormDeclaration<
  VendorPayment,
  VendorPaymentFormOptions,
  VendorPaymentValues,
  VendorPaymentInput
> = {
  document: vendorPayments,
  text,
  idPrefix: 'vendor-payment',
  fetchOptions: vendorPaymentFormApi.fetchOptions,
  create: vendorPaymentFormApi.create,
  update: vendorPaymentFormApi.update,
  resolver: (currency) => zodResolver(vendorPaymentSchema(currency)),
  defaults: (document, day) =>
    document === undefined ? newVendorPaymentValues(day) : vendorPaymentValues(document),
  fields: vendorPaymentFields,
  toInput: vendorPaymentInput,
  emptyLine: emptyVendorLine,
  held: (document) => [document.vendor, document.cash_account],
  focusFirstEmpty: ['vendor_id', 'document_date', 'cash_account_id'],
  Header: DocumentHeader,
  framed: { columns: lineColumns, Total: DocumentTotal },
};

/** The form of a Pembayaran Vendor opened from a Tagihan Vendor, filled from that bill. */
function NewVendorPaymentFrom({ billId }: { billId: string }) {
  const source = useSourceDocument(apBills, billId);
  // The day of the payment, the same for its date and for the bills asked for.
  const [day] = useState(today);
  const open = useOpenBills(source.data?.vendor.id ?? '', day);
  const filledFrom = (
    { bill, bills }: { bill: APBill; bills: OpenBill[] },
    { vendors, currency }: VendorPaymentFormOptions,
  ) => vendorPaymentFrom(bill, vendors, bills, day, currency.minor_unit);
  return (
    <FilledDocumentForm
      form={vendorPaymentForm}
      openedFrom={{ to: apBills.routes.detail(billId), backLabel: text.backToSource }}
      source={{ query: source, notFound: text.sourceNotFound, loadFailed: text.sourceLoadFailed }}
      list={{ query: open, loadFailed: text.openBillsFailed }}
      fill={() => source.data && open.data && { bill: source.data, bills: open.data }}
      values={(from, options) => filledFrom(from, options).values}
      notice={(from, options) => (
        <SourceNotice
          to={apBills.routes.detail(billId)}
          linkLabel={text.openSource}
          {...filledFrom(from, options).notice}
        />
      )}
    />
  );
}

export function NewVendorPaymentPage() {
  const { ap_bill_id } = newRoute.useSearch();
  return ap_bill_id === undefined ? (
    <DocumentFormPage form={vendorPaymentForm} />
  ) : (
    // DocumentFormPage asks the same, but only after NewVendorPaymentFrom has read the bill.
    <RequirePermission permission={documentPermission(vendorPayments, 'create')}>
      <NewVendorPaymentFrom key={ap_bill_id} billId={ap_bill_id} />
    </RequirePermission>
  );
}

export function EditVendorPaymentPage() {
  const { vendorPaymentId } = editRoute.useParams();
  return <DocumentFormPage form={vendorPaymentForm} id={vendorPaymentId} />;
}
