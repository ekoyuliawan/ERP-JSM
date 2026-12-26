import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Col, Typography } from 'antd';
import { useWatch } from 'react-hook-form';

import { DateField, NumberInput } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { BuyerNoteWarning } from '../components/BuyerNoteWarning';
import { FormField } from '../components/FormField';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import { HeaderFields } from '../components/HeaderFields';
import { type LineColumn, LineFigure } from '../components/LineGrid';
import { LoadLines } from '../components/LoadLines';
import { ReadValue } from '../components/ReadValue';
import { RequirePermission } from '../components/RequirePermission';
import { SettledWarning } from '../components/SettledWarning';
import { TextField } from '../components/TextField';
import { Loading } from '../components/Unavailable';
import { creditNoteFormApi, useInvoiceLines } from '../hooks/useCreditNotes';
import { useDocumentFormOptions } from '../hooks/useSourceDocument';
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
import { lineAt, linePath } from '../lib/documentForm';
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
  const { control, setValue } = form;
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
        setValue('lines', linesForInvoiceLines(loaded, currency.minor_unit), {
          shouldDirty: true,
        });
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
  const { control, setValue } = form;
  const options = offeredInvoices(props);
  return (
    <>
      <HeaderFields>
        <Col span={18}>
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
                  setValue('lines', [], { shouldDirty: true });
                  onLinesReplaced();
                }}
                onBlur={field.onBlur}
                {...describedBy}
              />
            )}
          </FormField>
        </Col>
        <Col span={6}>
          <DateField
            control={control}
            idPrefix={idPrefix}
            name="document_date"
            label={text.dateLabel}
            id="credit-note-date"
            required
          />
        </Col>
        <Col span={24}>
          <TextField
            control={control}
            idPrefix={idPrefix}
            name="reason"
            label={text.reasonLabel}
            multiline
            required
          />
        </Col>
        <Col span={12}>
          <TextField
            control={control}
            idPrefix={idPrefix}
            name="buyer_note_number"
            label={text.buyerNoteNumberLabel}
          />
        </Col>
        <Col span={6}>
          <DateField
            control={control}
            idPrefix={idPrefix}
            name="buyer_note_date"
            label={text.buyerNoteDateLabel}
            id="credit-note-buyer-note-date"
          />
        </Col>
        <Col span={24}>
          <BuyerNoteGaps {...props} />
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
      <Typography.Paragraph type="secondary">{text.linesHelp}</Typography.Paragraph>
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
  return { line, invoiceLines, chosen, priced: pricedLine(chosen, line, currency.minor_unit) };
}

/** The invoice line of a line: chosen among those with something left, then shown. */
function InvoiceLineCell(props: LineCellProps) {
  const { form, currency, idPrefix, index } = props;
  const { control, setValue } = form;
  const { line, invoiceLines, chosen } = useCancelledLine(props);
  const format = (amount: string) => formatAmount(amount, currency.minor_unit);
  const label = messages.documentForm.inLine(text.invoiceLineLabel, index + 1);
  const shown =
    chosen === undefined
      ? `${text.invoiceLineLabel} ${line.invoice_line_no}`
      : text.invoiceLineText(chosen.invoice_line_no, chosen.description);
  // An invoice line already on another line is not offered here.
  const taken = new Set(
    useWatch({
      control,
      name: 'lines',
      compute: (lines: CreditNoteValues['lines']) =>
        lines.map(({ invoice_line_no }) => invoice_line_no),
    }),
  );
  return (
    <FormField
      control={control}
      name={linePath(index, 'invoice_line_no')}
      idPrefix={idPrefix}
      required
    >
      {(field, describedBy) =>
        line.invoice_line_no === '' ? (
          <SelectInput
            ref={field.ref}
            aria-label={label}
            value={null}
            placeholder={text.chooseInvoiceLine}
            style={{ width: '100%' }}
            popupMatchSelectWidth={false}
            suffix={null}
            showSearch={{ optionFilterProp: 'label' }}
            options={invoiceLines
              .filter(
                (candidate) =>
                  !taken.has(String(candidate.invoice_line_no)) && isPositive(leftOf(candidate)),
              )
              .map((candidate) => ({
                value: String(candidate.invoice_line_no),
                label: text.invoiceLineOption(
                  candidate.invoice_line_no,
                  candidate.description,
                  format(leftOf(candidate)),
                ),
              }))}
            onChange={(value: string) => {
              field.onChange(value);
              const picked = invoiceLineNo(invoiceLines, value);
              if (picked !== undefined) {
                setValue(linePath(index, 'amount'), format(leftOf(picked)), {
                  shouldDirty: true,
                });
              }
            }}
            {...describedBy}
          />
        ) : (
          // Focusable, so an error the server puts on the chosen line can focus it.
          <ReadValue
            ref={field.ref}
            tabIndex={-1}
            aria-label={label}
            title={shown}
            aria-invalid={describedBy['aria-invalid']}
            aria-describedby={describedBy['aria-describedby']}
          >
            {shown}
          </ReadValue>
        )
      }
    </FormField>
  );
}

function LeftCell(props: LineCellProps) {
  const { chosen } = useCancelledLine(props);
  return chosen === undefined ? null : (
    <LineFigure
      label={messages.documentForm.inLine(text.lineLeftLabel, props.index + 1)}
      shown={formatAmount(leftOf(chosen), props.currency.minor_unit)}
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
  return priced === null ? null : (
    <LineFigure
      label={messages.documentForm.inLine(text.dppLabel, props.index + 1)}
      shown={formatAmount(priced.dpp, props.currency.minor_unit)}
    />
  );
}

function PpnCell(props: LineCellProps) {
  const { priced } = useCancelledLine(props);
  return priced === null ? null : (
    <LineFigure
      label={messages.documentForm.inLine(text.ppnLabel, props.index + 1)}
      shown={formatAmount(priced.ppn, props.currency.minor_unit)}
    />
  );
}

/** A Nilai dibatalkan above what is left of its invoice line: told before the server refuses it. */
function LineWarnings(props: LineCellProps) {
  const { line, chosen } = useCancelledLine(props);
  const amount = parseAmount(line.amount);
  return (
    <SettledWarning
      type="danger"
      message={
        chosen === undefined || amount === null || compareAmounts(amount, leftOf(chosen)) <= 0
          ? null
          : text.exceedsLine(formatAmount(leftOf(chosen), props.currency.minor_unit))
      }
    />
  );
}

const lineColumns: readonly LineColumn<LineCellProps>[] = [
  { key: 'invoice-line', title: text.invoiceLineLabel, required: true, Cell: InvoiceLineCell },
  { key: 'left', title: text.lineLeftLabel, align: 'end', holds: 'figure', Cell: LeftCell },
  {
    key: 'amount',
    title: text.amountLabel,
    required: true,
    align: 'end',
    holds: 'figure',
    Cell: AmountCell,
  },
  { key: 'dpp', title: text.dppLabel, align: 'end', holds: 'figure', Cell: DppCell },
  { key: 'ppn', title: text.ppnLabel, align: 'end', holds: 'figure', Cell: PpnCell },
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
    totals: creditNoteTotals(invoiceLines, lines, currency.minor_unit),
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
          remainingEstimatedPph23(invoiceLines, lines, currency.minor_unit),
          invoice.pph23_withheld_left,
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
  Header: DocumentHeader,
  framed: { columns: lineColumns, Note: LineWarnings, Total: NoteTotal },
  Totals: PreviewSummary,
};

/**
 * The form of a Nota Kredit opened from a Faktur Penjualan: it waits for the invoice's lines and the
 * invoices still offered, as read after this page opened, so the form starts with what is left now
 * and not with what a visit before it cached (the form reads its values only once). If the lines
 * cannot be read, the invoice is chosen and its lines are left to the Muat baris faktur button.
 */
function NewCreditNoteFrom({ invoiceId }: { invoiceId: string }) {
  const invoiceLines = useInvoiceLines(invoiceId);
  const options = useDocumentFormOptions(creditNotes, creditNoteFormApi.fetchOptions);
  if (!invoiceLines.isFetchedAfterMount || !options.isFetchedAfterMount) {
    return <Loading title={text.newTitle} framed />;
  }
  return (
    <DocumentFormPage
      form={{
        ...creditNoteForm,
        defaults: (document, day, options) =>
          document === undefined
            ? newCreditNoteValuesFor(
                day,
                invoiceId,
                options.invoices,
                invoiceLines.data ?? [],
                options.currency.minor_unit,
              )
            : creditNoteValues(document),
      }}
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
      <NewCreditNoteFrom invoiceId={sales_invoice_id} />
    </RequirePermission>
  );
}

export function EditCreditNotePage() {
  const { creditNoteId } = editRoute.useParams();
  return <DocumentFormPage form={creditNoteForm} id={creditNoteId} />;
}
