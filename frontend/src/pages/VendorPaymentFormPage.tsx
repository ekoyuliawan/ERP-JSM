import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Typography } from 'antd';
import { useCallback, useMemo, useState } from 'react';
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
import { TotalFigure } from '../components/DocumentTotals';
import { FilledDocumentForm } from '../components/FilledDocumentForm';
import { openedFor } from '../components/openedFor';
import { FoldedHelp } from '../components/FoldedHelp';
import { HeaderField, HeaderFields } from '../components/HeaderFields';
import { LineAmount } from '../components/LineAmount';
import { LineDocumentCell } from '../components/LineDocumentCell';
import { LineWarnings } from '../components/LineWarnings';
import { LoadFailed } from '../components/LoadFailed';
import { MoneyHeaderFields } from '../components/MoneyHeaderFields';
import { PickAmount } from '../components/PickAmount';
import { type PickColumn, PickGrid } from '../components/PickGrid';
import { PickSearch } from '../components/PickSearch';
import { RemainingFigure } from '../components/RemainingFigure';
import { RequirePermission } from '../components/RequirePermission';
import { SourceNotice } from '../components/SourceNotice';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { usePickRows } from '../hooks/usePickRows';
import { useSourceDocument } from '../hooks/useSourceDocument';
import { useOpenBills, vendorPaymentFormApi } from '../hooks/useVendorPayments';
import type {
  Currency,
  OpenBill,
  VendorPayment,
  VendorPaymentFormOptions,
  VendorPaymentInput,
} from '../lib/api/client';
import { formatDate, isDate, today } from '../lib/dates';
import { emptyLines, fillValue, lineAt, linePath, moneyHeaderControl } from '../lib/documentForm';
import { messages } from '../lib/messages';
import {
  compareAmounts,
  formatAmount,
  parseAmount,
  subtractAmounts,
  sumAmounts,
} from '../lib/money';
import { type Pickable, type PickRow, isSought } from '../lib/pickRows';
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
  discountOnLeaving,
  expectedDiscount,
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

/** A longer list than this is searched rather than looked through. */
const searchFrom = 10;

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
      <HeaderField holds="account">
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
      </HeaderField>
      <HeaderField holds="amount">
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
      </HeaderField>
      <HeaderField holds="account">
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
      </HeaderField>
    </>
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
            name="vendor_id"
            label={text.vendorLabel}
            id="vendor-payment-vendor"
            required
            width="100%"
            offered={options.vendors}
            onChosen={() => {
              // Another Vendor's bills are no use here: the lines start over.
              emptyLines(form);
              onLinesReplaced();
            }}
          />
        </HeaderField>
        <MoneyHeaderFields
          control={moneyHeaderControl(control)}
          idPrefix={idPrefix}
          text={text}
          beside={
            <HeaderField holds="account">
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
            </HeaderField>
          }
        />
        <TransferFeeFields {...props} />
      </HeaderFields>
    </>
  );
}

type PickProps = PickPartProps<VendorPayment, VendorPaymentFormOptions, VendorPaymentValues>;

type Line = VendorPaymentValues['lines'][number];

/** A bill open on the date, as a row of the form lists it. */
interface BillCandidate extends Pickable {
  bill: OpenBill;
}

type BillRow = PickRow<BillCandidate, Pickable>;

/** The bills open on the date filled in, in the order of the rows: the oldest due date first. */
function useBillCandidates(control: Control<VendorPaymentValues>) {
  const vendorId = useWatch({ control, name: 'vendor_id' });
  const date = useWatch({ control, name: 'document_date' });
  const open = useOpenBills(vendorId, date);
  const candidates = useMemo(
    () =>
      (open.data ?? []).map((bill) => ({
        id: bill.id,
        order: `${bill.due_date} ${bill.number}`,
        bill,
      })),
    [open.data],
  );
  return { open, candidates, isAsked: vendorId !== '' && isDate(date) };
}

/** What the rows need of a line: which bill it pays, and where it sorts. */
function heldBill({ bill_id, due_date }: Line): Pickable {
  return { id: bill_id, order: due_date };
}

function heldBills(lines: readonly Line[]): Pickable[] {
  return lines.map(heldBill);
}

/** Names a line as its row does. */
function billNameOf(line: object): string {
  return 'number' in line && typeof line.number === 'string' ? line.number : '';
}

interface CellShared {
  form: UseFormReturn<VendorPaymentValues>;
  currency: Currency;
  idPrefix: string;
  /** Whether the list is in: without it there is no sum of it. */
  isListed: boolean;
  candidates: readonly BillCandidate[];
  /** Checks a row with what was typed in it. */
  start: (row: BillRow, typed: Partial<Line>) => void;
}

type CellProps = CellShared & { row: BillRow; no: number };

/** The line of a checked row. */
function useLine(control: Control<VendorPaymentValues>, index: number) {
  return useWatch({ control, name: lineAt(index) });
}

function BillNameOf({
  form,
  idPrefix,
  no,
  number,
  dueDate,
  index,
}: CellProps & { number: string; dueDate: string; index: number | undefined }) {
  const due = dueDate === '' ? '' : `${text.dueDateLabel} ${formatDate(dueDate)}`;
  return (
    <LineDocumentCell
      control={form.control}
      name={index === undefined ? undefined : linePath(index, 'bill_id')}
      idPrefix={idPrefix}
      label={text.billLabel}
      line={no}
      shown={number}
      title={`${number}, ${due}`}
      details={{ id: `${idPrefix}-bill-${String(no)}-details`, text: due }}
    />
  );
}

function PickedBillName(props: CellProps & { index: number }) {
  const line = useLine(props.form.control, props.index);
  return <BillNameOf {...props} number={line.number} dueDate={line.due_date} />;
}

function BillNameCell(props: CellProps) {
  const { row, currency } = props;
  if (row.line !== undefined) {
    return <PickedBillName {...props} index={row.line} />;
  }
  const bill = row.candidate?.bill;
  return bill === undefined ? null : (
    <BillNameOf
      {...props}
      number={billLine(bill, currency.minor_unit).number}
      dueDate={bill.due_date}
      index={undefined}
    />
  );
}

function DueDateCell({ row }: CellProps) {
  const due = row.candidate?.bill.due_date ?? row.held?.order ?? '';
  return due === '' ? null : formatDate(due);
}

function OutstandingCell({ row, no, currency }: CellProps) {
  return (
    <LineAmount
      label={text.outstandingLabel}
      line={no}
      amount={row.candidate?.bill.outstanding}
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
}: CellProps & { name: 'cash' | 'discount'; label: string; required?: boolean }) {
  const bill = row.candidate?.bill;
  const isDiscount = name === 'discount';
  const onTyped = () => {
    // Not yet on a line while the row is picked by this typing: `start` marks it then.
    if (isDiscount && row.line !== undefined) {
      form.setValue(linePath(row.line, 'own_discount'), true);
    }
  };
  // Typed back to what the saved Draf holds, it is no change, so no longer the User's own.
  const settleOwnDiscount = (line: number) => {
    const { isDirty } = form.getFieldState(linePath(line, 'discount'));
    if (!isDirty && !form.getFieldState(linePath(line, 'bill_id')).isDirty) {
      form.setValue(linePath(line, 'own_discount'), false, { shouldDirty: true });
    }
  };
  // A Potongan the Termin gave is for a bill the Tunai pay off.
  const judge = (paid: OpenBill, index: number) => {
    const line = form.getValues(lineAt(index));
    const discount = discountOnLeaving(paid, line, currency.minor_unit);
    if (discount !== undefined) {
      fillValue(form, linePath(index, 'discount'), discount);
    }
  };
  return (
    <PickAmount
      control={form.control}
      idPrefix={idPrefix}
      name={row.line === undefined ? undefined : linePath(row.line, name)}
      label={label}
      no={no}
      required={required}
      minorUnit={currency.minor_unit}
      onStart={(typed) => {
        start(row, { [name]: typed, ...(isDiscount && { own_discount: true }) });
      }}
      onTyped={onTyped}
      onLeft={() => {
        if (row.line === undefined) {
          return;
        }
        if (isDiscount) {
          settleOwnDiscount(row.line);
        } else if (bill !== undefined) {
          judge(bill, row.line);
        }
      }}
    />
  );
}

/** What `line` leaves of its bill; less than 0 when it pays more, which Ajukan refuses. */
function remainingOf(bill: OpenBill, line: Line) {
  return subtractAmounts(
    subtractAmounts(bill.outstanding, discountOf(line)),
    parseAmount(line.cash) ?? '0',
  );
}

function PickedRemaining({ form, currency, row, no, index }: CellProps & { index: number }) {
  const line = useLine(form.control, index);
  const bill = row.candidate?.bill;
  return (
    <RemainingFigure
      label={text.remainingAfterLabel}
      line={no}
      remaining={bill && remainingOf(bill, line)}
      currency={currency}
    />
  );
}

/** A row not checked keeps all that is left of its bill. */
function RemainingCell(props: CellProps) {
  const { row, no, currency } = props;
  return row.line === undefined ? (
    <RemainingFigure
      label={text.remainingAfterLabel}
      line={no}
      remaining={row.candidate?.bill.outstanding}
      currency={currency}
    />
  ) : (
    <PickedRemaining {...props} index={row.line} />
  );
}

/** A Potongan that differs from what the Termin gives on this date: told, never refused. */
function VendorLineWarnings({
  form,
  currency,
  row,
  index,
}: CellShared & { row: BillRow; index: number }) {
  const line = useLine(form.control, index);
  const bill = row.candidate?.bill;
  // The bill's term discount on this date, once the line's Tunai pay it off.
  const termDiscount = bill && expectedDiscount(bill, line);
  return (
    <LineWarnings
      warnings={[
        termDiscount === undefined || compareAmounts(discountOf(line), termDiscount) === 0
          ? null
          : text.discountDiffers(formatAmount(termDiscount, currency.minor_unit)),
      ]}
    />
  );
}

function useLines(control: Control<VendorPaymentValues>) {
  return useWatch({ control, name: 'lines' });
}

function outstandingTotal(candidates: readonly BillCandidate[]): string {
  return sumAmounts(candidates.map(({ bill }) => bill.outstanding));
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
  // Of the bills open on the date: a row not checked keeps all of its own.
  const paid = lines.filter(({ bill_id }) => candidates.some(({ id }) => id === bill_id));
  return !isListed ? null : (
    <ColumnSum
      label={text.remainingTotalLabel}
      amount={subtractAmounts(
        outstandingTotal(candidates),
        sumAmounts([totalCash(paid), totalDiscount(paid)]),
      )}
      currency={currency}
    />
  );
}

/** A column of amounts typed on the rows, with their sum under it. */
function typedColumn(
  name: 'cash' | 'discount',
  title: string,
  sumLabel: string,
  total: (lines: readonly Line[]) => string,
  required = false,
): PickColumn<CellShared, BillRow> {
  return {
    key: name,
    title,
    holds: 'amount',
    Cell: (props) => <AmountCell {...props} name={name} label={title} required={required} />,
    Foot: (props) => <TypedSum {...props} label={sumLabel} total={total} />,
  };
}

const billColumns: readonly PickColumn<CellShared, BillRow>[] = [
  ...openDocumentColumns<BillCandidate, CellShared, BillRow>({
    name: { title: text.billLabel, Cell: BillNameCell, count: text.openCount },
    due: { title: text.dueDateLabel, Cell: DueDateCell },
    outstanding: {
      title: text.outstandingLabel,
      Cell: OutstandingCell,
      sumLabel: text.outstandingTotalLabel,
      total: outstandingTotal,
    },
  }),
  typedColumn('discount', text.discountLabel, text.discountTotalLabel, totalDiscount),
  typedColumn('cash', text.cashLabel, text.cashTotalLabel, totalCash, true),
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
function NoBills({ isAsked, isFetching }: { isAsked: boolean; isFetching: boolean }) {
  if (!isAsked) {
    return text.chooseVendorAndDate;
  }
  return isFetching ? text.loadingOpenBills : null;
}

/** Every bill the Vendor has open on the date, checked where the payment pays it. */
function BillGrid({ form, currency, idPrefix, picks, search }: PickProps) {
  const { control, getValues } = form;
  const { open, candidates, isAsked } = useBillCandidates(control);
  // Drawn again when what the rows are made of changes. Read from the form itself, which is ahead
  // of this subscription just after a row is checked, when its isian has to be there already.
  useWatch({ control, name: 'lines', compute: heldBills });
  const { rows, start, pick, unpick, pickAll, unpickAll } = usePickRows({
    candidates,
    lines: useCallback(() => getValues('lines'), [getValues]),
    held: heldBill,
    // A row started by typing has its Potongan from the Termin and no Tunai yet.
    started: useCallback(
      ({ bill }: BillCandidate) => ({ ...billLine(bill, currency.minor_unit), cash: '' }),
      [currency.minor_unit],
    ),
    checked: useCallback(
      ({ bill }: BillCandidate) => billLine(bill, currency.minor_unit),
      [currency.minor_unit],
    ),
    picks,
  });
  const isListed = open.data !== undefined;
  const shared = useMemo(
    () => ({ form, currency, idPrefix, isListed, candidates, start }),
    [form, currency, idPrefix, isListed, candidates, start],
  );
  const note = useCallback(
    (row: BillRow, index: number) => <VendorLineWarnings {...shared} row={row} index={index} />,
    [shared],
  );
  const nameOf = (row: BillRow) =>
    row.candidate === undefined
      ? getValues(linePath(row.line ?? 0, 'number'))
      : billLine(row.candidate.bill, currency.minor_unit).number;
  // A short list has no search box, so what was typed for another list hides none of its rows.
  const sought = candidates.length > searchFrom ? search : '';
  return (
    <PickGrid
      columns={billColumns}
      shared={shared}
      rows={rows}
      largest={formatAmount(outstandingTotal(candidates), currency.minor_unit)}
      isFound={(row) =>
        row.candidate !== undefined &&
        isSought(`${row.candidate.bill.number} ${row.candidate.bill.vendor_bill_number}`, sought)
      }
      canPick={(row) => row.candidate !== undefined}
      pickLabel={(row) => text.pickLabel(nameOf(row))}
      allLabel={text.pickAllLabel}
      onPick={pick}
      onPickAll={pickAll}
      onUnpick={unpick}
      onUnpickAll={unpickAll}
      note={note}
      empty={<NoBills isAsked={isAsked} isFetching={open.isFetching} />}
    />
  );
}

/** Under the table: the search of a long list, and why the list could not be loaded. */
function BillStrip({ form, search, onSearch }: PickProps) {
  const { open, candidates } = useBillCandidates(form.control);
  // Kept while Coba lagi loads it again, so the button stays where the User pressed it.
  const openFailure = useLoadFailure(open);
  return (
    <>
      {candidates.length > searchFrom && (
        <PickSearch label={text.searchLabel} value={search} onChange={onSearch} />
      )}
      <FoldedHelp label={text.linesHelpToggle} help={[text.linesHelp]} />
      {openFailure === null && open.data?.length === 0 && (
        <Typography.Text type="warning" role="status">
          {text.noOpenBills}
        </Typography.Text>
      )}
      {openFailure !== null && <LoadFailed message={text.openBillsFailed} retry={[open]} />}
    </>
  );
}

function usePaymentStanding({ form }: PartProps) {
  const { control } = form;
  const [vendorId, date, lines] = useWatch({
    control,
    name: ['vendor_id', 'document_date', 'lines'],
  });
  const open = useOpenBills(vendorId, date).data;
  return {
    blocks: lines.some((line) => {
      const bill = open?.find(({ id }) => id === line.bill_id);
      return bill !== undefined && compareAmounts(remainingOf(bill, line), '0') < 0;
    }),
  };
}

/**
 * The Total Tunai the lines add up to, in the bar: it is computed, never typed. Beside it what it
 * settles with the Potongan, the Biaya transfer, and what leaves the Rekening.
 */
function DocumentTotal({ form, currency }: PartProps) {
  const [lines, feeAmount] = useWatch({ control: form.control, name: ['lines', 'fee_amount'] });
  const cash = totalCash(lines);
  const fee = parseAmount(feeAmount) ?? '0';
  return (
    <TotalFigure
      before={[
        {
          id: 'vendor-payment-settled',
          label: text.settledTotalLabel,
          amount: sumAmounts([cash, totalDiscount(lines)]),
        },
        { id: 'vendor-payment-fee', label: text.feeLabel, amount: fee },
        { id: 'vendor-payment-outflow', label: text.outflowLabel, amount: sumAmounts([cash, fee]) },
      ]}
      id="vendor-payment-total"
      label={text.totalCashLabel}
      amount={cash}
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
  held: (document) => [
    document.vendor,
    document.cash_account,
    document.fee_account,
    document.fee_cost_center,
  ],
  focusFirstEmpty: ['vendor_id', 'document_date', 'cash_account_id'],
  useStanding: usePaymentStanding,
  Header: DocumentHeader,
  framed: {
    pick: { Grid: BillGrid, Strip: BillStrip, lineName: billNameOf },
    Total: DocumentTotal,
  },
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
  const { ap_bill_id, vendor_deposit_id, vendor_id } = newRoute.useSearch();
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
    <DocumentFormPage
      // Opened again for another party, the form starts over.
      key={vendor_id ?? ''}
      form={
        vendor_id === undefined
          ? vendorPaymentForm
          : openedFor(vendorPaymentForm, (options) =>
              options.vendors.some(({ id }) => id === vendor_id) ? { vendor_id } : {},
            )
      }
    />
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
