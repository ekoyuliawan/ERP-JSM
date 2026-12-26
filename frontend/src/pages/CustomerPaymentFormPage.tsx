import { zodResolver } from '@hookform/resolvers/zod';
import { Link, getRouteApi } from '@tanstack/react-router';
import { Alert, Col, Flex, Typography, theme } from 'antd';
import { createContext, useContext, useMemo, useState } from 'react';
import { type Control, useWatch } from 'react-hook-form';

import { Amount } from '../components/Amount';
import { NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { Forbidden } from '../components/Forbidden';
import { FoldedHelp } from '../components/FoldedHelp';
import { FormField } from '../components/FormField';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import { HeaderFields } from '../components/HeaderFields';
import { type LineColumn, LineFigure } from '../components/LineGrid';
import { LoadFailed } from '../components/LoadFailed';
import { LoadLines } from '../components/LoadLines';
import { MoneyHeaderFields } from '../components/MoneyHeaderFields';
import { ReadValue } from '../components/ReadValue';
import { RequirePermission } from '../components/RequirePermission';
import { SettledWarning } from '../components/SettledWarning';
import { Loading, Unavailable } from '../components/Unavailable';
import { useCustomerCredit } from '../hooks/useCustomerCredit';
import { customerPaymentFormApi, useOpenInvoices } from '../hooks/useCustomerPayments';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { useFollowingCash } from '../hooks/useFollowingCash';
import { useDocumentFormOptions, useSourceDocument } from '../hooks/useSourceDocument';
import type {
  CustomerPayment,
  CustomerPaymentFormOptions,
  CustomerPaymentInput,
} from '../lib/api/client';
import {
  type CustomerPaymentValues,
  allocatedCash,
  cashDifference,
  chosenLine,
  creditUsedTotal,
  customerPaymentFields,
  customerPaymentFrom,
  customerPaymentInput,
  customerPaymentSchema,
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
import { NotFoundError, PermissionDeniedError } from '../lib/api/errors';
import { formatDate, isDate, today } from '../lib/dates';
import { lineAt, linePath, moneyHeaderControl } from '../lib/documentForm';
import { messages } from '../lib/messages';
import {
  compareAmounts,
  formatAmount,
  isPositive,
  parseAmount,
  subtractAmounts,
} from '../lib/money';
import { documentFailure } from '../lib/queryState';
import {
  customerPayments,
  cycleText,
  documentPermission,
  salesInvoices,
} from '../lib/sourceDocuments';
import { SelectInput } from '../components/SelectInput';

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
  const { control, getValues, setValue } = form;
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
        setValue('lines', lines, { shouldDirty: true });
        onLinesReplaced();
        if (parseAmount(getValues('cash_received')) === null) {
          setValue('cash_received', formatAmount(allocatedCash(lines), currency.minor_unit), {
            shouldDirty: true,
          });
        }
      }}
    >
      <FoldedHelp label={text.linesHelpToggle} help={[text.linesHelp, text.loadOpenInvoicesHelp]} />
    </LoadLines>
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
          notesSpan={6}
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
  const label = messages.documentForm.inLine(text.invoiceLabel, index + 1);
  const detailsId = `${idPrefix}-invoice-${String(index)}-details`;
  const due = line.due_date === '' ? '' : `, ${text.dueDateLabel} ${formatDate(line.due_date)}`;
  const details = `${text.invoiceKind[line.invoice_kind]}${due}`;
  // An invoice already on another line is not offered here.
  const taken = new Set(
    useWatch({
      control,
      name: 'lines',
      compute: (lines: CustomerPaymentValues['lines']) => lines.map(({ invoice_id }) => invoice_id),
    }),
  );
  return (
    <FormField control={control} name={linePath(index, 'invoice_id')} idPrefix={idPrefix} required>
      {(field, describedBy) =>
        line.invoice_id === '' ? (
          <SelectInput
            ref={field.ref}
            aria-label={label}
            value={null}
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
                const made = chosenLine(chosen, currency.minor_unit);
                field.onChange(made.invoice_id);
                setValue(linePath(index, 'invoice_kind'), made.invoice_kind);
                setValue(linePath(index, 'number'), made.number);
                setValue(linePath(index, 'due_date'), made.due_date);
                setValue(linePath(index, 'discount'), made.discount);
                setValue(linePath(index, 'pph23_withheld'), made.pph23_withheld);
              }
            }}
            {...describedBy}
          />
        ) : (
          <>
            {/* Focusable, so an error the server puts on the chosen invoice can focus it. */}
            <ReadValue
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
            </ReadValue>
            <span id={detailsId} hidden>
              {details}
            </span>
          </>
        )
      }
    </FormField>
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

function RemainingCell(props: LineCellProps) {
  const { line, invoice } = useLineInvoice(props);
  if (invoice === undefined) {
    return null;
  }
  const remaining = subtractAmounts(
    leftAfterDeductions(invoice.outstanding, line),
    parseAmount(line.cash) ?? '0',
  );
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

/** A figure of a row that differs from what was expected of it: told, never refused. */
function LineWarnings(props: LineCellProps) {
  const { line, invoice } = useLineInvoice(props);
  const { token } = theme.useToken();
  const format = (amount: string) => formatAmount(amount, props.currency.minor_unit);
  // What loading the invoice on this date would fill in.
  const termDiscount = invoice === undefined ? '0' : expectedDeductions(invoice).discount;
  return (
    <Flex gap={token.marginMD} wrap>
      <SettledWarning
        type="warning"
        message={
          invoice === undefined || compareAmounts(discountOf(line), termDiscount) === 0
            ? null
            : text.discountDiffers(format(termDiscount))
        }
      />
      <SettledWarning
        type="warning"
        message={
          invoice === undefined || compareAmounts(withheldOf(line), invoice.estimated_pph23) === 0
            ? null
            : text.pph23Differs(format(invoice.estimated_pph23))
        }
      />
    </Flex>
  );
}

const lineColumns: readonly LineColumn<LineCellProps>[] = [
  { key: 'invoice', title: text.invoiceLabel, required: true, Cell: InvoiceCell },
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
  Header: DocumentHeader,
  framed: { columns: lineColumns, Note: LineWarnings, Total: DocumentTotal },
  Totals: DocumentSummary,
};

/**
 * Above the form: the Faktur Penjualan it was opened from, what of it was filled in or why none,
 * and the way back to it.
 */
function SourceNotice({
  invoiceId,
  filled,
  message,
}: {
  invoiceId: string;
  filled: boolean;
  message: string;
}) {
  const { token } = theme.useToken();
  return (
    <Alert
      type={filled ? 'info' : 'warning'}
      showIcon
      style={{ marginBottom: token.marginMD }}
      title={message}
      action={<Link {...salesInvoices.routes.detail(invoiceId)}>{text.openSource}</Link>}
    />
  );
}

/**
 * The form of a Penerimaan Pelanggan opened from a Faktur Penjualan: it waits for that invoice, the
 * choices and the Pelanggan's open invoices as read after this page opened, as the form reads its
 * values only once.
 */
function NewCustomerPaymentFrom({ invoiceId }: { invoiceId: string }) {
  const source = useSourceDocument(salesInvoices, invoiceId);
  const options = useDocumentFormOptions(customerPayments, customerPaymentFormApi.fetchOptions);
  // The day of the receipt, the same for its date and for the invoices asked for.
  const [day] = useState(today);
  const open = useOpenInvoices(source.data?.customer.id ?? '', day);
  const sourceError = useLoadFailure(source);
  const openError = useLoadFailure(open);
  const [follows, setFollows] = useState(true);
  const cashFollows = useMemo(
    () => ({
      invoiceId: follows ? invoiceId : undefined,
      stop: () => {
        setFollows(false);
      },
    }),
    [follows, invoiceId],
  );
  const openedFrom = { to: salesInvoices.routes.detail(invoiceId), backLabel: text.backToSource };
  // Kept from the moment the form opens: a load that fails or changes afterwards says nothing.
  const [prefill, setPrefill] = useState<ReturnType<typeof customerPaymentFrom>>();
  if (prefill === undefined) {
    if (source.error instanceof PermissionDeniedError) {
      return <Forbidden />;
    }
    // A query with data keeps an earlier failure while it loads again for this page.
    const lost = source.data !== undefined && !source.isFetchedAfterMount ? null : sourceError;
    const unlisted = open.data !== undefined && !open.isFetchedAfterMount ? null : openError;
    const failure =
      lost !== null
        ? documentFailure(lost, source, {
            notFound: text.sourceNotFound,
            loadFailed: text.sourceLoadFailed,
          })
        : unlisted !== null
          ? { message: text.openInvoicesFailed, retry: [open] }
          : undefined;
    if (failure !== undefined) {
      // An invoice that is gone has no page to go back to.
      const back =
        lost instanceof NotFoundError
          ? {
              to: customerPayments.routes.list,
              backLabel: cycleText(customerPayments).backToList,
            }
          : openedFrom;
      return (
        <Unavailable
          title={text.newTitle}
          framed
          message={failure.message}
          retry={failure.retry}
          back={back.to}
          backLabel={back.backLabel}
        />
      );
    }
    if (!source.isFetchedAfterMount || !options.isFetchedAfterMount || !open.isFetchedAfterMount) {
      return <Loading title={text.newTitle} framed />;
    }
    if (source.data !== undefined && open.data !== undefined && options.data !== undefined) {
      setPrefill(
        customerPaymentFrom(
          source.data,
          options.data.customers,
          open.data,
          day,
          options.data.currency.minor_unit,
        ),
      );
    }
  }
  // Without the choices, the form itself says they failed to load and offers to try again.
  return (
    <CashFollows value={cashFollows}>
      <DocumentFormPage
        form={{
          ...customerPaymentForm,
          ...(prefill !== undefined && { defaults: () => prefill.values }),
          openedFrom,
          notice: prefill !== undefined && (
            <SourceNotice invoiceId={invoiceId} {...prefill.notice} />
          ),
        }}
      />
    </CashFollows>
  );
}

export function NewCustomerPaymentPage() {
  const { sales_invoice_id } = newRoute.useSearch();
  return sales_invoice_id === undefined ? (
    <DocumentFormPage form={customerPaymentForm} />
  ) : (
    // DocumentFormPage asks the same, but only after NewCustomerPaymentFrom has read the invoice.
    <RequirePermission permission={documentPermission(customerPayments, 'create')}>
      <NewCustomerPaymentFrom key={sales_invoice_id} invoiceId={sales_invoice_id} />
    </RequirePermission>
  );
}

export function EditCustomerPaymentPage() {
  const { customerPaymentId } = editRoute.useParams();
  return <DocumentFormPage form={customerPaymentForm} id={customerPaymentId} />;
}
