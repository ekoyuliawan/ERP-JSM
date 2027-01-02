import { getRouteApi } from '@tanstack/react-router';
import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning';
import { Typography, theme } from 'antd';
import { useCallback, useMemo } from 'react';
import { type Control, type UseFormReturn, useWatch } from 'react-hook-form';

import { ColumnSum } from '../components/ColumnSum';
import { DateField } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentPartProps,
  DocumentFormPage,
  type PickPartProps,
} from '../components/DocumentFormPage';
import { FilledDocumentForm } from '../components/FilledDocumentForm';
import { FormField } from '../components/FormField';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import { FoldedHelp } from '../components/FoldedHelp';
import { HeaderField, HeaderFields, HeaderNote } from '../components/HeaderFields';
import { LineAmount } from '../components/LineAmount';
import { LineDocumentCell } from '../components/LineDocumentCell';
import { LoadFailed } from '../components/LoadFailed';
import { NotesField } from '../components/NotesField';
import { PickAmount } from '../components/PickAmount';
import { type PickColumn, PickGrid } from '../components/PickGrid';
import { PickSearch } from '../components/PickSearch';
import { RequirePermission } from '../components/RequirePermission';
import { SettledWarning } from '../components/SettledWarning';
import { TextField } from '../components/TextField';
import { answeredSinceOpened } from '../hooks/useHasArrived';
import { creditNoteFormApi, useInvoiceLines } from '../hooks/useCreditNotes';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { usePickRows } from '../hooks/usePickRows';
import type {
  CancellableLine,
  CreditNote,
  CreditNoteFormOptions,
  CreditNoteInput,
  Currency,
} from '../lib/api/client';
import {
  type CreditNoteValues,
  buyerNoteGaps,
  creditNoteFields,
  creditNoteInput,
  creditNoteNetTotal,
  creditNoteSchema,
  creditNoteTotals,
  invoiceAllocation,
  creditNoteValues,
  emptyLine,
  invoiceLineOf,
  isIncompleteCreditNoteLine,
  leftOf,
  newCreditNoteValues,
  newCreditNoteValuesFor,
  pph23Correction,
  remainingEstimatedPph23,
  pricedLine,
} from '../lib/creditNoteForm';
import { emptyLines, lineAt, linePath } from '../lib/documentForm';
import { messages } from '../lib/messages';
import {
  compareAmounts,
  formatAmount,
  isPositive,
  parseAmount,
  subtractAmounts,
  sumAmounts,
} from '../lib/money';
import { type Pickable, type PickRow, isSought } from '../lib/pickRows';
import { creditNotes, documentPermission } from '../lib/sourceDocuments';
import { SelectInput } from '../components/SelectInput';
import { invoicePopupWidth } from '../theme';

const text = messages.creditNotes;
const shared = messages.documentForm;
const editRoute = getRouteApi('/shell/sales/credit-notes/$creditNoteId/edit');
const newRoute = getRouteApi('/shell/sales/credit-notes/new');

/** A longer list than this is searched rather than looked through. */
const searchFrom = 10;

type PartProps = DocumentPartProps<CreditNote, CreditNoteFormOptions, CreditNoteValues>;

/** The invoices the form offers, with the one a Draf already cancels if it no longer owes. */
function offeredInvoices({ options, saved, currency }: PartProps) {
  const format = (amount: string) => formatAmount(amount, currency.minor_unit);
  const offered = options.invoices.map((invoice) => ({
    value: invoice.id,
    label: text.invoiceOption(invoice.number, invoice.customer.name, format(invoice.outstanding)),
  }));
  const held = saved?.sales_invoice;
  return held === undefined || offered.some(({ value }) => value === held.id)
    ? offered
    : [...offered, { value: held.id, label: `${held.number} — ${saved?.customer.name ?? ''}` }];
}

/**
 * What is known of an invoice: as the form offers it, and as the Draf holds it. One with nothing
 * left to cancel is no longer offered to the Draf that follows it.
 */
function invoiceOf({ options, saved }: PartProps, id: string) {
  return {
    offered: options.invoices.find((invoice) => invoice.id === id),
    held: saved?.sales_invoice.id === id ? saved : undefined,
  };
}

/** The number of the invoice chosen, all that its isian has room to show of its choice. */
function invoiceNumber(props: PartProps, id: string): string {
  const { offered, held } = invoiceOf(props, id);
  return offered?.number ?? held?.sales_invoice.number ?? messages.unknownChoice;
}

/** Under the fields, what the isian of the chosen invoice leaves out: its Pelanggan and sisa. */
function ChosenInvoice(props: PartProps) {
  const { form, currency } = props;
  const invoiceId = useWatch({ control: form.control, name: 'sales_invoice_id' });
  if (invoiceId === '') {
    return <HeaderNote>{text.invoiceUnchosen}</HeaderNote>;
  }
  const { offered, held } = invoiceOf(props, invoiceId);
  const customer = offered?.customer.name ?? held?.customer.name;
  if (customer === undefined) {
    return null;
  }
  return (
    <HeaderNote>
      {offered !== undefined && isPositive(offered.outstanding)
        ? text.invoiceOwes(customer, formatAmount(offered.outstanding, currency.minor_unit))
        : text.invoiceSettled(customer)}
    </HeaderNote>
  );
}

/** What the chosen invoice's tax still asks of the buyer's note, as typed so far. */
function BuyerNoteGaps(props: PartProps) {
  const { token } = theme.useToken();
  const { control } = props.form;
  const [invoiceId, document_date, buyer_note_number, buyer_note_date] = useWatch({
    control,
    name: ['sales_invoice_id', 'document_date', 'buyer_note_number', 'buyer_note_date'],
  });
  // A Draf whose invoice has nothing left to cancel still names it: its tax comes with the Draf.
  const { offered, held } = invoiceOf(props, invoiceId);
  const tax = offered?.tax ?? held?.invoice_tax;
  const gaps = buyerNoteGaps(tax, { document_date, buyer_note_number, buyer_note_date });
  if (gaps.length === 0) {
    return null;
  }
  return (
    <HeaderNote>
      <WarningIcon
        role="img"
        aria-label={text.buyerNoteIncomplete}
        weight="fill"
        color={token.colorWarning}
      />{' '}
      {gaps.map((gap) => (gap === text.buyerNoteMissing ? text.buyerNoteMayFollow : gap)).join(' ')}
    </HeaderNote>
  );
}

function DocumentHeader(props: PartProps) {
  const { form, idPrefix, onLinesReplaced } = props;
  const { control } = form;
  const options = offeredInvoices(props);
  return (
    <>
      <HeaderFields>
        <HeaderField holds="name">
          <FormField
            control={control}
            name="sales_invoice_id"
            idPrefix={idPrefix}
            label={text.invoiceLabel}
            id="credit-note-invoice"
            required
          >
            {(field, describedBy) => (
              <SelectInput
                ref={field.ref}
                id="credit-note-invoice"
                placeholder={text.chooseInvoice}
                style={{ width: '100%' }}
                showSearch={{ optionFilterProp: 'label' }}
                popupMatchSelectWidth={invoicePopupWidth}
                labelRender={({ value }) => invoiceNumber(props, String(value))}
                options={options}
                value={field.value === '' ? null : field.value}
                onChange={(id: string) => {
                  field.onChange(id);
                  // Another invoice's lines are no use here: the lines start over.
                  emptyLines(form);
                  onLinesReplaced();
                }}
                onBlur={field.onBlur}
                {...describedBy}
              />
            )}
          </FormField>
        </HeaderField>
        <HeaderField>
          <DateField
            posts
            control={control}
            idPrefix={idPrefix}
            name="document_date"
            label={text.dateLabel}
            id="credit-note-date"
            required
          />
        </HeaderField>
        <HeaderField holds="name">
          <TextField
            control={control}
            idPrefix={idPrefix}
            name="reason"
            label={text.reasonLabel}
            multiline="folded"
            required
          />
        </HeaderField>
        <HeaderField holds="number">
          <TextField
            control={control}
            idPrefix={idPrefix}
            name="buyer_note_number"
            label={text.buyerNoteNumberLabel}
          />
        </HeaderField>
        <HeaderField>
          <DateField
            control={control}
            idPrefix={idPrefix}
            name="buyer_note_date"
            label={text.buyerNoteDateLabel}
            id="credit-note-buyer-note-date"
          />
        </HeaderField>
        <NotesField control={control} idPrefix={idPrefix} name="notes" label={text.notesLabel} />
      </HeaderFields>
      <ChosenInvoice {...props} />
      <BuyerNoteGaps {...props} />
    </>
  );
}

type PickProps = PickPartProps<CreditNote, CreditNoteFormOptions, CreditNoteValues>;

type Line = CreditNoteValues['lines'][number];

/** A line of the invoice, as a row of the form lists it. */
interface InvoiceLineCandidate extends Pickable {
  invoiceLine: CancellableLine;
}

type NoteRow = PickRow<InvoiceLineCandidate, Pickable>;

/** Where an invoice line sorts: by its number, which "10" after "9" would not do as text. */
function lineOrder(no: string): string {
  return no.padStart(6, '0');
}

/** The lines of the chosen invoice, in its own order. */
function useInvoiceLineCandidates(control: Control<CreditNoteValues>) {
  const invoiceId = useWatch({ control, name: 'sales_invoice_id' });
  const loaded = useInvoiceLines(invoiceId);
  const candidates = useMemo(
    () =>
      (loaded.data ?? []).map((invoiceLine) => {
        const id = String(invoiceLine.invoice_line_no);
        return { id, order: lineOrder(id), invoiceLine };
      }),
    [loaded.data],
  );
  return { loaded, candidates, isAsked: invoiceId !== '' };
}

/** What the rows need of a line: which invoice line it cancels, and where it sorts. */
function heldLine({ invoice_line_no }: Line): Pickable {
  return { id: invoice_line_no, order: lineOrder(invoice_line_no) };
}

function heldLines(lines: readonly Line[]): Pickable[] {
  return lines.map(heldLine);
}

/** Names a line as its undo does. */
function cancelledName(line: object): string {
  return 'invoice_line_no' in line ? text.lineName(String(line.invoice_line_no)) : '';
}

function hasLeft({ invoiceLine }: InvoiceLineCandidate): boolean {
  return isPositive(leftOf(invoiceLine));
}

/** What a row is called: the invoice line's number and description, once the lines are in. */
function rowName(row: NoteRow): string {
  const invoiceLine = row.candidate?.invoiceLine;
  return invoiceLine === undefined
    ? text.lineName(row.held?.id ?? '')
    : text.invoiceLineText(invoiceLine.invoice_line_no, invoiceLine.description);
}

interface CellShared {
  form: UseFormReturn<CreditNoteValues>;
  currency: Currency;
  idPrefix: string;
  /** Whether the list is in: without it there is no sum of it. */
  isListed: boolean;
  candidates: readonly InvoiceLineCandidate[];
  /** Checks a row with what was typed in it. */
  start: (row: NoteRow, typed: Partial<Line>) => void;
}

type CellProps = CellShared & { row: NoteRow; no: number };

/** The line of a checked row. */
function useLine(control: Control<CreditNoteValues>, index: number) {
  return useWatch({ control, name: lineAt(index) });
}

function InvoiceLineNameCell({ form, idPrefix, row, no }: CellProps) {
  const name = rowName(row);
  return (
    <LineDocumentCell
      control={form.control}
      name={row.line === undefined ? undefined : linePath(row.line, 'invoice_line_no')}
      idPrefix={idPrefix}
      label={text.invoiceLineLabel}
      line={no}
      shown={name}
      title={name}
    />
  );
}

function LeftCell({ row, no, currency }: CellProps) {
  const invoiceLine = row.candidate?.invoiceLine;
  return (
    <LineAmount
      label={text.lineLeftLabel}
      line={no}
      amount={invoiceLine && leftOf(invoiceLine)}
      currency={currency}
    />
  );
}

function AmountCell({ form, currency, idPrefix, row, no, start }: CellProps) {
  return (
    <PickAmount
      control={form.control}
      idPrefix={idPrefix}
      name={row.line === undefined ? undefined : linePath(row.line, 'amount')}
      label={text.amountLabel}
      no={no}
      required
      minorUnit={currency.minor_unit}
      // All of it has been cancelled already.
      disabled={row.candidate !== undefined && !hasLeft(row.candidate)}
      onStart={(typed) => {
        start(row, { amount: typed });
      }}
    />
  );
}

/** The DPP or PPN a checked row cancels, as the server will price it. */
function PricedFigure({
  form,
  currency,
  row,
  no,
  index,
  part,
}: CellProps & { index: number; part: 'dpp' | 'ppn' }) {
  const line = useLine(form.control, index);
  return (
    <LineAmount
      label={part === 'dpp' ? text.dppLabel : text.ppnLabel}
      line={no}
      amount={pricedLine(row.candidate?.invoiceLine, line, currency)?.[part]}
      currency={currency}
    />
  );
}

function DppCell(props: CellProps) {
  const { line } = props.row;
  return line === undefined ? null : <PricedFigure {...props} index={line} part="dpp" />;
}

function PpnCell(props: CellProps) {
  const { line } = props.row;
  return line === undefined ? null : <PricedFigure {...props} index={line} part="ppn" />;
}

/** Whether a line cancels more than is left of its invoice line, which Ajukan refuses. */
function exceedsLeft(line: Line, left: string) {
  return compareAmounts(parseAmount(line.amount) ?? '0', left) > 0;
}

/** A Nilai dibatalkan above what is left of its invoice line: told before the server refuses it. */
function LineWarnings({
  form,
  currency,
  row,
  index,
}: CellShared & { row: NoteRow; index: number }) {
  const line = useLine(form.control, index);
  const invoiceLine = row.candidate?.invoiceLine;
  return (
    <SettledWarning
      type="danger"
      message={
        invoiceLine === undefined || !exceedsLeft(line, leftOf(invoiceLine))
          ? null
          : text.exceedsLine(formatAmount(leftOf(invoiceLine), currency.minor_unit))
      }
    />
  );
}

function LineCount({ candidates, isListed }: CellShared) {
  return isListed ? text.openCount(candidates.length) : null;
}

/** What is left to cancel of all the invoice lines. */
function leftTotal(candidates: readonly InvoiceLineCandidate[]): string {
  return sumAmounts(candidates.map(({ invoiceLine }) => leftOf(invoiceLine)));
}

function LeftSum({ candidates, currency, isListed }: CellShared) {
  return !isListed ? null : (
    <ColumnSum label={text.leftTotalLabel} amount={leftTotal(candidates)} currency={currency} />
  );
}

/** What the checked rows add up to, of one of the columns. */
function CancelledSum({
  form,
  currency,
  candidates,
  isListed,
  label,
  total,
}: CellShared & { label: string; total: 'subtotal' | 'totalDpp' | 'totalPpn' }) {
  const lines = useWatch({ control: form.control, name: 'lines' });
  const totals = creditNoteTotals(
    candidates.map(({ invoiceLine }) => invoiceLine),
    lines,
    currency,
  );
  return isListed ? <ColumnSum label={label} amount={totals[total]} currency={currency} /> : null;
}

const noteColumns: readonly PickColumn<CellShared, NoteRow>[] = [
  {
    key: 'invoice-line',
    title: text.invoiceLineLabel,
    holds: 'name',
    Cell: InvoiceLineNameCell,
    Foot: LineCount,
  },
  {
    key: 'left',
    title: text.lineLeftLabel,
    holds: 'amount',
    reads: true,
    Cell: LeftCell,
    Foot: LeftSum,
  },
  {
    key: 'amount',
    title: text.amountLabel,
    holds: 'amount',
    Cell: AmountCell,
    Foot: (props) => <CancelledSum {...props} label={text.subtotalLabel} total="subtotal" />,
  },
  {
    key: 'dpp',
    title: text.dppLabel,
    holds: 'amount',
    reads: true,
    Cell: DppCell,
    Foot: (props) => <CancelledSum {...props} label={text.dppLabel} total="totalDpp" />,
  },
  {
    key: 'ppn',
    title: text.ppnLabel,
    holds: 'amount',
    reads: true,
    Cell: PpnCell,
    Foot: (props) => <CancelledSum {...props} label={text.ppnLabel} total="totalPpn" />,
  },
];

/** What stands in the table while there is no row: the strip says a list that came empty. */
function NoInvoiceLines({ isAsked, isFetching }: { isAsked: boolean; isFetching: boolean }) {
  if (!isAsked) {
    return text.chooseInvoiceFirst;
  }
  return isFetching ? text.loadingInvoiceLines : null;
}

/** Every line of the invoice, checked where the Nota Kredit cancels it. */
function InvoiceLineGrid({ form, currency, idPrefix, picks, search }: PickProps) {
  const { control, getValues } = form;
  const { loaded, candidates, isAsked } = useInvoiceLineCandidates(control);
  // Drawn again when what the rows are made of changes. Read from the form itself, which is ahead
  // of this subscription just after a row is checked, when its isian has to be there already.
  useWatch({ control, name: 'lines', compute: heldLines });
  const { rows, start, pick, unpick, pickAll, unpickAll } = usePickRows({
    candidates,
    lines: useCallback(() => getValues('lines'), [getValues]),
    held: heldLine,
    started: useCallback(
      ({ id }: InvoiceLineCandidate) => ({ invoice_line_no: id, amount: '' }),
      [],
    ),
    // Checking a row cancels all that is left of its invoice line.
    checked: useCallback(
      ({ id, invoiceLine }: InvoiceLineCandidate) => ({
        invoice_line_no: id,
        amount: formatAmount(leftOf(invoiceLine), currency.minor_unit),
      }),
      [currency.minor_unit],
    ),
    canPick: hasLeft,
    picks,
  });
  const isListed = loaded.data !== undefined;
  const shared = useMemo(
    () => ({ form, currency, idPrefix, isListed, candidates, start }),
    [form, currency, idPrefix, isListed, candidates, start],
  );
  const note = useCallback(
    (row: NoteRow, index: number) => <LineWarnings {...shared} row={row} index={index} />,
    [shared],
  );
  // A short list has no search box, so what was typed for another list hides none of its rows.
  const sought = candidates.length > searchFrom ? search : '';
  return (
    <PickGrid
      columns={noteColumns}
      shared={shared}
      rows={rows}
      largest={formatAmount(leftTotal(candidates), currency.minor_unit)}
      isFound={(row) => isSought(rowName(row), sought)}
      canPick={(row) => row.candidate !== undefined && hasLeft(row.candidate)}
      pickLabel={(row) => text.pickLabel(rowName(row))}
      allLabel={text.pickAllLabel}
      onPick={pick}
      onPickAll={pickAll}
      onUnpick={unpick}
      onUnpickAll={unpickAll}
      note={note}
      empty={<NoInvoiceLines isAsked={isAsked} isFetching={loaded.isFetching} />}
    />
  );
}

/** Under the table: the search of a long invoice, and why its lines could not be loaded. */
function InvoiceLineStrip({ form, search, onSearch }: PickProps) {
  const { loaded, candidates } = useInvoiceLineCandidates(form.control);
  // Kept while Coba lagi loads it again, so the button stays where the User pressed it.
  const failure = useLoadFailure(loaded);
  return (
    <>
      {candidates.length > searchFrom && (
        <PickSearch label={text.searchLabel} value={search} onChange={onSearch} />
      )}
      <FoldedHelp label={text.linesHelpToggle} help={[text.linesHelp]} />
      {failure === null && loaded.data?.length === 0 && (
        <Typography.Text type="warning" role="status">
          {text.noInvoiceLines}
        </Typography.Text>
      )}
      {failure !== null && <LoadFailed message={text.invoiceLinesFailed} retry={[loaded]} />}
    </>
  );
}

/** The totals of the lines typed so far; unknown while the chosen invoice's lines are not in. */
function usePreviewTotals({ form, currency }: PartProps) {
  const { control } = form;
  const invoiceId = useWatch({ control, name: 'sales_invoice_id' });
  const lines = useWatch({ control, name: 'lines' });
  const { data } = useInvoiceLines(invoiceId);
  // Every figure is worked from the invoice's lines: without them it would be a wrong one.
  if (invoiceId !== '' && data === undefined) {
    return undefined;
  }
  const invoiceLines = data ?? [];
  return {
    lines,
    invoiceLines,
    totals: creditNoteTotals(invoiceLines, lines, currency),
  };
}

/**
 * What the form works out of the Nota Kredit: the invoice it follows, what of its Total reaches the
 * receivable, and the PPh 23 it corrects. The figures are unknown while the chosen invoice's lines
 * are not in.
 */
function useNoteFigures(props: PartProps) {
  const { form, options, saved, currency } = props;
  const preview = usePreviewTotals(props);
  const invoiceId = useWatch({ control: form.control, name: 'sales_invoice_id' });
  const invoice = options.invoices.find(({ id }) => id === invoiceId);
  // A Draf whose invoice has nothing left to cancel still follows it.
  const collected =
    invoice?.ppn_collected_by_customer ??
    (saved?.sales_invoice.id === invoiceId && saved.ppn_collected_by_customer);
  if (preview === undefined) {
    return { invoice, collected, worked: undefined };
  }
  const { lines, invoiceLines, totals } = preview;
  // What reaches the receivable is netTotal less the PPh 23 the Customer withheld above what the services that
  // stay are estimated at.
  const correction =
    invoice === undefined
      ? '0'
      : pph23Correction(
          // What the deducted Uang Muka already carried is no longer part of the estimate.
          subtractAmounts(
            remainingEstimatedPph23(invoiceLines, lines, currency),
            invoice.total_deposit_pph23,
          ),
          invoice.pph23_withheld_left,
          currency,
        );
  return {
    invoice,
    collected,
    worked: {
      lines,
      invoiceLines,
      totals,
      correction,
      ...creditNoteNetTotal(totals, collected),
    },
  };
}

function useNoteStanding(props: PartProps) {
  const { form, currency } = props;
  const { control } = form;
  const { collected, worked } = useNoteFigures(props);
  const reason = useWatch({ control, name: 'reason' });
  const lines = useWatch({ control, name: 'lines' });
  const invoiceLines = worked?.invoiceLines ?? [];
  // Named as the rows are, by the invoice line they cancel.
  const incompleteAt = lines
    .filter(isIncompleteCreditNoteLine)
    .map((line) => Number(line.invoice_line_no))
    .toSorted((a, b) => a - b);
  const lacking = [
    ...(reason.trim() === '' ? [text.reasonMissing] : []),
    ...(incompleteAt.length > 0 ? [shared.incompleteLines(incompleteAt)] : []),
    ...(lines.length === 0 ? [shared.noLines] : []),
  ].join('; ');
  const exceeds = lines.some((line) => {
    const chosen = invoiceLineOf(invoiceLines, line);
    return chosen !== undefined && exceedsLeft(line, leftOf(chosen));
  });
  // Refused by Ajukan, and only of lines that all have their value: without one it is worked from nothing.
  const overCorrected =
    worked !== undefined &&
    lines.length > 0 &&
    lines.every((line) => isPositive(parseAmount(line.amount) ?? '0')) &&
    compareAmounts(worked.correction, worked.netTotal) > 0;
  const format = (amount: string) => formatAmount(amount, currency.minor_unit);
  return {
    ...(lacking === '' ? {} : { lacking }),
    ...(overCorrected && {
      said: text.pph23OverNote(format(worked.correction), format(worked.netTotal), collected),
    }),
    blocks: lacking !== '' || exceeds || overCorrected,
  };
}

/**
 * The Nota Kredit's Total, in the bar, beside what becomes of it: what the invoice still owes, the
 * PPh 23 corrected, how much reduces the invoice and how much is Kredit Pelanggan. Over an invoice
 * whose PPN the Pelanggan collects, those are taken from Nilai ke piutang, which then leads.
 */
function NoteTotal(props: PartProps) {
  const { currency } = props;
  const { invoice, collected, worked } = useNoteFigures(props);
  const outstandingRows =
    invoice === undefined
      ? []
      : [
          {
            id: 'credit-note-outstanding',
            label: text.outstandingLabel,
            amount: invoice.outstanding,
          },
        ];
  if (worked === undefined) {
    return <DocumentTotals rows={outstandingRows} minorUnit={currency.minor_unit} />;
  }
  const { lines, totals, ppnCollected, netTotal, correction } = worked;
  // No split of a note smaller than its Koreksi PPh 23, which Ajukan refuses: it would be below zero.
  const allocation =
    invoice === undefined || compareAmounts(correction, netTotal) > 0
      ? undefined
      : invoiceAllocation(subtractAmounts(netTotal, correction), invoice.outstanding);
  const provisional = lines.some(isIncompleteCreditNoteLine);
  const total = {
    id: 'credit-note-total',
    label: provisional ? shared.provisionalTotalLabel : text.totalLabel,
    amount: totals.total,
  };
  const collectedRows = collected
    ? [
        total,
        { id: 'credit-note-ppn-collected', label: text.ppnCollectedLabel, amount: ppnCollected },
      ]
    : [];
  const lead = collected
    ? {
        id: 'credit-note-net-total',
        label: provisional ? text.provisionalNetTotalLabel : text.netTotalLabel,
        amount: netTotal,
      }
    : total;
  return (
    <TotalFigure
      before={[
        ...outstandingRows,
        ...collectedRows,
        ...(isPositive(correction)
          ? [{ id: 'credit-note-pph23', label: text.pph23CorrectionLabel, amount: correction }]
          : []),
        ...(allocation === undefined
          ? []
          : [
              {
                id: 'credit-note-reduction',
                label: text.reductionLabel,
                amount: allocation.reduction,
              },
              {
                id: 'credit-note-credit',
                label: text.creditMadeLabel,
                amount: allocation.credit,
              },
            ]),
      ]}
      {...lead}
      minorUnit={currency.minor_unit}
    />
  );
}

/** Every figure of a Draf is worked from its invoice's lines. */
function useInvoiceLinesAnswered(draft: CreditNote | undefined) {
  return answeredSinceOpened(useInvoiceLines(draft?.sales_invoice.id ?? ''));
}

const creditNoteForm: DocumentFormDeclaration<
  CreditNote,
  CreditNoteFormOptions,
  CreditNoteValues,
  CreditNoteInput
> = {
  document: creditNotes,
  text,
  idPrefix: 'credit-note',
  fetchOptions: creditNoteFormApi.fetchOptions,
  create: creditNoteFormApi.create,
  update: creditNoteFormApi.update,
  schema: (currency) => creditNoteSchema(currency),
  defaults: (document, day) =>
    document === undefined ? newCreditNoteValues(day) : creditNoteValues(document),
  fields: creditNoteFields,
  toInput: creditNoteInput,
  emptyLine,
  held: (document) => [document.customer],
  focusFirstEmpty: ['sales_invoice_id', 'document_date', 'reason'],
  useStanding: useNoteStanding,
  useAnswered: useInvoiceLinesAnswered,
  needsLine: { message: text.lineRequired, after: 'sales_invoice_id' },
  Header: DocumentHeader,
  framed: {
    pick: { Grid: InvoiceLineGrid, Strip: InvoiceLineStrip, lineName: cancelledName },
    Total: NoteTotal,
  },
};

/**
 * The form of a Nota Kredit opened from a Faktur Penjualan: it starts with what is left of the
 * invoice's lines now, checked. If the lines cannot be read, the invoice is chosen and its lines are
 * left to be checked once they are.
 */
function NewCreditNoteFrom({ invoiceId }: { invoiceId: string }) {
  const invoiceLines = useInvoiceLines(invoiceId);
  return (
    <FilledDocumentForm
      form={creditNoteForm}
      waitFor={invoiceLines}
      fill={() => invoiceLines.data ?? []}
      values={(lines, options, day) =>
        newCreditNoteValuesFor(day, invoiceId, options.invoices, lines, options.currency.minor_unit)
      }
    />
  );
}

export function NewCreditNotePage() {
  const { sales_invoice_id } = newRoute.useSearch();
  return sales_invoice_id === undefined ? (
    <DocumentFormPage form={creditNoteForm} />
  ) : (
    // DocumentFormPage asks the same, but only after NewCreditNoteFrom has read the invoice's lines.
    <RequirePermission permission={documentPermission(creditNotes, 'create')}>
      <NewCreditNoteFrom key={sales_invoice_id} invoiceId={sales_invoice_id} />
    </RequirePermission>
  );
}

export function EditCreditNotePage() {
  const { creditNoteId } = editRoute.useParams();
  return <DocumentFormPage form={creditNoteForm} id={creditNoteId} />;
}
