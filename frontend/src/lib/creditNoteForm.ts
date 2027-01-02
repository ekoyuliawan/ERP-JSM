import { z } from 'zod';

import type {
  CancellableLine,
  CreditNote,
  CreditNoteInput,
  CreditNoteInvoiceTax,
  Currency,
} from './api/client';
import { formatDate, isDate, optionalDate, requiredDate } from './dates';
import { documentFields, documentLines, documentText, positiveAmount } from './documentForm';
import {
  type DocumentTotals,
  type PricedLine,
  documentTotals,
  previewLine,
  priceLine,
  taxDecimals,
  taxRuleOf,
} from './lineTax';
import { messages } from './messages';
import {
  compareAmounts,
  formatAmount,
  isPositive,
  parseAmount,
  subtractAmounts,
  sumAmounts,
} from './money';

const text = messages.creditNotes;

const NOTHING = '0';

/**
 * A line as the form holds it: the Faktur Penjualan line it cancels ("" until chosen, else its
 * number) and the Nilai dibatalkan typed in id-ID form. What the invoice line is, and what is left
 * of it, is read from the invoice's lines when they are shown.
 */
export interface CreditNoteLineValues {
  invoice_line_no: string;
  amount: string;
}

export interface CreditNoteValues {
  sales_invoice_id: string;
  document_date: string;
  reason: string;
  buyer_note_number: string;
  buyer_note_date: string;
  notes: string;
  lines: CreditNoteLineValues[];
}

/**
 * The draft rules the server also checks, so most mistakes show before saving. A Draf may leave
 * the Alasan and a line's Nilai dibatalkan empty: it is saved incomplete, and Ajukan says what is
 * missing.
 */
export function creditNoteSchema(currency: Currency) {
  const line = z.object({
    invoice_line_no: z.string().min(1, { error: text.invoiceLineRequired }),
    amount: positiveAmount(currency, text, { partial: true }),
  });
  return z
    .object({
      sales_invoice_id: z.string().min(1, { error: text.invoiceRequired }),
      document_date: requiredDate(text.dateRequired),
      reason: documentText('long'),
      buyer_note_number: documentText('short'),
      buyer_note_date: optionalDate(),
      notes: documentText('long'),
      lines: documentLines(line),
    })
    .superRefine((values, ctx) => {
      // The number and date of the buyer's note come together.
      if ((values.buyer_note_number === '') !== (values.buyer_note_date === '')) {
        ctx.addIssue({
          code: 'custom',
          path: [values.buyer_note_number === '' ? 'buyer_note_number' : 'buyer_note_date'],
          message: text.buyerNotePair,
        });
      }
    }) satisfies z.ZodType<CreditNoteValues>;
}

const headerFields = [
  'sales_invoice_id',
  'document_date',
  'reason',
  'buyer_note_number',
  'buyer_note_date',
  'notes',
] as const;
const lineFields = ['invoice_line_no', 'amount'] as const;

/** Every field the form shows a server error on, for a form with `lineCount` lines. */
export function creditNoteFields(lineCount: number) {
  return documentFields(headerFields, lineFields, lineCount);
}

export function emptyLine(): CreditNoteLineValues {
  return { invoice_line_no: '', amount: '' };
}

export function newCreditNoteValues(today: string): CreditNoteValues {
  return {
    sales_invoice_id: '',
    document_date: today,
    reason: '',
    buyer_note_number: '',
    buyer_note_date: '',
    notes: '',
    lines: [],
  };
}

export function creditNoteValues(document: CreditNote): CreditNoteValues {
  const minorUnit = document.currency.minor_unit;
  return {
    sales_invoice_id: document.sales_invoice.id,
    document_date: document.document_date,
    reason: document.reason,
    buyer_note_number: document.buyer_note_number ?? '',
    buyer_note_date: document.buyer_note_date ?? '',
    notes: document.notes ?? '',
    // In the order of the form's rows, that of the invoice.
    lines: document.lines
      .toSorted((a, b) => a.invoice_line_no - b.invoice_line_no)
      .map((line) => ({
        invoice_line_no: String(line.invoice_line_no),
        amount: line.amount === undefined ? '' : formatAmount(line.amount, minorUnit),
      })),
  };
}

/**
 * The request for values that passed the schema: amounts become exact decimal strings, and one
 * not typed yet is left out.
 */
export function creditNoteInput(values: CreditNoteValues): CreditNoteInput {
  return {
    sales_invoice_id: values.sales_invoice_id,
    document_date: values.document_date,
    reason: values.reason,
    ...(values.buyer_note_number === ''
      ? {}
      : { buyer_note_number: values.buyer_note_number, buyer_note_date: values.buyer_note_date }),
    ...(values.notes === '' ? {} : { notes: values.notes }),
    lines: values.lines.map((line) => ({
      invoice_line_no: Number(line.invoice_line_no),
      ...(line.amount.trim() === '' ? {} : { amount: parseAmount(line.amount) ?? line.amount }),
    })),
  };
}

/**
 * What a Nota Kredit over an invoice with PPN still lacks of the buyer's cancellation note before it
 * may be posted, as the server will say at Posting: the invoice's Faktur Pajak, the note's number and
 * date, and a Nota Kredit dated as the note. Nothing for an invoice without PPN, and nothing yet while
 * the invoice is not chosen. Submitting is not held back by any of it, so these are warnings.
 */
export function buyerNoteGaps(
  tax: CreditNoteInvoiceTax | undefined,
  note: Pick<CreditNoteValues, 'document_date' | 'buyer_note_number' | 'buyer_note_date'>,
): string[] {
  if (tax === undefined || !isPositive(tax.total_ppn)) {
    return [];
  }
  const gaps: string[] = [];
  if (tax.tax_invoice_number === undefined) {
    gaps.push(text.taxInvoiceMissing);
  }
  if (note.buyer_note_number === '' || !isDate(note.buyer_note_date)) {
    gaps.push(text.buyerNoteMissing);
  } else if (note.buyer_note_date !== note.document_date) {
    gaps.push(text.buyerNoteDateDiffers(formatDate(note.buyer_note_date)));
  }
  return gaps;
}

/**
 * The PPh 23 a Nota Kredit corrects, as the server computes it at Posting: what the Customer withheld on the
 * invoice and on its Uang Muka that no Nota Kredit has corrected yet, less the Perkiraan PPh 23 of the services that stay once this Nota
 * Kredit cancels its share (remainingEstimate), and never below nothing. The Bukti Potong need only cover the PPh 23
 * of the services still given, so only the excess is corrected. The correction takes the receivable down with the
 * Total, and those Bukti Potong wait for a corrected one.
 */
export function pph23Correction(
  remainingEstimate: string,
  withheldLeft: string,
  currency: Currency,
): string {
  const left = isPositive(withheldLeft) ? withheldLeft : NOTHING;
  const stays = isPositive(remainingEstimate) ? remainingEstimate : NOTHING;
  const excess = subtractAmounts(left, stays);
  // Less than one rupiah over is only cents withheld before the estimate was rounded (ADR 0022).
  const onlyCents = taxDecimals(currency) === 0 && compareAmounts(excess, '1') < 0;
  return isPositive(excess) && !onlyCents ? excess : NOTHING;
}

/**
 * The Perkiraan PPh 23 of what stays of the invoice's lines once the form's lines cancel their share: each line's
 * value less what POSTED Nota Kredit cancelled and less what the form cancels of it, priced at its Tax Code as the
 * invoice's estimate is. A form amount not typed yet cancels nothing.
 */
export function remainingEstimatedPph23(
  invoiceLines: readonly CancellableLine[],
  lines: readonly CreditNoteLineValues[],
  currency: Currency,
): string {
  const estimates = invoiceLines.map((invoiceLine) => {
    const typed = lines
      .filter((line) => line.invoice_line_no === String(invoiceLine.invoice_line_no))
      .map((line) => parseAmount(line.amount) ?? NOTHING);
    const stays = subtractAmounts(leftOf(invoiceLine), sumAmounts(typed));
    const priced = priceLine(
      '1',
      isPositive(stays) ? stays : NOTHING,
      invoiceLine.tax_code === undefined ? null : taxRuleOf(invoiceLine.tax_code),
      currency,
    );
    return priced.pph23;
  });
  return sumAmounts(estimates);
}

/**
 * How a Nota Kredit of total divides over an invoice that still owes outstanding, as the server splits it at
 * Posting: the Pengurang sisa faktur is as much as the invoice still owes, and the excess is Kredit Pelanggan.
 */
export function invoiceAllocation(
  total: string,
  outstanding: string,
): { reduction: string; credit: string } {
  const owed = isPositive(outstanding) ? outstanding : NOTHING;
  const reduction = compareAmounts(total, owed) > 0 ? owed : total;
  return { reduction, credit: subtractAmounts(total, reduction) };
}

/**
 * What of a Nota Kredit reaches the receivable: its Total, without its PPN when the Pelanggan
 * collects the PPN of the invoice, which was never owed.
 */
export function creditNoteNetTotal(
  { total, totalPpn }: Pick<DocumentTotals, 'total' | 'totalPpn'>,
  collected: boolean,
): { ppnCollected: string; netTotal: string } {
  const ppnCollected = collected ? totalPpn : NOTHING;
  return { ppnCollected, netTotal: subtractAmounts(total, ppnCollected) };
}

/** Whether any of the invoice lines still has value left to cancel, which is all a Nota Kredit needs of its invoice. */
export function hasLeftToCancel(
  lines: readonly { amount?: string | undefined; cancelled: string }[],
): boolean {
  return lines.some((line) => isPositive(leftOf(line)));
}

/** What is left of an invoice line to cancel: its value less what POSTED Nota Kredit cancelled. */
export function leftOf(line: { amount?: string | undefined; cancelled: string }): string {
  // Only a Draf, which no Nota Kredit cancels, has a line without its amount.
  return subtractAmounts(line.amount ?? '0', line.cancelled);
}

/** The invoice line a form line cancels, among the invoice's lines. */
export function invoiceLineOf(
  invoiceLines: readonly CancellableLine[],
  line: CreditNoteLineValues,
): CancellableLine | undefined {
  return invoiceLineNo(invoiceLines, line.invoice_line_no);
}

/** The invoice line with this number, as a form line holds it (text). */
export function invoiceLineNo(
  invoiceLines: readonly CancellableLine[],
  no: string,
): CancellableLine | undefined {
  return invoiceLines.find((candidate) => String(candidate.invoice_line_no) === no);
}

/** A line cancelling all that is left of each invoice line that has something left. */
export function linesForInvoiceLines(
  invoiceLines: readonly CancellableLine[],
  minorUnit: number,
): CreditNoteLineValues[] {
  return invoiceLines
    .filter((line) => isPositive(leftOf(line)))
    .map((line) => ({
      invoice_line_no: String(line.invoice_line_no),
      amount: formatAmount(leftOf(line), minorUnit),
    }));
}

/**
 * What the server will price a Nilai dibatalkan at: the amount, with the DPP Nilai Lain and PPN of
 * the invoice line's Tax Code, never more than what is left of those of the line, and all that is
 * left when the amount is the last of the line's value (finance PricedLine.Reversing), so the parts
 * add up to what the invoice booked. Null while the invoice line or the amount is not known.
 */
export function pricedLine(
  invoiceLine: CancellableLine | undefined,
  line: CreditNoteLineValues,
  currency: Currency,
): PricedLine | null {
  if (invoiceLine === undefined) {
    return null;
  }
  const priced = previewLine(
    '1',
    line.amount,
    invoiceLine.tax_code === undefined ? null : taxRuleOf(invoiceLine.tax_code),
    currency,
  );
  if (priced === null) {
    return null;
  }
  const last = compareAmounts(priced.amount, leftOf(invoiceLine)) === 0;
  const reversed = (part: string, left: string) => {
    const most = isPositive(left) ? left : NOTHING;
    return last || compareAmounts(part, most) > 0 ? most : part;
  };
  return {
    ...priced,
    dpp: reversed(priced.dpp, invoiceLine.dpp_left),
    ppn: reversed(priced.ppn, invoiceLine.ppn_left),
  };
}

/** Whether a checked line still lacks its Nilai dibatalkan. */
export function isIncompleteCreditNoteLine({ amount }: CreditNoteLineValues): boolean {
  return amount.trim() === '';
}

/** The totals of the lines typed so far; a line not yet priced counts as nothing. */
export function creditNoteTotals(
  invoiceLines: readonly CancellableLine[],
  lines: readonly CreditNoteLineValues[],
  currency: Currency,
): DocumentTotals {
  return documentTotals(
    lines.map((line) => pricedLine(invoiceLineOf(invoiceLines, line), line, currency)),
  );
}

/**
 * The values of a new Nota Kredit opened from the Faktur Penjualan invoiceId: that invoice with all
 * that is left of each of its lines. An invoice the form no longer offers (one with nothing left to cancel) leaves
 * the form empty, as it would have no way to show it.
 */
export function newCreditNoteValuesFor(
  today: string,
  invoiceId: string,
  offered: readonly { id: string }[],
  invoiceLines: readonly CancellableLine[],
  minorUnit: number,
): CreditNoteValues {
  const empty = newCreditNoteValues(today);
  return offered.some(({ id }) => id === invoiceId)
    ? {
        ...empty,
        sales_invoice_id: invoiceId,
        lines: linesForInvoiceLines(invoiceLines, minorUnit),
      }
    : empty;
}
