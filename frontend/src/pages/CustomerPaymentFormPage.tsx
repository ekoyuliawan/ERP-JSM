import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Col, Flex, Select, Typography, theme } from 'antd';
import { type Control, useWatch } from 'react-hook-form';

import { Amount } from '../components/Amount';
import { NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { FormField } from '../components/FormField';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import { HeaderFields } from '../components/HeaderFields';
import type { LineColumn } from '../components/LineGrid';
import { LoadFailed } from '../components/LoadFailed';
import { LoadLines } from '../components/LoadLines';
import { MoneyHeaderFields } from '../components/MoneyHeaderFields';
import { useCustomerCredit } from '../hooks/useCustomerCredit';
import { customerPaymentFormApi, useOpenInvoices } from '../hooks/useCustomerPayments';
import { useLoadFailure } from '../hooks/useLoadFailure';
import type {
  CustomerPayment,
  CustomerPaymentFormOptions,
  CustomerPaymentInput,
} from '../lib/api/client';
import {
  type CustomerPaymentValues,
  allocatedCash,
  cashDifference,
  creditUsedOf,
  creditUsedTotal,
  customerPaymentFields,
  customerPaymentInput,
  customerPaymentSchema,
  customerPaymentValues,
  discountOf,
  discountTotal,
  emptyLine,
  expectedDeductions,
  linesForOpenInvoices,
  newCustomerPaymentValues,
  withheldOf,
  withheldTotal,
} from '../lib/customerPaymentForm';
import { formatDate, isDate } from '../lib/dates';
import { lineAt, linePath, moneyHeaderControl } from '../lib/documentForm';
import { messages } from '../lib/messages';
import {
  compareAmounts,
  formatAmount,
  isPositive,
  optionalAmount,
  parseAmount,
  subtractAmounts,
} from '../lib/money';
import { customerPayments } from '../lib/sourceDocuments';

const text = messages.customerPayments;
const editRoute = getRouteApi('/shell/sales/customer-payments/$customerPaymentId/edit');

type PartProps = DocumentPartProps<
  CustomerPayment,
  CustomerPaymentFormOptions,
  CustomerPaymentValues
>;

/** Fills the lines with the invoices the Pelanggan has open on the date, in due-date order. */
function LoadOpenInvoices({ form, currency, onLinesReplaced }: PartProps) {
  const { control, getValues, setValue } = form;
  const customerId = useWatch({ control, name: 'customer_id' });
  const date = useWatch({ control, name: 'document_date' });
  const open = useOpenInvoices(customerId, date);
  return (
    <LoadLines
      helpId="customer-payment-load-help"
      label={text.loadOpenInvoices}
      help={
        customerId === '' || !isDate(date) ? text.chooseCustomerAndDate : text.loadOpenInvoicesHelp
      }
      query={open}
      failedText={text.openInvoicesFailed}
      emptyText={text.noOpenInvoices}
      onLoad={(invoices) => {
        const lines = linesForOpenInvoices(
          invoices,
          getValues('cash_received'),
          currency.minor_unit,
        );
        setValue('lines', lines, { shouldDirty: true });
        onLinesReplaced();
        if (parseAmount(getValues('cash_received')) === null) {
          setValue('cash_received', formatAmount(allocatedCash(lines), currency.minor_unit), {
            shouldDirty: true,
          });
        }
      }}
    />
  );
}

function DocumentHeader(props: PartProps) {
  const { form, options, idPrefix, currency, onLinesReplaced } = props;
  const { control, setValue } = form;
  return (
    <>
      <HeaderFields>
        <Col span={12}>
          <RefSelect
            control={control}
            idPrefix={idPrefix}
            name="customer_id"
            label={text.customerLabel}
            id="customer-payment-customer"
            required
            width="100%"
            offered={options.customers}
            onChosen={() => {
              // Another Pelanggan's invoices are no use here: the lines start over.
              setValue('lines', [], { shouldDirty: true });
              onLinesReplaced();
            }}
          />
        </Col>
        <Col span={12}>
          <RefSelect
            control={control}
            idPrefix={idPrefix}
            name="cash_account_id"
            label={text.cashAccountLabel}
            id="customer-payment-cash-account"
            required
            width="100%"
            offered={options.cash_accounts}
          />
        </Col>
        <MoneyHeaderFields
          control={moneyHeaderControl(control)}
          idPrefix={idPrefix}
          text={text}
          beside={
            <NumberInput
              control={control}
              idPrefix={idPrefix}
              name="cash_received"
              label={text.cashReceivedLabel}
              id="customer-payment-cash-received"
              required
              width="100%"
              format={(amount) => formatAmount(amount, currency.minor_unit)}
            />
          }
          notesSpan={24}
        />
      </HeaderFields>
      <Typography.Paragraph type="secondary">{text.linesHelp}</Typography.Paragraph>
      <LoadOpenInvoices {...props} />
    </>
  );
}

type LineCellProps = DocumentLineProps<
  CustomerPayment,
  CustomerPaymentFormOptions,
  CustomerPaymentValues
>;

/**
 * A line beside the invoice it settles, as the list of the date filled in has it: what the row
 * holds is what is saved, so nothing read from the list is kept in it. Unknown while the invoice
 * is not among the open ones on this date, or the list is not in.
 */
function useLineInvoice({ form, index }: LineCellProps) {
  const { control } = form;
  const customerId = useWatch({ control, name: 'customer_id' });
  const date = useWatch({ control, name: 'document_date' });
  const line = useWatch({ control, name: lineAt(index) });
  const open = useOpenInvoices(customerId, date);
  return { line, open, invoice: open.data?.find(({ id }) => id === line.invoice_id) };
}

/** The invoice of a line: chosen among those still open, then shown by its number. */
function InvoiceCell(props: LineCellProps) {
  const { form, currency, idPrefix, index } = props;
  const { control, getValues, setValue } = form;
  const { line, open } = useLineInvoice(props);
  const label = messages.documentForm.inLine(text.invoiceLabel, index + 1);
  const detailsId = `${idPrefix}-invoice-${String(index)}-details`;
  const due = line.due_date === '' ? '' : `, ${text.dueDateLabel} ${formatDate(line.due_date)}`;
  const details = `${text.invoiceKind[line.invoice_kind]}${due}`;
  // An invoice already on another line is not offered here.
  const taken = new Set(getValues('lines').map(({ invoice_id }) => invoice_id));
  return (
    <FormField control={control} name={linePath(index, 'invoice_id')} idPrefix={idPrefix} required>
      {(field, describedBy) =>
        line.invoice_id === '' ? (
          <Select
            ref={field.ref}
            aria-label={label}
            placeholder={text.chooseInvoice}
            style={{ width: '100%' }}
            popupMatchSelectWidth={false}
            suffix={null}
            showSearch={{ optionFilterProp: 'label' }}
            options={(open.data ?? [])
              .filter((invoice) => !taken.has(invoice.id))
              .map((invoice) => ({
                value: invoice.id,
                label: text.openInvoiceOption(
                  invoice.number,
                  text.invoiceKind[invoice.kind],
                  formatAmount(invoice.outstanding, currency.minor_unit),
                ),
              }))}
            onChange={(id: string) => {
              const chosen = open.data?.find((invoice) => invoice.id === id);
              if (chosen !== undefined) {
                field.onChange(chosen.id);
                setValue(linePath(index, 'invoice_kind'), chosen.kind);
                setValue(linePath(index, 'number'), chosen.number);
                setValue(linePath(index, 'due_date'), chosen.due_date);
                const { discount, withheld } = expectedDeductions(chosen);
                setValue(
                  linePath(index, 'discount'),
                  optionalAmount(discount, currency.minor_unit),
                );
                setValue(
                  linePath(index, 'pph23_withheld'),
                  optionalAmount(withheld, currency.minor_unit),
                );
              }
            }}
            {...describedBy}
          />
        ) : (
          <>
            {/* Focusable, so an error the server puts on the chosen invoice can focus it. */}
            <output
              ref={field.ref}
              tabIndex={-1}
              aria-label={label}
              title={`${line.number} (${text.invoiceKind[line.invoice_kind]})${due}`}
              aria-invalid={describedBy['aria-invalid']}
              aria-describedby={[detailsId, describedBy['aria-describedby']]
                .filter((id) => id !== undefined)
                .join(' ')}
            >
              {line.number}
            </output>
            <span id={detailsId} hidden>
              {details}
            </span>
          </>
        )
      }
    </FormField>
  );
}

/** An amount a line only shows. */
function LineFigure({ label, shown }: { label: string; shown: string }) {
  return (
    <output aria-label={label} title={shown}>
      <Amount shown={shown} />
    </output>
  );
}

function OutstandingCell(props: LineCellProps) {
  const { invoice } = useLineInvoice(props);
  return invoice === undefined ? null : (
    <LineFigure
      label={messages.documentForm.inLine(text.outstandingLabel, props.index + 1)}
      shown={formatAmount(invoice.outstanding, props.currency.minor_unit)}
    />
  );
}

/** One of the amounts typed on a line. */
function AmountCell({
  form,
  currency,
  idPrefix,
  index,
  name,
  label,
  required = false,
}: LineCellProps & {
  name: 'cash' | 'discount' | 'pph23_withheld' | 'credit_used';
  label: string;
  required?: boolean;
}) {
  return (
    <NumberInput
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, name)}
      label={label}
      line={index + 1}
      required={required}
      width="100%"
      format={(amount) => formatAmount(amount, currency.minor_unit)}
      // An empty potongan counts as none; its column is too narrow to repeat its name.
      {...(name !== 'cash' && { placeholder: '0' })}
    />
  );
}

/** What is left of the invoice once this row's Tunai and deductions settle their part. */
function remainingAfter(outstanding: string, cash: string, deductions: readonly string[]): string {
  return deductions.reduce(subtractAmounts, subtractAmounts(outstanding, parseAmount(cash) ?? '0'));
}

function RemainingCell(props: LineCellProps) {
  const { line, invoice } = useLineInvoice(props);
  if (invoice === undefined) {
    return null;
  }
  const remaining = remainingAfter(invoice.outstanding, line.cash, [
    discountOf(line),
    withheldOf(line),
    creditUsedOf(line),
  ]);
  const shown = formatAmount(remaining, props.currency.minor_unit);
  return (
    <output
      aria-label={messages.documentForm.inLine(text.remainingAfterLabel, props.index + 1)}
      title={shown}
    >
      {compareAmounts(remaining, '0') < 0 ? (
        <Typography.Text type="danger">{shown}</Typography.Text>
      ) : (
        <Amount shown={shown} />
      )}
    </output>
  );
}

/** A figure of a row that differs from what was expected of it: told, never refused. */
function LineWarnings(props: LineCellProps) {
  const { line, invoice } = useLineInvoice(props);
  const { token } = theme.useToken();
  if (invoice === undefined) {
    return null;
  }
  const format = (amount: string) => formatAmount(amount, props.currency.minor_unit);
  // What loading the invoice on this date would fill in.
  const termDiscount = expectedDeductions(invoice).discount;
  const warnings = [
    ...(compareAmounts(discountOf(line), termDiscount) === 0
      ? []
      : [text.discountDiffers(format(termDiscount))]),
    ...(compareAmounts(withheldOf(line), invoice.estimated_pph23) === 0
      ? []
      : [text.pph23Differs(format(invoice.estimated_pph23))]),
  ];
  return warnings.length === 0 ? null : (
    <Flex gap={token.marginMD} wrap>
      {warnings.map((warning) => (
        <Typography.Text key={warning} type="warning" role="status">
          {warning}
        </Typography.Text>
      ))}
    </Flex>
  );
}

const lineColumns: readonly LineColumn<LineCellProps>[] = [
  { key: 'invoice', title: text.invoiceLabel, required: true, Cell: InvoiceCell },
  {
    key: 'outstanding',
    title: text.outstandingLabel,
    align: 'end',
    holdsFigure: true,
    Cell: OutstandingCell,
  },
  {
    key: 'cash',
    title: text.cashLabel,
    required: true,
    align: 'end',
    holdsFigure: true,
    Cell: (props) => <AmountCell {...props} name="cash" label={text.cashLabel} required />,
  },
  {
    key: 'discount',
    title: text.discountLabel,
    align: 'end',
    width: 'var(--ant-deduction-column-width)',
    Cell: (props) => <AmountCell {...props} name="discount" label={text.discountLabel} />,
  },
  {
    key: 'pph23',
    title: text.pph23Label,
    align: 'end',
    width: 'var(--ant-deduction-column-width)',
    Cell: (props) => <AmountCell {...props} name="pph23_withheld" label={text.pph23Label} />,
  },
  {
    key: 'credit-used',
    title: text.creditUsedLabel,
    align: 'end',
    width: 'var(--ant-deduction-column-width)',
    Cell: (props) => <AmountCell {...props} name="credit_used" label={text.creditUsedLabel} />,
  },
  {
    key: 'remaining',
    title: text.remainingAfterLabel,
    align: 'end',
    holdsFigure: true,
    Cell: RemainingCell,
  },
];

interface TotalProps {
  control: Control<CustomerPaymentValues>;
  minorUnit: number;
}

/**
 * What the rows typed so far add up to against the Tunai received: Ajukan needs the Tunai received
 * to reach the Tunai of the rows, and what it exceeds them by is the Lebih bayar, which becomes
 * Kredit Pelanggan. The Kredit Pelanggan the Pelanggan has available is shown beside the Kredit
 * dipakai, which may not exceed it.
 */
function PreviewTotals({ control, minorUnit }: TotalProps) {
  const lines = useWatch({ control, name: 'lines' });
  const received = useWatch({ control, name: 'cash_received' });
  const customerId = useWatch({ control, name: 'customer_id' });
  const date = useWatch({ control, name: 'document_date' });
  const credit = useCustomerCredit(customerId, date);
  // Kept while Coba lagi loads it again, so the button stays where the User pressed it.
  const creditFailure = useLoadFailure(credit);
  const allocated = allocatedCash(lines);
  const difference = cashDifference(received, lines);
  const overpayment = isPositive(difference) ? difference : '0';
  const creditUsed = creditUsedTotal(lines);
  const available = credit.data?.available;
  const format = (amount: string) => formatAmount(amount, minorUnit);
  const rows = [
    { id: 'customer-payment-allocated', label: text.allocatedLabel, amount: allocated },
    {
      id: 'customer-payment-discount',
      label: text.discountTotalLabel,
      amount: discountTotal(lines),
    },
    { id: 'customer-payment-pph23', label: text.pph23TotalLabel, amount: withheldTotal(lines) },
    { id: 'customer-payment-credit-used', label: text.creditUsedTotalLabel, amount: creditUsed },
    { id: 'customer-payment-difference', label: text.differenceLabel, amount: difference },
    { id: 'customer-payment-overpayment', label: text.overpaymentLabel, amount: overpayment },
    ...(available === undefined
      ? []
      : [
          {
            id: 'customer-payment-credit-available',
            label: text.creditAvailableLabel,
            amount: available,
          },
        ]),
  ];
  return (
    <DocumentTotals rows={rows} minorUnit={minorUnit}>
      {creditFailure !== null && <LoadFailed message={text.creditFailed} retry={[credit]} />}
      {isPositive(overpayment) && (
        <Typography.Text type="warning" role="status">
          {text.overpaymentWarning(format(overpayment))}
        </Typography.Text>
      )}
      {compareAmounts(difference, '0') < 0 && (
        <Typography.Text type="danger" role="status">
          {text.cashShort(format(subtractAmounts('0', difference)))}
        </Typography.Text>
      )}
      {available !== undefined && compareAmounts(creditUsed, available) > 0 && (
        <Typography.Text type="danger" role="status">
          {text.creditExceeds(format(available))}
        </Typography.Text>
      )}
    </DocumentTotals>
  );
}

function DocumentSummary({ form, currency }: PartProps) {
  return <PreviewTotals control={form.control} minorUnit={currency.minor_unit} />;
}

/** The Tunai diterima as the Total in the bar, as the payment's page leads with it. */
function DocumentTotal({ form, currency }: PartProps) {
  const received = useWatch({ control: form.control, name: 'cash_received' });
  return (
    <TotalFigure
      id="customer-payment-total"
      label={text.cashReceivedLabel}
      amount={parseAmount(received) ?? '0'}
      minorUnit={currency.minor_unit}
    />
  );
}

const customerPaymentForm: DocumentFormDeclaration<
  CustomerPayment,
  CustomerPaymentFormOptions,
  CustomerPaymentValues,
  CustomerPaymentInput
> = {
  document: customerPayments,
  text,
  idPrefix: 'customer-payment',
  fetchOptions: customerPaymentFormApi.fetchOptions,
  create: customerPaymentFormApi.create,
  update: customerPaymentFormApi.update,
  resolver: (currency) => zodResolver(customerPaymentSchema(currency)),
  defaults: (document, day) =>
    document === undefined ? newCustomerPaymentValues(day) : customerPaymentValues(document),
  fields: customerPaymentFields,
  toInput: customerPaymentInput,
  emptyLine,
  held: (document) => [document.customer, document.cash_account],
  Header: DocumentHeader,
  framed: { columns: lineColumns, Note: LineWarnings, Total: DocumentTotal },
  Totals: DocumentSummary,
};

export function NewCustomerPaymentPage() {
  return <DocumentFormPage form={customerPaymentForm} />;
}

export function EditCustomerPaymentPage() {
  const { customerPaymentId } = editRoute.useParams();
  return <DocumentFormPage form={customerPaymentForm} id={customerPaymentId} />;
}
