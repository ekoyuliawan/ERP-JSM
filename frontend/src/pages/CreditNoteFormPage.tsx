import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { useWatch } from 'react-hook-form';

import { DateField, NumberInput } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { BuyerNoteWarning } from '../components/BuyerNoteWarning';
import { FilledDocumentForm } from '../components/FilledDocumentForm';
import { FormField } from '../components/FormField';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import { HeaderField, HeaderFields, HeaderNote } from '../components/HeaderFields';
import { LineAmount } from '../components/LineAmount';
import { LineDocumentCell } from '../components/LineDocumentCell';
import type { LineColumn } from '../components/LineGrid';
import { LoadLines } from '../components/LoadLines';
import { NotesField } from '../components/NotesField';
import { RequirePermission } from '../components/RequirePermission';
import { SettledWarning } from '../components/SettledWarning';
import { TextField } from '../components/TextField';
import { creditNoteFormApi, useInvoiceLines } from '../hooks/useCreditNotes';
import type { CreditNote, CreditNoteFormOptions, CreditNoteInput } from '../lib/api/client';
import {
  type CreditNoteValues,
  buyerNoteGaps,
  creditNoteFields,
  creditNoteInput,
  creditNoteSchema,
  creditNoteTotals,
  invoiceAllocation,
  creditNoteValues,
  emptyLine,
  invoiceLineNo,
  invoiceLineOf,
  leftOf,
  linesForInvoiceLines,
  newCreditNoteValues,
  newCreditNoteValuesFor,
  pph23Correction,
  remainingEstimatedPph23,
  pricedLine,
} from '../lib/creditNoteForm';
import { emptyLines, fillValue, lineAt, linePath } from '../lib/documentForm';
import { messages } from '../lib/messages';
import {
  compareAmounts,
  formatAmount,
  isPositive,
  parseAmount,
  subtractAmounts,
} from '../lib/money';
import { creditNotes, documentPermission } from '../lib/sourceDocuments';
import { SelectInput } from '../components/SelectInput';

const text = messages.creditNotes;
const editRoute = getRouteApi('/shell/sales/credit-notes/$creditNoteId/edit');
const newRoute = getRouteApi('/shell/sales/credit-notes/new');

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
    : [...offered, { value: held.id, label: `${held.number} - ${saved?.customer.name ?? ''}` }];
}

/** Fills the lines with all that is left of each line of the chosen Faktur Penjualan. */
function LoadInvoiceLines({ form, currency, onLinesReplaced }: PartProps) {
  const { control } = form;
  const invoiceId = useWatch({ control, name: 'sales_invoice_id' });
  const invoiceLines = useInvoiceLines(invoiceId);
  return (
    <LoadLines
      helpId="credit-note-load-help"
      label={text.loadInvoiceLines}
      help={invoiceId === '' ? text.chooseInvoiceFirst : text.loadInvoiceLinesHelp}
      query={invoiceLines}
      failedText={text.invoiceLinesFailed}
      emptyText={text.noInvoiceLines}
      onLoad={(loaded) => {
        fillValue(form, 'lines', linesForInvoiceLines(loaded, currency.minor_unit));
        onLinesReplaced();
      }}
    />
  );
}

/** What the chosen invoice's tax still asks of the buyer's note, as typed so far. */
function BuyerNoteGaps({ form, options, saved }: PartProps) {
  const { control } = form;
  const [invoiceId, document_date, buyer_note_number, buyer_note_date] = useWatch({
    control,
    name: ['sales_invoice_id', 'document_date', 'buyer_note_number', 'buyer_note_date'],
  });
  // A Draf whose invoice no longer owes anything still names it: its tax comes with the Draf.
  const tax =
    options.invoices.find((invoice) => invoice.id === invoiceId)?.tax ??
    (saved?.sales_invoice.id === invoiceId ? saved.invoice_tax : undefined);
  return (
    <BuyerNoteWarning
      gaps={buyerNoteGaps(tax, { document_date, buyer_note_number, buyer_note_date })}
    />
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
      <BuyerNoteGaps {...props} />
      <HeaderNote>{text.linesHelp}</HeaderNote>
      <LoadInvoiceLines {...props} />
    </>
  );
}

type LineCellProps = DocumentLineProps<CreditNote, CreditNoteFormOptions, CreditNoteValues>;

/** A line beside the invoice line it cancels, unknown while the invoice's lines are not in. */
function useCancelledLine({ form, currency, index }: LineCellProps) {
  const { control } = form;
  const invoiceId = useWatch({ control, name: 'sales_invoice_id' });
  const invoiceLines = useInvoiceLines(invoiceId).data ?? [];
  const line = useWatch({ control, name: lineAt(index) });
  const chosen = invoiceLineOf(invoiceLines, line);
  return { line, invoiceLines, chosen, priced: pricedLine(chosen, line, currency) };
}

/** The invoice line of a line: chosen among those with something left, then shown. */
function InvoiceLineCell(props: LineCellProps) {
  const { form, currency, idPrefix, index } = props;
  const { control } = form;
  const { line, invoiceLines, chosen } = useCancelledLine(props);
  const format = (amount: string) => formatAmount(amount, currency.minor_unit);
  const shown =
    chosen === undefined
      ? `${text.invoiceLineLabel} ${line.invoice_line_no}`
      : text.invoiceLineText(chosen.invoice_line_no, chosen.description);
  const taken = new Set(
    useWatch({
      control,
      name: 'lines',
      compute: (lines: CreditNoteValues['lines']) =>
        lines.map(({ invoice_line_no }) => invoice_line_no),
    }),
  );
  return (
    <LineDocumentCell
      control={control}
      name={linePath(index, 'invoice_line_no')}
      idPrefix={idPrefix}
      label={text.invoiceLineLabel}
      line={index + 1}
      placeholder={text.chooseInvoiceLine}
      options={() =>
        invoiceLines
          .filter((candidate) => isPositive(leftOf(candidate)))
          .map((candidate) => ({
            value: String(candidate.invoice_line_no),
            label: text.invoiceLineOption(
              candidate.invoice_line_no,
              candidate.description,
              format(leftOf(candidate)),
            ),
          }))
      }
      taken={taken}
      onChoose={(value) => {
        const picked = invoiceLineNo(invoiceLines, value);
        if (picked !== undefined) {
          fillValue(form, linePath(index, 'amount'), format(leftOf(picked)));
        }
      }}
      shown={shown}
      title={shown}
    />
  );
}

function LeftCell(props: LineCellProps) {
  const { chosen } = useCancelledLine(props);
  return (
    <LineAmount
      label={text.lineLeftLabel}
      line={props.index + 1}
      amount={chosen && leftOf(chosen)}
      currency={props.currency}
    />
  );
}

function AmountCell({ form, currency, idPrefix, index }: LineCellProps) {
  return (
    <NumberInput
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, 'amount')}
      label={text.amountLabel}
      line={index + 1}
      required
      width="100%"
      format={(amount) => formatAmount(amount, currency.minor_unit)}
    />
  );
}

function DppCell(props: LineCellProps) {
  const { priced } = useCancelledLine(props);
  return (
    <LineAmount
      label={text.dppLabel}
      line={props.index + 1}
      amount={priced?.dpp}
      currency={props.currency}
    />
  );
}

function PpnCell(props: LineCellProps) {
  const { priced } = useCancelledLine(props);
  return (
    <LineAmount
      label={text.ppnLabel}
      line={props.index + 1}
      amount={priced?.ppn}
      currency={props.currency}
    />
  );
}

/** Whether a line cancels more than is left of its invoice line, which Ajukan refuses. */
function exceedsLeft(line: CreditNoteValues['lines'][number], left: string) {
  return compareAmounts(parseAmount(line.amount) ?? '0', left) > 0;
}

/** A Nilai dibatalkan above what is left of its invoice line: told before the server refuses it. */
function LineWarnings(props: LineCellProps) {
  const { line, chosen } = useCancelledLine(props);
  return (
    <SettledWarning
      type="danger"
      message={
        chosen === undefined || !exceedsLeft(line, leftOf(chosen))
          ? null
          : text.exceedsLine(formatAmount(leftOf(chosen), props.currency.minor_unit))
      }
    />
  );
}

const lineColumns: readonly LineColumn<LineCellProps>[] = [
  { key: 'invoice-line', title: text.invoiceLineLabel, required: true, Cell: InvoiceLineCell },
  {
    key: 'left',
    title: text.lineLeftLabel,
    align: 'end',
    holds: 'figure',
    reads: true,
    Cell: LeftCell,
  },
  {
    key: 'amount',
    title: text.amountLabel,
    required: true,
    align: 'end',
    holds: 'figure',
    Cell: AmountCell,
  },
  { key: 'dpp', title: text.dppLabel, align: 'end', holds: 'figure', reads: true, Cell: DppCell },
  { key: 'ppn', title: text.ppnLabel, align: 'end', holds: 'figure', reads: true, Cell: PpnCell },
];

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

function useNoteStanding({ form }: PartProps) {
  const { control } = form;
  const invoiceId = useWatch({ control, name: 'sales_invoice_id' });
  const lines = useWatch({ control, name: 'lines' });
  const invoiceLines = useInvoiceLines(invoiceId).data ?? [];
  return {
    blocks: lines.some((line) => {
      const chosen = invoiceLineOf(invoiceLines, line);
      return chosen !== undefined && exceedsLeft(line, leftOf(chosen));
    }),
  };
}

/** The Nota Kredit's Total, in the bar. */
function NoteTotal(props: PartProps) {
  const preview = usePreviewTotals(props);
  return preview === undefined ? null : (
    <TotalFigure
      id="credit-note-total"
      label={text.totalLabel}
      amount={preview.totals.total}
      minorUnit={props.currency.minor_unit}
    />
  );
}

function PreviewSummary(props: PartProps) {
  const { form, options, currency } = props;
  const preview = usePreviewTotals(props);
  const invoiceId = useWatch({ control: form.control, name: 'sales_invoice_id' });
  const invoice = options.invoices.find(({ id }) => id === invoiceId);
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
  if (preview === undefined) {
    return <DocumentTotals rows={outstandingRows} minorUnit={currency.minor_unit} />;
  }
  const { lines, invoiceLines, totals } = preview;
  // What reaches the receivable is the Total less the PPh 23 the Customer withheld above what the services that stay
  // are estimated at.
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
  const allocation =
    invoice === undefined
      ? undefined
      : invoiceAllocation(subtractAmounts(totals.total, correction), invoice.outstanding);
  const rows = [
    { id: 'credit-note-subtotal', label: text.subtotalLabel, amount: totals.subtotal },
    { id: 'credit-note-dpp', label: text.dppLabel, amount: totals.totalDpp },
    { id: 'credit-note-ppn', label: text.ppnLabel, amount: totals.totalPpn },
    ...(isPositive(correction)
      ? [{ id: 'credit-note-pph23', label: text.pph23CorrectionLabel, amount: correction }]
      : []),
    ...outstandingRows,
    ...(allocation === undefined
      ? []
      : [
          { id: 'credit-note-reduction', label: text.reductionLabel, amount: allocation.reduction },
          { id: 'credit-note-credit', label: text.creditMadeLabel, amount: allocation.credit },
        ]),
  ];
  return <DocumentTotals rows={rows} minorUnit={currency.minor_unit} />;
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
  resolver: (currency) => zodResolver(creditNoteSchema(currency)),
  defaults: (document, day) =>
    document === undefined ? newCreditNoteValues(day) : creditNoteValues(document),
  fields: creditNoteFields,
  toInput: creditNoteInput,
  emptyLine,
  held: (document) => [document.customer],
  focusFirstEmpty: ['sales_invoice_id', 'document_date', 'reason'],
  useStanding: useNoteStanding,
  Header: DocumentHeader,
  framed: { columns: lineColumns, namesOnce: true, Note: LineWarnings, Total: NoteTotal },
  Totals: PreviewSummary,
};

/**
 * The form of a Nota Kredit opened from a Faktur Penjualan: it starts with what is left of the
 * invoice's lines now. If the lines cannot be read, the invoice is chosen and its lines are left to
 * the Muat baris faktur button.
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
