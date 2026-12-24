import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Flex, Select, Typography, theme } from 'antd';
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
import { DocumentTotals } from '../components/DocumentTotals';
import { LoadLines } from '../components/LoadLines';
import { RequirePermission } from '../components/RequirePermission';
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
function LoadInvoiceLines({ form, currency }: PartProps) {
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
  const { form, idPrefix } = props;
  const { control, setValue } = form;
  const { token } = theme.useToken();
  const options = offeredInvoices(props);
  return (
    <>
      <Flex gap={token.marginMD} wrap>
        <FormField
          control={control}
          name="sales_invoice_id"
          idPrefix={idPrefix}
          label={text.invoiceLabel}
          id="credit-note-invoice"
        >
          {(field, describedBy) => (
            <Select
              ref={field.ref}
              id="credit-note-invoice"
              placeholder={text.chooseInvoice}
              style={{ width: 420 }}
              showSearch={{ optionFilterProp: 'label' }}
              options={options}
              value={field.value === '' ? null : field.value}
              onChange={(id: string) => {
                field.onChange(id);
                // Another invoice's lines are no use here: the lines start over.
                setValue('lines', [], { shouldDirty: true });
              }}
              onBlur={field.onBlur}
              {...describedBy}
            />
          )}
        </FormField>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="document_date"
          label={text.dateLabel}
          id="credit-note-date"
        />
      </Flex>
      <TextField
        control={control}
        idPrefix={idPrefix}
        name="reason"
        label={text.reasonLabel}
        multiline
      />
      <Flex gap={token.marginMD} wrap>
        <Flex vertical flex={1}>
          <TextField
            control={control}
            idPrefix={idPrefix}
            name="buyer_note_number"
            label={text.buyerNoteNumberLabel}
          />
        </Flex>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="buyer_note_date"
          label={text.buyerNoteDateLabel}
          id="credit-note-buyer-note-date"
        />
      </Flex>
      <BuyerNoteGaps {...props} />
      <TextField
        control={control}
        idPrefix={idPrefix}
        name="notes"
        label={text.notesLabel}
        multiline
      />
      <Typography.Paragraph type="secondary">{text.linesHelp}</Typography.Paragraph>
      <LoadInvoiceLines {...props} />
    </>
  );
}

function DocumentLine({
  form,
  currency,
  idPrefix,
  index,
}: DocumentLineProps<CreditNote, CreditNoteFormOptions, CreditNoteValues>) {
  const no = index + 1;
  const { control, getValues, setValue } = form;
  const invoiceId = useWatch({ control, name: 'sales_invoice_id' });
  const invoiceLines = useInvoiceLines(invoiceId).data ?? [];
  const line = useWatch({ control, name: lineAt(index) });
  const format = (amount: string) => formatAmount(amount, currency.minor_unit);
  // An invoice line already on another line is not offered here.
  const taken = new Set(getValues('lines').map(({ invoice_line_no }) => invoice_line_no));
  const chosen = invoiceLineOf(invoiceLines, line);
  const left = chosen === undefined ? null : leftOf(chosen);
  const priced = pricedLine(chosen, line, currency.minor_unit);
  const amount = parseAmount(line.amount);
  return (
    <>
      <FormField control={control} name={linePath(index, 'invoice_line_no')} idPrefix={idPrefix}>
        {(field, describedBy) =>
          line.invoice_line_no === '' ? (
            <Select
              ref={field.ref}
              aria-label={messages.documentForm.inLine(text.invoiceLineLabel, no)}
              placeholder={text.chooseInvoiceLine}
              style={{ width: 360 }}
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
            <span
              ref={field.ref}
              tabIndex={-1}
              {...describedBy}
              style={{ display: 'inline-block', minWidth: 360, lineHeight: '32px' }}
            >
              {chosen === undefined
                ? `${text.invoiceLineLabel} ${line.invoice_line_no}`
                : text.invoiceLineText(
                    chosen.invoice_line_no,
                    chosen.description,
                    format(leftOf(chosen)),
                  )}
            </span>
          )
        }
      </FormField>
      <NumberInput
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'amount')}
        label={text.amountLabel}
        line={no}
        width={170}
        format={format}
      />
      {priced !== null && (
        <span
          style={{ lineHeight: '32px', minWidth: 190, whiteSpace: 'nowrap' }}
          aria-label={messages.documentForm.inLine(text.ppnLabel, no)}
        >
          {text.dppLabel} {format(priced.dpp)}, {text.ppnLabel} {format(priced.ppn)}
        </span>
      )}
      {left !== null && amount !== null && compareAmounts(amount, left) > 0 && (
        <Typography.Text type="danger" role="status" style={{ lineHeight: '32px' }}>
          {text.exceedsLine(format(left))}
        </Typography.Text>
      )}
    </>
  );
}

function PreviewTotals({ form, options, currency }: PartProps) {
  const { control } = form;
  const invoiceId = useWatch({ control, name: 'sales_invoice_id' });
  const lines = useWatch({ control, name: 'lines' });
  const { data } = useInvoiceLines(invoiceId);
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
  // Every other figure is worked from the invoice's lines: without them it would be a wrong one.
  if (invoiceId !== '' && data === undefined) {
    return <DocumentTotals rows={outstandingRows} minorUnit={currency.minor_unit} />;
  }
  const invoiceLines = data ?? [];
  const totals = creditNoteTotals(invoiceLines, lines, currency.minor_unit);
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
    { id: 'credit-note-total', label: text.totalLabel, amount: totals.total, final: true },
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
  Header: DocumentHeader,
  Line: DocumentLine,
  Totals: PreviewTotals,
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
    return <Loading title={text.newTitle} />;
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
