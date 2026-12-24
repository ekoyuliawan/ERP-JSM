import { z } from 'zod';

import { requiredDate } from './dates';
import type { CashReceipt, CashReceiptInput, Currency } from './api/client';
import {
  type CashMovementLineValues,
  cashMovementLineInputs,
  cashMovementLineValues,
  cashMovementLines,
  emptyCashMovementLine,
} from './cashMovementForm';
import { documentFields, documentText } from './documentForm';
import { messages } from './messages';

const text = messages.cashReceipts;

export type CashReceiptLineValues = CashMovementLineValues;

export interface CashReceiptValues {
  cash_account_id: string;
  document_date: string;
  payer: string;
  reference: string;
  notes: string;
  lines: CashReceiptLineValues[];
}

/** The draft rules the server also checks, so most mistakes show before saving. */
export function cashReceiptSchema(currency: Currency) {
  return z.object({
    cash_account_id: z.string().min(1, { error: text.cashAccountRequired }),
    document_date: requiredDate(text.dateRequired),
    payer: documentText('short'),
    reference: documentText('short'),
    notes: documentText('long'),
    lines: cashMovementLines(currency, text),
  }) satisfies z.ZodType<CashReceiptValues>;
}

const headerFields = ['cash_account_id', 'document_date', 'payer', 'reference', 'notes'] as const;
const lineFields = ['account_id', 'side', 'amount', 'cost_center_id', 'description'] as const;

/** Every field the form shows a server error on, for a form with `lineCount` lines. */
export function cashReceiptFields(lineCount: number) {
  return documentFields(headerFields, lineFields, lineCount);
}

export function emptyLine(): CashReceiptLineValues {
  return emptyCashMovementLine('CREDIT');
}

export function newCashReceiptValues(today: string): CashReceiptValues {
  return {
    cash_account_id: '',
    document_date: today,
    payer: '',
    reference: '',
    notes: '',
    lines: [emptyLine()],
  };
}

export function cashReceiptValues(document: CashReceipt): CashReceiptValues {
  return {
    cash_account_id: document.cash_account.id,
    document_date: document.document_date,
    payer: document.payer ?? '',
    reference: document.reference ?? '',
    notes: document.notes ?? '',
    lines: cashMovementLineValues(document.lines, document.currency.minor_unit),
  };
}

/** The request for values that passed the schema: amounts become exact decimal strings. */
export function cashReceiptInput(values: CashReceiptValues): CashReceiptInput {
  return {
    cash_account_id: values.cash_account_id,
    document_date: values.document_date,
    ...(values.payer === '' ? {} : { payer: values.payer }),
    ...(values.reference === '' ? {} : { reference: values.reference }),
    ...(values.notes === '' ? {} : { notes: values.notes }),
    lines: cashMovementLineInputs(values.lines),
  };
}
