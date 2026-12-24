import { z } from 'zod';

import { requiredDate } from './dates';
import type { CashDisbursement, CashDisbursementInput, Currency } from './api/client';
import {
  type CashMovementLineValues,
  cashMovementLineInputs,
  cashMovementLineValues,
  cashMovementLines,
  emptyCashMovementLine,
} from './cashMovementForm';
import { documentFields, documentText } from './documentForm';
import { messages } from './messages';

const text = messages.cashDisbursements;

export type CashDisbursementLineValues = CashMovementLineValues;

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
  return z.object({
    cash_account_id: z.string().min(1, { error: text.cashAccountRequired }),
    document_date: requiredDate(text.dateRequired),
    payee: documentText('short'),
    reference: documentText('short'),
    notes: documentText('long'),
    lines: cashMovementLines(currency, text),
  }) satisfies z.ZodType<CashDisbursementValues>;
}

const headerFields = ['cash_account_id', 'document_date', 'payee', 'reference', 'notes'] as const;
const lineFields = ['account_id', 'side', 'amount', 'cost_center_id', 'description'] as const;

/** Every field the form shows a server error on, for a form with `lineCount` lines. */
export function cashDisbursementFields(lineCount: number) {
  return documentFields(headerFields, lineFields, lineCount);
}

export function emptyLine(): CashDisbursementLineValues {
  return emptyCashMovementLine('DEBIT');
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
    lines: cashMovementLineValues(document.lines, document.currency.minor_unit),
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
    lines: cashMovementLineInputs(values.lines),
  };
}
