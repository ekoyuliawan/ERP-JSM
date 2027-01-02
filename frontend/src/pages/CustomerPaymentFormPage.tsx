import { getRouteApi } from '@tanstack/react-router';
import { Button, Typography } from 'antd';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { type Control, type UseFormReturn, useWatch } from 'react-hook-form';

import { openDocumentColumns } from '../components/openDocumentColumns';
import { ColumnSum } from '../components/ColumnSum';
import { NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentPartProps,
  DocumentFormPage,
  type PickPartProps,
} from '../components/DocumentFormPage';
import { FilledDocumentForm } from '../components/FilledDocumentForm';
import { openedFor } from '../components/openedFor';
import { FoldedHelp } from '../components/FoldedHelp';
import { TotalFigure } from '../components/DocumentTotals';
import { HeaderField, HeaderFields } from '../components/HeaderFields';
import { LineAmount } from '../components/LineAmount';
import { LineDocumentCell } from '../components/LineDocumentCell';
import { LineWarnings } from '../components/LineWarnings';
import { BillBeside } from '../components/BillBeside';
import { LoadFailed } from '../components/LoadFailed';
import { MoneyHeaderFields } from '../components/MoneyHeaderFields';
import { type PickColumn, PickGrid } from '../components/PickGrid';
import { PickSearch } from '../components/PickSearch';
import { ReadValue } from '../components/ReadValue';
import { RemainingFigure } from '../components/RemainingFigure';
import { RequirePermission } from '../components/RequirePermission';
import { SettledWarning } from '../components/SettledWarning';
import { SourceNotice } from '../components/SourceNotice';
import { TermDiscountAmount } from '../components/TermDiscountAmount';
import { answeredSinceOpened } from '../hooks/useHasArrived';
import { useCustomerCredit } from '../hooks/useCustomerCredit';
import { customerPaymentFormApi, useOpenInvoices } from '../hooks/useCustomerPayments';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { useFollowingCash } from '../hooks/useFollowingCash';
import { useLeftAfterTyping } from '../hooks/useLeftAfterTyping';
import { usePickRows } from '../hooks/usePickRows';
import { useSourceDocument } from '../hooks/useSourceDocument';
import type {
  Currency,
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
  discountOnLeaving,
  discountTotal,
  emptyLine,
  expectedDiscount,
  followingCash,
  leftAfterDeductions,
  linesForOpenInvoices,
  newCustomerPaymentValues,
  pickedLine,
  settledOf,
  settledTotal,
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
  sumAmounts,
} from '../lib/money';
import { openStanding } from '../lib/openStanding';
import { pendingMark, pendingWarning } from '../lib/pendingPayments';
import { type Pickable, type PickRow, isSought } from '../lib/pickRows';
import {
  customerDeposits,
  customerPayments,
  documentPermission,
  salesInvoices,
  type SourceDocumentAdapter,
} from '../lib/sourceDocuments';
import { noteTerms, notedTerm } from '../lib/termDiscount';

const text = messages.customerPayments;
const editRoute = getRouteApi('/shell/sales/customer-payments/$customerPaymentId/edit');
const newRoute = getRouteApi('/shell/sales/customer-payments/new');

/** A longer list than this is searched rather than looked through. */
const searchFrom = 10;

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

/**
 * Empties or fills again the Diskon pelunasan of a line once one of the amounts it turns on is
 * left: a term discount is for an invoice the payment pays off.
 */
function useDiscountOnLeaving(form: UseFormReturn<CustomerPaymentValues>, currency: Currency) {
  const { invoiceId: followed } = useContext(CashFollows);
  return (invoice: OpenInvoice, index: number) => {
    const { lines, cash_received: received } = form.getValues();
    const line = lines[index];
    if (line === undefined) {
      return;
    }
    const follows = lines.length === 1 && line.invoice_id === followed;
    const discount = discountOnLeaving(
      invoice,
      line,
      currency.minor_unit,
      notedTerm(form.control, invoice.id),
      follows ? received : undefined,
    );
    if (discount === undefined) {
      return;
    }
    fillValue(form, linePath(index, 'discount'), discount);
    // With it, not a render later: Ctrl S saves what the form holds as soon as the isian is left.
    if (follows) {
      const cash = followingCash(
        invoice.outstanding,
        { ...line, discount },
        received,
        currency.minor_unit,
      );
      fillValue(form, linePath(index, 'cash'), cash);
    }
  };
}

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
  const judge = useDiscountOnLeaving(form, currency);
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
    // Checked again, it comes with the whole term discount, whatever the Tunai diterima pay.
    () => {
      if (invoice !== undefined) {
        judge(invoice, 0);
      }
    },
  );
  return null;
}

/** The Tunai diterima, which the Tunai of a followed line are judged by. */
function CashReceivedField({ form, idPrefix, currency }: PartProps) {
  const { control, getValues } = form;
  const customerId = useWatch({ control, name: 'customer_id' });
  const date = useWatch({ control, name: 'document_date' });
  const open = useOpenInvoices(customerId, date);
  const { invoiceId } = useContext(CashFollows);
  const judge = useDiscountOnLeaving(form, currency);
  const left = useLeftAfterTyping(() => {
    const invoice = open.data?.find(({ id }) => id === invoiceId);
    if (invoice !== undefined && getValues('lines.0.invoice_id') === invoiceId) {
      judge(invoice, 0);
    }
  });
  return (
    <NumberInput
      control={control}
      idPrefix={idPrefix}
      name="cash_received"
      label={text.cashReceivedLabel}
      id="customer-payment-cash-received"
      required
      width="100%"
      format={(amount) => formatAmount(amount, currency.minor_unit)}
      onTyped={left.onTyped}
      onLeft={left.onLeft}
    />
  );
}

function DocumentHeader(props: PartProps) {
  const { form, options, idPrefix, onLinesReplaced } = props;
  const { control } = form;
  return (
    <>
      <HeaderFields>
        <HeaderField holds="name">
          <RefSelect
            control={control}
            idPrefix={idPrefix}
            name="customer_id"
            nameOnceChosen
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
        <HeaderField holds="tightCashAccount">
          <RefSelect
            control={control}
            idPrefix={idPrefix}
            name="cash_account_id"
            label={text.cashAccountLabel}
            id="customer-payment-cash-account"
            required
            width="100%"
            offered={options.cash_accounts}
            nameOnceChosen
          />
        </HeaderField>
        <MoneyHeaderFields
          control={moneyHeaderControl(control)}
          idPrefix={idPrefix}
          text={text}
          beside={
            <HeaderField holds="amount">
              <CashReceivedField {...props} />
            </HeaderField>
          }
        />
      </HeaderFields>
      <FollowingCash {...props} />
    </>
  );
}

type PickProps = PickPartProps<CustomerPayment, CustomerPaymentFormOptions, CustomerPaymentValues>;

type Line = CustomerPaymentValues['lines'][number];

/** An invoice open on the date, as a row of the form lists it. */
interface InvoiceCandidate extends Pickable {
  invoice: OpenInvoice;
}

type InvoiceRow = PickRow<InvoiceCandidate, Pickable>;

/** The invoices open on the date filled in, in the order of the rows: the oldest due date first. */
function useInvoiceCandidates(control: Control<CustomerPaymentValues>) {
  const customerId = useWatch({ control, name: 'customer_id' });
  const date = useWatch({ control, name: 'document_date' });
  const open = useOpenInvoices(customerId, date);
  noteTerms(control, open.data);
  const candidates = useMemo(
    () =>
      (open.data ?? []).map((invoice) => ({
        id: invoice.id,
        order: invoice.due_date,
        invoice,
      })),
    [open.data],
  );
  return { open, candidates, isAsked: customerId !== '' && isDate(date) };
}

/** Names a line as its row does. */
function invoiceName(line: object): string {
  return 'number' in line && typeof line.number === 'string' ? line.number : '';
}

interface CellShared {
  form: UseFormReturn<CustomerPaymentValues>;
  currency: Currency;
  idPrefix: string;
  /** Whether the list is in: without it there is no sum of it. */
  isListed: boolean;
  candidates: readonly InvoiceCandidate[];
  /** Checks a row with what was typed in it. */
  start: (row: InvoiceRow, typed: Partial<Line>) => void;
}

type CellProps = CellShared & { row: InvoiceRow; no: number };

/** The line of a checked row. */
function useLine(control: Control<CustomerPaymentValues>, index: number) {
  return useWatch({ control, name: lineAt(index) });
}

function invoiceDetails(kind: Line['invoice_kind'], dueDate: string): string {
  const due = dueDate === '' ? '' : `, ${text.dueDateLabel} ${formatDate(dueDate)}`;
  return `${text.invoiceKind[kind]}${due}`;
}

function InvoiceNameOf({
  no,
  idPrefix,
  number,
  kind,
  dueDate,
  control,
  name,
  invoice,
}: {
  no: number;
  idPrefix: string;
  number: string;
  kind: Line['invoice_kind'];
  dueDate: string;
  /** The open invoice of the row; absent where it is no longer open. */
  invoice: OpenInvoice | undefined;
  control: Control<CustomerPaymentValues>;
  name: `lines.${number}.invoice_id` | undefined;
}) {
  const details = invoiceDetails(kind, dueDate);
  const due = details.slice(text.invoiceKind[kind].length);
  const mark = pendingMark(invoice?.pending_payments ?? [], text.claims.alsoInMany);
  return (
    <LineDocumentCell
      control={control}
      name={name}
      idPrefix={idPrefix}
      label={text.invoiceLabel}
      line={no}
      shown={number}
      title={`${number} (${text.invoiceKind[kind]})${due}`}
      details={{
        id: `${idPrefix}-invoice-${String(no)}-details`,
        text: mark === undefined ? details : `${details}, ${mark}`,
      }}
      beside={mark === undefined ? undefined : <BillBeside vendorNumber={undefined} mark={mark} />}
    />
  );
}

function PickedInvoiceName({ form, idPrefix, row, no, index }: CellProps & { index: number }) {
  const line = useLine(form.control, index);
  return (
    <InvoiceNameOf
      no={no}
      idPrefix={idPrefix}
      number={line.number}
      kind={line.invoice_kind}
      dueDate={line.due_date}
      control={form.control}
      name={linePath(index, 'invoice_id')}
      invoice={row.candidate?.invoice}
    />
  );
}

function InvoiceNameCell(props: CellProps) {
  const { row, no, idPrefix, form } = props;
  if (row.line !== undefined) {
    return <PickedInvoiceName {...props} index={row.line} />;
  }
  const invoice = row.candidate?.invoice;
  return invoice === undefined ? null : (
    <InvoiceNameOf
      no={no}
      idPrefix={idPrefix}
      number={invoice.number}
      kind={invoice.kind}
      dueDate={invoice.due_date}
      control={form.control}
      name={undefined}
      invoice={invoice}
    />
  );
}

function DueDateCell({ row }: CellProps) {
  const due = row.candidate?.invoice.due_date ?? row.held?.order ?? '';
  return due === '' ? null : formatDate(due);
}

function OutstandingCell({ row, no, currency }: CellProps) {
  return (
    <LineAmount
      label={text.outstandingLabel}
      line={no}
      amount={row.candidate?.invoice.outstanding}
      currency={currency}
    />
  );
}

/** One of the amounts typed on a row. */
function AmountCell({
  form,
  currency,
  idPrefix,
  row,
  no,
  start,
  name,
  label,
  required = false,
}: CellProps & {
  name: 'cash' | 'discount' | 'pph23_withheld' | 'credit_used';
  label: string;
  required?: boolean;
}) {
  const { stop } = useContext(CashFollows);
  const judge = useDiscountOnLeaving(form, currency);
  const invoice = row.candidate?.invoice;
  const at = row.line;
  return (
    <TermDiscountAmount
      form={form}
      idPrefix={idPrefix}
      label={label}
      no={no}
      required={required}
      minorUnit={currency.minor_unit}
      isDiscount={name === 'discount'}
      picked={
        at === undefined
          ? undefined
          : {
              name: linePath(at, name),
              discount: linePath(at, 'discount'),
              document: linePath(at, 'invoice_id'),
              setOwn: (own) => {
                form.setValue(linePath(at, 'own_discount'), own, { shouldDirty: !own });
              },
              judge: () => {
                if (invoice !== undefined) {
                  judge(invoice, at);
                }
              },
            }
      }
      onStart={(typed, mark) => {
        start(row, { [name]: typed, ...mark });
      }}
      onTyped={name === 'cash' ? stop : undefined}
    />
  );
}

/** What `line` leaves of its invoice; less than 0 when it settles more, which Ajukan refuses. */
function remainingOf(invoice: OpenInvoice, line: Line) {
  return subtractAmounts(
    leftAfterDeductions(invoice.outstanding, line),
    parseAmount(line.cash) ?? '0',
  );
}

function PickedRemaining({ form, currency, row, no, index }: CellProps & { index: number }) {
  const line = useLine(form.control, index);
  const invoice = row.candidate?.invoice;
  return (
    <RemainingFigure
      label={text.remainingAfterLabel}
      line={no}
      remaining={invoice && remainingOf(invoice, line)}
      currency={currency}
    />
  );
}

/** A row not checked keeps all that is left of its invoice. */
function RemainingCell(props: CellProps) {
  const { row, no, currency } = props;
  return row.line === undefined ? (
    <RemainingFigure
      label={text.remainingAfterLabel}
      line={no}
      remaining={row.candidate?.invoice.outstanding}
      currency={currency}
    />
  ) : (
    <PickedRemaining {...props} index={row.line} />
  );
}

/**
 * A row whose invoice is no longer open, which Ajukan refuses, and a figure that differs from
 * what was expected of it: told, never refused.
 */
function CustomerLineWarnings({
  form,
  currency,
  row,
  index,
  isListed,
}: CellShared & { row: InvoiceRow; index: number }) {
  const line = useLine(form.control, index);
  const invoice = row.candidate?.invoice;
  const format = (amount: string) => formatAmount(amount, currency.minor_unit);
  // The invoice's term discount on this date, once the line's amounts pay it off.
  const termDiscount = invoice && expectedDiscount(invoice, line);
  // Another Diajukan receipt of the invoice: receiving it here too may settle it twice.
  const receivedElsewhere =
    invoice === undefined
      ? null
      : pendingWarning(
          invoice.pending_payments,
          invoice.outstanding,
          settledOf(line),
          currency.minor_unit,
          text.claims,
        );
  return (
    <LineWarnings
      refusal={isListed && invoice === undefined ? messages.documentForm.notOpen : null}
      warnings={[
        termDiscount === undefined || compareAmounts(discountOf(line), termDiscount) === 0
          ? null
          : text.discountDiffers(format(termDiscount)),
        invoice === undefined || compareAmounts(withheldOf(line), invoice.estimated_pph23) === 0
          ? null
          : text.pph23Differs(format(invoice.estimated_pph23)),
        receivedElsewhere,
      ]}
    />
  );
}

function useLines(control: Control<CustomerPaymentValues>) {
  return useWatch({ control, name: 'lines' });
}

function outstandingTotal(candidates: readonly InvoiceCandidate[]): string {
  return sumAmounts(candidates.map(({ invoice }) => invoice.outstanding));
}

/** The sum of one of the amounts typed on the rows. */
function TypedSum({
  form,
  currency,
  label,
  total,
}: CellShared & { label: string; total: (lines: readonly Line[]) => string }) {
  return <ColumnSum label={label} amount={total(useLines(form.control))} currency={currency} />;
}

function RemainingSum({ form, currency, candidates, isListed }: CellShared) {
  const lines = useLines(form.control);
  // Of the invoices open on the date: a row not checked keeps all of its own.
  const settled = sumAmounts(
    lines.filter(({ invoice_id }) => candidates.some(({ id }) => id === invoice_id)).map(settledOf),
  );
  return !isListed ? null : (
    <ColumnSum
      label={text.remainingTotalLabel}
      amount={subtractAmounts(outstandingTotal(candidates), settled)}
      currency={currency}
    />
  );
}

/** A column of amounts typed on the rows, with their sum under it. */
function typedColumn(
  name: 'cash' | 'discount' | 'pph23_withheld' | 'credit_used',
  title: string,
  sumLabel: string,
  total: (lines: readonly Line[]) => string,
): PickColumn<CellShared, InvoiceRow> {
  const required = name === 'cash';
  return {
    key: name,
    title,
    holds: required ? 'amount' : 'deduction',
    Cell: (props) => <AmountCell {...props} name={name} label={title} required={required} />,
    Foot: (props) => <TypedSum {...props} label={sumLabel} total={total} />,
  };
}

const invoiceColumns: readonly PickColumn<CellShared, InvoiceRow>[] = [
  ...openDocumentColumns<InvoiceCandidate, CellShared, InvoiceRow>({
    name: { title: text.invoiceLabel, Cell: InvoiceNameCell, count: text.openCount },
    due: { title: text.dueDateLabel, Cell: DueDateCell },
    outstanding: {
      title: text.outstandingLabel,
      Cell: OutstandingCell,
      sumLabel: text.outstandingTotalLabel,
      total: outstandingTotal,
    },
  }),
  typedColumn('discount', text.discountLabel, text.discountTotalLabel, discountTotal),
  typedColumn('pph23_withheld', text.pph23Label, text.pph23TotalLabel, withheldTotal),
  typedColumn('credit_used', text.creditUsedLabel, text.creditUsedTotalLabel, creditUsedTotal),
  typedColumn('cash', text.cashLabel, text.allocatedLabel, allocatedCash),
  {
    key: 'remaining',
    title: text.remainingAfterLabel,
    holds: 'amount',
    reads: true,
    Cell: RemainingCell,
    Foot: RemainingSum,
  },
];

/** What stands in the table while there is no row: the strip says a list that came empty. */
function NoInvoices({ isAsked, isFetching }: { isAsked: boolean; isFetching: boolean }) {
  if (!isAsked) {
    return text.chooseCustomerAndDate;
  }
  return isFetching ? text.loadingOpenInvoices : null;
}

/** What the rows need of a line: which invoice it settles, and where it sorts. */
function heldInvoice({ invoice_id, due_date }: Line): Pickable {
  return { id: invoice_id, order: due_date };
}

function heldInvoices(lines: readonly Line[]): Pickable[] {
  return lines.map(heldInvoice);
}

/** Every invoice the Pelanggan has open on the date, checked where the payment settles it. */
function InvoiceGrid({ form, currency, idPrefix, picks, search }: PickProps) {
  const { control, getValues } = form;
  const { open, candidates, isAsked } = useInvoiceCandidates(control);
  // Drawn again when what the rows are made of changes. Read from the form itself, which is ahead
  // of this subscription just after a row is checked, when its isian has to be there already.
  useWatch({ control, name: 'lines', compute: heldInvoices });
  const { rows, start, pick, unpick, pickAll, unpickAll } = usePickRows({
    candidates,
    lines: useCallback(() => getValues('lines'), [getValues]),
    held: heldInvoice,
    started: useCallback(
      ({ invoice }: InvoiceCandidate) => chosenLine(invoice, currency.minor_unit),
      [currency.minor_unit],
    ),
    checked: useCallback(
      ({ invoice }: InvoiceCandidate) => pickedLine(invoice, currency.minor_unit),
      [currency.minor_unit],
    ),
    picks,
  });
  const isListed = open.data !== undefined;
  // Read once, as saved: no column moves while the User works.
  const [saved] = useState(() =>
    formatAmount(sumAmounts(getValues('lines').map(settledOf)), currency.minor_unit),
  );
  const shared = useMemo(
    () => ({ form, currency, idPrefix, isListed, candidates, start }),
    [form, currency, idPrefix, isListed, candidates, start],
  );
  const note = useCallback(
    (row: InvoiceRow, index: number) => (
      <CustomerLineWarnings {...shared} row={row} index={index} />
    ),
    [shared],
  );
  const nameOf = (row: InvoiceRow) =>
    row.candidate?.invoice.number ?? getValues(linePath(row.line ?? 0, 'number'));
  // A short list has no search box, so what was typed for another list hides none of its rows.
  const sought = candidates.length > searchFrom ? search : '';
  return (
    <PickGrid
      columns={invoiceColumns}
      shared={shared}
      rows={rows}
      largest={formatAmount(outstandingTotal(candidates), currency.minor_unit)}
      saved={saved}
      isFound={(row) =>
        row.candidate !== undefined &&
        isSought(
          `${row.candidate.invoice.number} ${text.invoiceKind[row.candidate.invoice.kind]}`,
          sought,
        )
      }
      canPick={(row) => row.candidate !== undefined}
      pickLabel={(row) => text.pickLabel(nameOf(row))}
      allLabel={text.pickAllLabel}
      onPick={pick}
      onPickAll={pickAll}
      onUnpick={unpick}
      onUnpickAll={unpickAll}
      note={note}
      empty={<NoInvoices isAsked={isAsked} isFetching={open.isFetching} />}
    />
  );
}

/**
 * Under the table: what fills it from the oldest, its search, what the Pelanggan has as credit,
 * and what is wrong with the figures.
 */
function InvoiceStrip({ form, currency, picks, search, onSearch }: PickProps) {
  const { control, getValues } = form;
  const { open, candidates } = useInvoiceCandidates(control);
  const lines = useLines(control);
  const received = useWatch({ control, name: 'cash_received' });
  const customerId = useWatch({ control, name: 'customer_id' });
  const date = useWatch({ control, name: 'document_date' });
  const credit = useCustomerCredit(customerId, date);
  // Kept while Coba lagi loads it again, so the button stays where the User pressed it.
  const openFailure = useLoadFailure(open);
  const creditFailure = useLoadFailure(credit);
  const difference = cashDifference(received, lines);
  const creditUsed = creditUsedTotal(lines);
  const available = credit.data?.available;
  const format = (amount: string) => formatAmount(amount, currency.minor_unit);
  // Fills the rows the Tunai diterima reaches, the oldest due date first.
  const fill = () => {
    if (open.data === undefined) {
      return;
    }
    const filled = linesForOpenInvoices(open.data, getValues('cash_received'), currency.minor_unit);
    picks.replace(filled);
    if (parseAmount(getValues('cash_received')) === null) {
      fillValue(form, 'cash_received', format(allocatedCash(filled)));
    }
  };
  return (
    <>
      <Button type="link" disabled={open.data === undefined || open.isFetching} onClick={fill}>
        {text.fillFromOldest}
      </Button>
      {candidates.length > searchFrom && (
        <PickSearch label={text.searchLabel} value={search} onChange={onSearch} />
      )}
      <FoldedHelp label={text.linesHelpToggle} help={[text.linesHelp, text.fillFromOldestHelp]} />
      {openFailure === null && open.data?.length === 0 && (
        <Typography.Text type="warning" role="status">
          {text.noOpenInvoices}
        </Typography.Text>
      )}
      {openFailure !== null && <LoadFailed message={text.openInvoicesFailed} retry={[open]} />}
      {creditFailure !== null && <LoadFailed message={text.creditFailed} retry={[credit]} />}
      {available !== undefined && (
        <Typography.Text>
          {text.creditAvailableLabel}{' '}
          <ReadValue aria-label={text.creditAvailableLabel}>{format(available)}</ReadValue>
          {isPositive(available) && compareAmounts(creditUsed, available) === 0
            ? `, ${text.creditAllUsed}`
            : ''}
        </Typography.Text>
      )}
      <SettledWarning
        type="warning"
        message={isPositive(difference) ? text.overpaymentWarning(format(difference)) : null}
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
    </>
  );
}

/**
 * The Lebih bayar as the Total in the bar, beside the Tunai diterima it comes from and what the
 * checked rows settle.
 */
function DocumentTotal({ form, currency }: PartProps) {
  const [received, lines] = useWatch({ control: form.control, name: ['cash_received', 'lines'] });
  const difference = cashDifference(received, lines);
  return (
    <TotalFigure
      before={[
        {
          id: 'customer-payment-received',
          label: text.cashReceivedLabel,
          amount: parseAmount(received) ?? '0',
        },
        {
          id: 'customer-payment-settled',
          label: text.settledTotalLabel,
          amount: settledTotal(lines),
        },
      ]}
      id="customer-payment-overpayment"
      label={text.overpaymentLabel}
      amount={isPositive(difference) ? difference : '0'}
      minorUnit={currency.minor_unit}
    />
  );
}

/**
 * Refused by Ajukan, and said in red under the table or in the Sisa of a row. What it does not
 * refuse is what the payment does: whether the Tunai are all on rows, and how many it pays off.
 */
function usePaymentStanding({ form, currency }: PartProps) {
  const { control } = form;
  const [customerId, date, received, lines] = useWatch({
    control,
    name: ['customer_id', 'document_date', 'cash_received', 'lines'],
  });
  const available = useCustomerCredit(customerId, date).data?.available;
  const open = useOpenInvoices(customerId, date).data;
  const { remaining, lacking, isUnjudged } = openStanding({
    lines,
    open,
    idOf: (line) => line.invoice_id,
    nameOf: invoiceName,
    remainingOf,
    minorUnit: currency.minor_unit,
  });
  const difference = cashDifference(received, lines);
  const creditExcess =
    available === undefined ? '0' : subtractAmounts(creditUsedTotal(lines), available);
  const format = (amount: string) => formatAmount(amount, currency.minor_unit);
  // Each is said under the table or on its row too; the bar names the first.
  const refused =
    lacking ??
    (compareAmounts(difference, '0') < 0
      ? messages.documentForm.cashShortOf(format(subtractAmounts('0', difference)))
      : isPositive(creditExcess)
        ? messages.documentForm.creditOver(format(creditExcess))
        : undefined);
  const blocks = refused !== undefined || isUnjudged;
  const allAllocated =
    !blocks && lines.length > 0 && parseAmount(received) !== null && !isPositive(difference);
  const paidOff = remaining.filter((left) => compareAmounts(left, '0') === 0).length;
  return {
    blocks,
    ...(refused !== undefined && { lacking: refused }),
    ...(allAllocated && { said: text.allocatedAll }),
    ...(paidOff > 0 && { notes: [text.paidOff(paidOff)] }),
  };
}

/**
 * The rows of a Draf and its figures are read against the invoices open on its date, and the
 * strip under them says the Kredit Pelanggan there is to draw.
 */
function useInvoicesAndCreditAnswered(draft: CustomerPayment | undefined) {
  const customerId = draft?.customer.id ?? '';
  const date = draft?.document_date ?? '';
  const invoices = useOpenInvoices(customerId, date);
  const credit = useCustomerCredit(customerId, date);
  return answeredSinceOpened(invoices) && answeredSinceOpened(credit);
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
  schema: (currency) => customerPaymentSchema(currency),
  defaults: (document, day) =>
    document === undefined ? newCustomerPaymentValues(day) : customerPaymentValues(document),
  fields: customerPaymentFields,
  toInput: customerPaymentInput,
  emptyLine,
  held: (document) => [document.customer, document.cash_account],
  focusFirstEmpty: ['customer_id', 'cash_account_id', 'document_date', 'cash_received'],
  useStanding: usePaymentStanding,
  useAnswered: useInvoicesAndCreditAnswered,
  needsLine: { message: text.lineRequired, after: 'customer_id' },
  Header: DocumentHeader,
  framed: {
    pick: { Grid: InvoiceGrid, Strip: InvoiceStrip, lineName: invoiceName },
    Total: DocumentTotal,
  },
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
