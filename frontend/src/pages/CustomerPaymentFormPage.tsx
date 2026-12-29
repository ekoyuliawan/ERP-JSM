import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { createContext, useContext, useMemo, useState } from 'react';
import { type Control, useWatch } from 'react-hook-form';

import { NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { FilledDocumentForm } from '../components/FilledDocumentForm';
import { openedFor } from '../components/openedFor';
import { FoldedHelp } from '../components/FoldedHelp';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import { HeaderField, HeaderFields } from '../components/HeaderFields';
import { LineAmount } from '../components/LineAmount';
import { LineDocumentCell } from '../components/LineDocumentCell';
import type { LineColumn } from '../components/LineGrid';
import { LineWarnings } from '../components/LineWarnings';
import { LoadFailed } from '../components/LoadFailed';
import { LoadLines } from '../components/LoadLines';
import { MoneyHeaderFields } from '../components/MoneyHeaderFields';
import { RemainingFigure } from '../components/RemainingFigure';
import { RequirePermission } from '../components/RequirePermission';
import { SettledWarning } from '../components/SettledWarning';
import { SourceNotice } from '../components/SourceNotice';
import { useCustomerCredit } from '../hooks/useCustomerCredit';
import { customerPaymentFormApi, useOpenInvoices } from '../hooks/useCustomerPayments';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { useFollowingCash } from '../hooks/useFollowingCash';
import { useSourceDocument } from '../hooks/useSourceDocument';
import type {
  CustomerDeposit,
  CustomerPayment,
  CustomerPaymentFormOptions,
  CustomerPaymentInput,
  OpenInvoice,
  SalesInvoice,
} from '../lib/api/client';
import {
  allocatedCash,
  cashDifference,
  chosenLine,
  creditUsedTotal,
  type CustomerBill,
  type CustomerBillText,
  customerPaymentFields,
  customerPaymentFrom,
  customerPaymentInput,
  customerPaymentSchema,
  type CustomerPaymentValues,
  customerPaymentValues,
  discountOf,
  discountTotal,
  emptyLine,
  expectedDeductions,
  followingCash,
  leftAfterDeductions,
  linesForOpenInvoices,
  newCustomerPaymentValues,
  withheldOf,
  withheldTotal,
} from '../lib/customerPaymentForm';
import { formatDate, isDate, today } from '../lib/dates';
import { emptyLines, fillValue, lineAt, linePath, moneyHeaderControl } from '../lib/documentForm';
import { messages } from '../lib/messages';
import {
  compareAmounts,
  formatAmount,
  isPositive,
  parseAmount,
  subtractAmounts,
} from '../lib/money';
import {
  customerDeposits,
  customerPayments,
  documentPermission,
  salesInvoices,
  type SourceDocumentAdapter,
} from '../lib/sourceDocuments';

const text = messages.customerPayments;
const editRoute = getRouteApi('/shell/sales/customer-payments/$customerPaymentId/edit');
const newRoute = getRouteApi('/shell/sales/customer-payments/new');

type PartProps = DocumentPartProps<
  CustomerPayment,
  CustomerPaymentFormOptions,
  CustomerPaymentValues
>;

/**
 * On a form opened from a Faktur Penjualan, the invoice whose line's Tunai still follows the Tunai
 * diterima: none once the User types that Tunai or a second line comes in.
 */
const CashFollows = createContext<{ invoiceId: string | undefined; stop: () => void }>({
  invoiceId: undefined,
  stop: () => undefined,
});

/** Fills in the Tunai of the line while it is the only one and still follows; draws nothing. */
function FollowingCash({ form, currency }: PartProps) {
  const { invoiceId, stop } = useContext(CashFollows);
  const { control } = form;
  const customerId = useWatch({ control, name: 'customer_id' });
  const date = useWatch({ control, name: 'document_date' });
  const received = useWatch({ control, name: 'cash_received' });
  const lines = useWatch({ control, name: 'lines' });
  const open = useOpenInvoices(customerId, date);
  const [line, ...others] = lines;
  const invoice = open.data?.find(({ id }) => id === invoiceId);
  useFollowingCash(
    form,
    line !== undefined && others.length === 0 && invoice?.id === line.invoice_id
      ? {
          cash: followingCash(invoice.outstanding, line, received, currency.minor_unit),
          from: JSON.stringify([
            date,
            received,
            line.invoice_id,
            line.discount,
            line.pph23_withheld,
            line.credit_used,
          ]),
        }
      : undefined,
    stop,
  );
  return null;
}

/** Fills the lines with the invoices the Pelanggan has open on the date, in due-date order. */
function LoadOpenInvoices({ form, currency, onLinesReplaced }: PartProps) {
  const { control, getValues } = form;
  const customerId = useWatch({ control, name: 'customer_id' });
  const date = useWatch({ control, name: 'document_date' });
  const open = useOpenInvoices(customerId, date);
  return (
    <LoadLines
      helpId="customer-payment-load-help"
      label={text.loadOpenInvoices}
      help={customerId === '' || !isDate(date) ? text.chooseCustomerAndDate : undefined}
      query={open}
      failedText={text.openInvoicesFailed}
      emptyText={text.noOpenInvoices}
      onLoad={(invoices) => {
        const lines = linesForOpenInvoices(
          invoices,
          getValues('cash_received'),
          currency.minor_unit,
        );
        fillValue(form, 'lines', lines);
        onLinesReplaced();
        if (parseAmount(getValues('cash_received')) === null) {
          fillValue(form, 'cash_received', formatAmount(allocatedCash(lines), currency.minor_unit));
        }
      }}
    >
      <FoldedHelp label={text.linesHelpToggle} help={[text.linesHelp, text.loadOpenInvoicesHelp]} />
    </LoadLines>
  );
}

function DocumentHeader(props: PartProps) {
  const { form, options, idPrefix, currency, onLinesReplaced } = props;
  const { control } = form;
  return (
    <>
      <HeaderFields>
        <HeaderField holds="name">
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
              emptyLines(form);
              onLinesReplaced();
            }}
          />
        </HeaderField>
        <HeaderField holds="account">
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
        </HeaderField>
        <MoneyHeaderFields
          control={moneyHeaderControl(control)}
          idPrefix={idPrefix}
          text={text}
          beside={
            <HeaderField holds="amount">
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
            </HeaderField>
          }
        />
      </HeaderFields>
      <LoadOpenInvoices {...props} />
      <FollowingCash {...props} />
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
  const { control, setValue } = form;
  const { line, open } = useLineInvoice(props);
  const due = line.due_date === '' ? '' : `, ${text.dueDateLabel} ${formatDate(line.due_date)}`;
  const taken = new Set(
    useWatch({
      control,
      name: 'lines',
      compute: (lines: CustomerPaymentValues['lines']) => lines.map(({ invoice_id }) => invoice_id),
    }),
  );
  return (
    <LineDocumentCell
      control={control}
      name={linePath(index, 'invoice_id')}
      idPrefix={idPrefix}
      label={text.invoiceLabel}
      line={index + 1}
      placeholder={text.chooseInvoice}
      options={() =>
        (open.data ?? []).map((invoice) => ({
          value: invoice.id,
          label: text.openInvoiceOption(
            invoice.number,
            text.invoiceKind[invoice.kind],
            formatAmount(invoice.outstanding, currency.minor_unit),
          ),
        }))
      }
      taken={taken}
      onChoose={(id) => {
        const chosen = open.data?.find((invoice) => invoice.id === id);
        if (chosen !== undefined) {
          const made = chosenLine(chosen, currency.minor_unit);
          setValue(linePath(index, 'invoice_kind'), made.invoice_kind);
          setValue(linePath(index, 'number'), made.number);
          setValue(linePath(index, 'due_date'), made.due_date);
          fillValue(form, linePath(index, 'discount'), made.discount);
          fillValue(form, linePath(index, 'pph23_withheld'), made.pph23_withheld);
        }
      }}
      shown={line.number}
      title={`${line.number} (${text.invoiceKind[line.invoice_kind]})${due}`}
      details={{
        id: `${idPrefix}-invoice-${String(index)}-details`,
        text: `${text.invoiceKind[line.invoice_kind]}${due}`,
      }}
    />
  );
}

function OutstandingCell(props: LineCellProps) {
  const { invoice } = useLineInvoice(props);
  return (
    <LineAmount
      label={text.outstandingLabel}
      line={props.index + 1}
      amount={invoice?.outstanding}
      currency={props.currency}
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
  const { stop } = useContext(CashFollows);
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
      {...(name === 'cash' ? { onTyped: stop } : { placeholder: '0' })}
    />
  );
}

/** What `line` leaves of its invoice; less than 0 when it settles more, which Ajukan refuses. */
function remainingOf(invoice: OpenInvoice, line: CustomerPaymentValues['lines'][number]) {
  return subtractAmounts(
    leftAfterDeductions(invoice.outstanding, line),
    parseAmount(line.cash) ?? '0',
  );
}

function RemainingCell(props: LineCellProps) {
  const { line, invoice } = useLineInvoice(props);
  return (
    <RemainingFigure
      label={text.remainingAfterLabel}
      line={props.index + 1}
      remaining={invoice && remainingOf(invoice, line)}
      currency={props.currency}
    />
  );
}

/** A figure of a row that differs from what was expected of it: told, never refused. */
function CustomerLineWarnings(props: LineCellProps) {
  const { line, invoice } = useLineInvoice(props);
  const format = (amount: string) => formatAmount(amount, props.currency.minor_unit);
  // What loading the invoice on this date would fill in.
  const termDiscount = invoice && expectedDeductions(invoice).discount;
  return (
    <LineWarnings
      warnings={[
        termDiscount === undefined || compareAmounts(discountOf(line), termDiscount) === 0
          ? null
          : text.discountDiffers(format(termDiscount)),
        invoice === undefined || compareAmounts(withheldOf(line), invoice.estimated_pph23) === 0
          ? null
          : text.pph23Differs(format(invoice.estimated_pph23)),
      ]}
    />
  );
}

const lineColumns: readonly LineColumn<LineCellProps>[] = [
  { key: 'invoice', title: text.invoiceLabel, required: true, Cell: InvoiceCell },
  {
    key: 'outstanding',
    title: text.outstandingLabel,
    align: 'end',
    holds: 'figure',
    reads: true,
    Cell: OutstandingCell,
  },
  {
    key: 'cash',
    title: text.cashLabel,
    required: true,
    align: 'end',
    holds: 'figure',
    Cell: (props) => <AmountCell {...props} name="cash" label={text.cashLabel} required />,
  },
  {
    key: 'discount',
    title: text.discountLabel,
    align: 'end',
    holds: 'deduction',
    Cell: (props) => <AmountCell {...props} name="discount" label={text.discountLabel} />,
  },
  {
    key: 'pph23',
    title: text.pph23Label,
    align: 'end',
    holds: 'deduction',
    Cell: (props) => <AmountCell {...props} name="pph23_withheld" label={text.pph23Label} />,
  },
  {
    key: 'credit-used',
    title: text.creditUsedLabel,
    align: 'end',
    holds: 'deduction',
    Cell: (props) => <AmountCell {...props} name="credit_used" label={text.creditUsedLabel} />,
  },
  {
    key: 'remaining',
    title: text.remainingAfterLabel,
    align: 'end',
    holds: 'figure',
    reads: true,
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
      <SettledWarning
        type="warning"
        message={isPositive(overpayment) ? text.overpaymentWarning(format(overpayment)) : null}
      />
      <SettledWarning
        type="danger"
        message={
          compareAmounts(difference, '0') < 0
            ? text.cashShort(format(subtractAmounts('0', difference)))
            : null
        }
      />
      <SettledWarning
        type="danger"
        message={
          available !== undefined && compareAmounts(creditUsed, available) > 0
            ? text.creditExceeds(format(available))
            : null
        }
      />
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

/** Refused by Ajukan, and said in red under the lines or in the Sisa of a line. */
function usePaymentStanding({ form }: PartProps) {
  const { control } = form;
  const [customerId, date, received, lines] = useWatch({
    control,
    name: ['customer_id', 'document_date', 'cash_received', 'lines'],
  });
  const available = useCustomerCredit(customerId, date).data?.available;
  const open = useOpenInvoices(customerId, date).data;
  return {
    blocks:
      compareAmounts(cashDifference(received, lines), '0') < 0 ||
      (available !== undefined && compareAmounts(creditUsedTotal(lines), available) > 0) ||
      lines.some((line) => {
        const invoice = open?.find(({ id }) => id === line.invoice_id);
        return invoice !== undefined && compareAmounts(remainingOf(invoice, line), '0') < 0;
      }),
  };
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
  focusFirstEmpty: ['customer_id', 'cash_account_id', 'document_date', 'cash_received'],
  useStanding: usePaymentStanding,
  Header: DocumentHeader,
  framed: {
    columns: lineColumns,
    namesOnce: true,
    Note: CustomerLineWarnings,
    Total: DocumentTotal,
  },
  Totals: DocumentSummary,
};

/** A document a Penerimaan Pelanggan can be opened from, and what the form says about it. */
interface BillSource {
  document: SourceDocumentAdapter<SalesInvoice> | SourceDocumentAdapter<CustomerDeposit>;
  text: CustomerBillText;
}

const fromSalesInvoice: BillSource = { document: salesInvoices, text };
const fromCustomerDeposit: BillSource = {
  document: customerDeposits,
  text: text.fromCustomerDeposit,
};

/**
 * The form of a Penerimaan Pelanggan opened from a bill, filled from that bill and the Pelanggan's
 * open bills.
 */
function NewCustomerPaymentFrom({ source: from, billId }: { source: BillSource; billId: string }) {
  const source = useSourceDocument<CustomerBill>(from.document, billId);
  // The day of the receipt, the same for its date and for the invoices asked for.
  const [day] = useState(today);
  const open = useOpenInvoices(source.data?.customer.id ?? '', day);
  const [follows, setFollows] = useState(true);
  const cashFollows = useMemo(
    () => ({
      invoiceId: follows ? billId : undefined,
      stop: () => {
        setFollows(false);
      },
    }),
    [follows, billId],
  );
  const filledFrom = (
    { bill, invoices }: { bill: CustomerBill; invoices: OpenInvoice[] },
    { customers, currency }: CustomerPaymentFormOptions,
  ) => customerPaymentFrom(bill, from.text, customers, invoices, day, currency.minor_unit);
  return (
    <CashFollows value={cashFollows}>
      <FilledDocumentForm
        form={customerPaymentForm}
        openedFrom={{
          to: from.document.routes.detail(billId),
          backLabel: from.text.backToSource,
        }}
        source={{
          query: source,
          notFound: from.text.sourceNotFound,
          loadFailed: from.text.sourceLoadFailed,
        }}
        list={{ query: open, loadFailed: text.openInvoicesFailed }}
        fill={() => source.data && open.data && { bill: source.data, invoices: open.data }}
        values={(filled, options) => filledFrom(filled, options).values}
        notice={(filled, options) => (
          <SourceNotice
            to={from.document.routes.detail(billId)}
            linkLabel={from.text.openSource}
            {...filledFrom(filled, options).notice}
          />
        )}
      />
    </CashFollows>
  );
}

export function NewCustomerPaymentPage() {
  const { sales_invoice_id, customer_deposit_id, customer_id } = newRoute.useSearch();
  const billId = sales_invoice_id ?? customer_deposit_id;
  return billId === undefined ? (
    <DocumentFormPage
      // Opened again for another party, the form starts over.
      key={customer_id ?? ''}
      form={
        customer_id === undefined
          ? customerPaymentForm
          : openedFor(customerPaymentForm, (options) =>
              options.customers.some(({ id }) => id === customer_id) ? { customer_id } : {},
            )
      }
    />
  ) : (
    // DocumentFormPage asks the same, but only after NewCustomerPaymentFrom has read the bill.
    <RequirePermission permission={documentPermission(customerPayments, 'create')}>
      <NewCustomerPaymentFrom
        key={billId}
        source={sales_invoice_id === undefined ? fromCustomerDeposit : fromSalesInvoice}
        billId={billId}
      />
    </RequirePermission>
  );
}

export function EditCustomerPaymentPage() {
  const { customerPaymentId } = editRoute.useParams();
  return <DocumentFormPage form={customerPaymentForm} id={customerPaymentId} />;
}
