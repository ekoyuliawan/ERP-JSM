import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Col, Flex, theme } from 'antd';
import { useState } from 'react';
import { useWatch } from 'react-hook-form';

import { NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import { FilledDocumentForm } from '../components/FilledDocumentForm';
import { FoldedHelp } from '../components/FoldedHelp';
import { FormField } from '../components/FormField';
import { HeaderFields } from '../components/HeaderFields';
import { type LineColumn, LineFigure } from '../components/LineGrid';
import { LoadLines } from '../components/LoadLines';
import { MoneyHeaderFields } from '../components/MoneyHeaderFields';
import { ReadValue } from '../components/ReadValue';
import { RemainingFigure } from '../components/RemainingFigure';
import { RequirePermission } from '../components/RequirePermission';
import { SelectInput } from '../components/SelectInput';
import { SettledWarning } from '../components/SettledWarning';
import { SourceNotice } from '../components/SourceNotice';
import { useSourceDocument } from '../hooks/useSourceDocument';
import { useOpenBills, vendorPaymentFormApi } from '../hooks/useVendorPayments';
import type {
  OpenBill,
  VendorPayment,
  VendorPaymentFormOptions,
  VendorPaymentInput,
} from '../lib/api/client';
import { formatDate, isDate, today } from '../lib/dates';
import { lineAt, linePath, moneyHeaderControl } from '../lib/documentForm';
import { messages } from '../lib/messages';
import {
  compareAmounts,
  formatAmount,
  parseAmount,
  subtractAmounts,
  sumAmounts,
} from '../lib/money';
import {
  apBills,
  documentPermission,
  type SourceDocumentAdapter,
  vendorDeposits,
  vendorPayments,
} from '../lib/sourceDocuments';
import {
  billLine,
  discountOf,
  emptyVendorLine,
  hasFee,
  newVendorPaymentValues,
  totalCash,
  totalDiscount,
  type PayableDocument,
  type SourceText,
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

/**
 * The Biaya transfer the company bears, on top of the Tunai that leaves the Rekening: a row of the
 * header fields, all empty for none, so the lines stay in sight.
 */
function TransferFeeFields({ form, options, idPrefix, currency }: PartProps) {
  const { control } = form;
  const [fee_account_id, fee_amount, fee_cost_center_id] = useWatch({
    control,
    name: ['fee_account_id', 'fee_amount', 'fee_cost_center_id'],
  });
  const charged = hasFee({ fee_account_id, fee_amount, fee_cost_center_id });
  return (
    <>
      <Col span={12}>
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="fee_account_id"
          label={text.feeAccountLabel}
          id="vendor-payment-fee-account"
          required={charged}
          width="100%"
          offered={options.fee_accounts}
          clearable
        />
      </Col>
      <Col span={6}>
        <NumberInput
          control={control}
          idPrefix={idPrefix}
          name="fee_amount"
          label={text.feeAmountLabel}
          id="vendor-payment-fee-amount"
          required={charged}
          width="100%"
          format={(amount) => formatAmount(amount, currency.minor_unit)}
        />
      </Col>
      <Col span={6}>
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="fee_cost_center_id"
          label={text.feeCostCenterLabel}
          id="vendor-payment-fee-cost-center"
          width="100%"
          offered={options.cost_centers}
          clearable
        />
      </Col>
    </>
  );
}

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
        <TransferFeeFields {...props} />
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
  return { line, open, bill: open.data?.find(({ id }: OpenBill) => id === line.bill_id) };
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
      compute: (lines: VendorPaymentValues['lines']) => lines.map(({ bill_id }) => bill_id),
    }),
  );
  return (
    <FormField control={control} name={linePath(index, 'bill_id')} idPrefix={idPrefix} required>
      {(field, describedBy) =>
        line.bill_id === '' ? (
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
                field.onChange(made.bill_id);
                setValue(linePath(index, 'bill_kind'), made.bill_kind);
                setValue(linePath(index, 'number'), made.number);
                setValue(linePath(index, 'due_date'), made.due_date);
                setValue(linePath(index, 'cash'), made.cash);
                setValue(linePath(index, 'discount'), made.discount);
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

function DiscountCell({ form, currency, idPrefix, index }: LineCellProps) {
  return (
    <NumberInput
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, 'discount')}
      label={text.discountLabel}
      line={index + 1}
      width="100%"
      format={(amount) => formatAmount(amount, currency.minor_unit)}
      // An empty Potongan counts as none.
      placeholder="0"
    />
  );
}

function RemainingCell(props: LineCellProps) {
  const { line, bill } = useLineBill(props);
  if (bill === undefined) {
    return null;
  }
  const remaining = subtractAmounts(
    subtractAmounts(bill.outstanding, discountOf(line)),
    parseAmount(line.cash) ?? '0',
  );
  return (
    <RemainingFigure
      label={messages.documentForm.inLine(text.remainingAfterLabel, props.index + 1)}
      remaining={remaining}
      currency={props.currency}
    />
  );
}

/** A Potongan that differs from what the Termin gives on this date: told, never refused. */
function LineWarnings(props: LineCellProps) {
  const { line, bill } = useLineBill(props);
  const { token } = theme.useToken();
  return (
    <Flex gap={token.marginMD} wrap>
      <SettledWarning
        type="warning"
        message={
          bill === undefined || compareAmounts(discountOf(line), bill.discount) === 0
            ? null
            : text.discountDiffers(formatAmount(bill.discount, props.currency.minor_unit))
        }
      />
    </Flex>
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
    key: 'discount',
    title: text.discountLabel,
    align: 'end',
    holds: 'deduction',
    Cell: DiscountCell,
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

/** What the lines and the Biaya transfer add up to: what is settled and what leaves the Rekening. */
function DocumentSummary({ form, currency }: PartProps) {
  const { control } = form;
  const lines = useWatch({ control, name: 'lines' });
  const feeAmount = useWatch({ control, name: 'fee_amount' });
  const cash = totalCash(lines);
  const discount = totalDiscount(lines);
  const fee = parseAmount(feeAmount) ?? '0';
  return (
    <DocumentTotals
      minorUnit={currency.minor_unit}
      rows={[
        { id: 'vendor-payment-discount', label: text.discountTotalLabel, amount: discount },
        {
          id: 'vendor-payment-settled',
          label: text.settledTotalLabel,
          amount: sumAmounts([cash, discount]),
        },
        { id: 'vendor-payment-fee', label: text.feeLabel, amount: fee },
        { id: 'vendor-payment-outflow', label: text.outflowLabel, amount: sumAmounts([cash, fee]) },
      ]}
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
  held: (document) => [
    document.vendor,
    document.cash_account,
    document.fee_account,
    document.fee_cost_center,
  ],
  focusFirstEmpty: ['vendor_id', 'document_date', 'cash_account_id'],
  Header: DocumentHeader,
  framed: { columns: lineColumns, Note: LineWarnings, Total: DocumentTotal },
  Totals: DocumentSummary,
};

/** The form of a Pembayaran Vendor opened from a document of a Vendor's bill, filled from it. */
function NewVendorPaymentFrom<Bill extends PayableDocument>({
  document,
  words,
  billId,
}: {
  document: SourceDocumentAdapter<Bill>;
  words: SourceText;
  billId: string;
}) {
  const source = useSourceDocument(document, billId);
  // The day of the payment, the same for its date and for the bills asked for.
  const [day] = useState(today);
  const open = useOpenBills(source.data?.vendor.id ?? '', day);
  const filledFrom = (
    { bill, bills }: { bill: Bill; bills: OpenBill[] },
    { vendors, currency }: VendorPaymentFormOptions,
  ) => vendorPaymentFrom(bill, words, vendors, bills, day, currency.minor_unit);
  return (
    <FilledDocumentForm
      form={vendorPaymentForm}
      openedFrom={{ to: document.routes.detail(billId), backLabel: words.backToSource }}
      source={{ query: source, notFound: words.sourceNotFound, loadFailed: words.sourceLoadFailed }}
      list={{ query: open, loadFailed: text.openBillsFailed }}
      fill={() => source.data && open.data && { bill: source.data, bills: open.data }}
      values={(from, options) => filledFrom(from, options).values}
      notice={(from, options) => (
        <SourceNotice
          to={document.routes.detail(billId)}
          linkLabel={words.openSource}
          {...filledFrom(from, options).notice}
        />
      )}
    />
  );
}

export function NewVendorPaymentPage() {
  const { ap_bill_id, vendor_deposit_id } = newRoute.useSearch();
  const opened =
    ap_bill_id !== undefined ? (
      <NewVendorPaymentFrom key={ap_bill_id} document={apBills} words={text} billId={ap_bill_id} />
    ) : (
      vendor_deposit_id !== undefined && (
        <NewVendorPaymentFrom
          key={vendor_deposit_id}
          document={vendorDeposits}
          words={text.depositSource}
          billId={vendor_deposit_id}
        />
      )
    );
  return opened === false ? (
    <DocumentFormPage form={vendorPaymentForm} />
  ) : (
    // DocumentFormPage asks the same, but only after NewVendorPaymentFrom has read the bill.
    <RequirePermission permission={documentPermission(vendorPayments, 'create')}>
      {opened}
    </RequirePermission>
  );
}

export function EditVendorPaymentPage() {
  const { vendorPaymentId } = editRoute.useParams();
  return <DocumentFormPage form={vendorPaymentForm} id={vendorPaymentId} />;
}
