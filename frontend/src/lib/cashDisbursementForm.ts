import { z } from 'zod';

import type { CashDisbursement, CashDisbursementInput, Currency, JournalSide } from './api/client';
import {
  type AmountLineValues,
  documentFields,
  documentLines,
  documentText,
  journalSides,
  positiveAmount,
} from './documentForm';
import { messages } from './messages';
import { formatAmount, parseAmount, subtractAmounts, sumAmounts } from './money';

const text = messages.cashDisbursements;

/** A line as the form holds it: the amount as typed (id-ID), an unchosen id as "". */
export interface CashDisbursementLineValues extends AmountLineValues {
  description: string;
}

export interface CashDisbursementValues {
  cash_account_id: string;
  document_date: string;
  payee: string;
  reference: string;
  notes: string;
  lines: CashDisbursementLineValues[];
}

/** The draft rules the server also checks, so most mistakes show before saving. */
export function cashDisbursementSchema(currency: Currency) {
  const amount = positiveAmount(currency, text);
  return z.object({
    cash_account_id: z.string().min(1, { error: text.cashAccountRequired }),
    document_date: z.iso.date({ error: text.dateRequired }),
    payee: documentText('short'),
    reference: documentText('short'),
    notes: documentText('long'),
    lines: documentLines(
      z.object({
        account_id: z.string().min(1, { error: text.accountRequired }),
        side: z.enum(journalSides),
        amount,
        cost_center_id: z.string(),
        description: documentText('long'),
      }),
    ),
  }) satisfies z.ZodType<CashDisbursementValues>;
}

const headerFields = ['cash_account_id', 'document_date', 'payee', 'reference', 'notes'] as const;
const lineFields = ['account_id', 'side', 'amount', 'cost_center_id', 'description'] as const;

/** Every field the form shows a server error on, for a form with `lineCount` lines. */
export function cashDisbursementFields(lineCount: number) {
  return documentFields(headerFields, lineFields, lineCount);
}

export function emptyLine(): CashDisbursementLineValues {
  return { account_id: '', side: 'DEBIT', amount: '', cost_center_id: '', description: '' };
}

export function newCashDisbursementValues(today: string): CashDisbursementValues {
  return {
    cash_account_id: '',
    document_date: today,
    payee: '',
    reference: '',
    notes: '',
    lines: [emptyLine()],
  };
}

export function cashDisbursementValues(document: CashDisbursement): CashDisbursementValues {
  return {
    cash_account_id: document.cash_account.id,
    document_date: document.document_date,
    payee: document.payee ?? '',
    reference: document.reference ?? '',
    notes: document.notes ?? '',
    lines: document.lines.map((line) => ({
      account_id: line.account.id,
      side: line.side,
      amount: formatAmount(line.amount, document.currency.minor_unit),
      cost_center_id: line.cost_center?.id ?? '',
      description: line.description ?? '',
    })),
  };
}

/** The request for values that passed the schema: amounts become exact decimal strings. */
export function cashDisbursementInput(values: CashDisbursementValues): CashDisbursementInput {
  return {
    cash_account_id: values.cash_account_id,
    document_date: values.document_date,
    ...(values.payee === '' ? {} : { payee: values.payee }),
    ...(values.reference === '' ? {} : { reference: values.reference }),
    ...(values.notes === '' ? {} : { notes: values.notes }),
    lines: values.lines.map((line) => ({
      account_id: line.account_id,
      side: line.side,
      amount: parseAmount(line.amount) ?? line.amount,
      ...(line.cost_center_id === '' ? {} : { cost_center_id: line.cost_center_id }),
      ...(line.description === '' ? {} : { description: line.description }),
    })),
  };
}

/**
 * What leaves the Rekening Kas/Bank: the Debit lines less the Kredit lines, as typed so far.
 * Amounts not yet valid count as nothing, and the result is negative while Kredit outweighs.
 */
export function netTotal(lines: readonly CashDisbursementLineValues[]): string {
  const amountsOn = (side: JournalSide) =>
    lines.flatMap((line) => {
      const amount = parseAmount(line.amount);
      return line.side === side && amount !== null ? [amount] : [];
    });
  return subtractAmounts(sumAmounts(amountsOn('DEBIT')), sumAmounts(amountsOn('CREDIT')));
}
