import type { Control } from 'react-hook-form';
import { z } from 'zod';

import type { CashMovementLine, CashMovementLineInput, Currency, JournalSide } from './api/client';
import {
  type AmountLineValues,
  type AmountLinedValues,
  type AmountText,
  documentLines,
  documentText,
  journalSides,
  positiveAmount,
} from './documentForm';
import { formatAmount, parseAmount, subtractAmounts, sumAmounts } from './money';

/** A line of a Kas Keluar or Kas Masuk, as the form holds it. */
export interface CashMovementLineValues extends AmountLineValues {
  description: string;
}

/** The messages an account line of a Kas Keluar or Kas Masuk is refused with. */
export interface CashMovementText extends AmountText {
  accountRequired: string;
}

/** The Zod schema of one line, shared by Kas Keluar and Kas Masuk. */
function cashMovementLineSchema(currency: Currency, text: CashMovementText) {
  return z.object({
    account_id: z.string().min(1, { error: text.accountRequired }),
    side: z.enum(journalSides),
    amount: positiveAmount(currency, text),
    cost_center_id: z.string(),
    description: documentText('long'),
  }) satisfies z.ZodType<CashMovementLineValues>;
}

/** The lines of a Kas Keluar or Kas Masuk, no more than the server takes. */
export function cashMovementLines(currency: Currency, text: CashMovementText) {
  return documentLines(cashMovementLineSchema(currency, text));
}

/** A line with nothing chosen yet, its side the one its document bills by default. */
export function emptyCashMovementLine(defaultSide: JournalSide): CashMovementLineValues {
  return { account_id: '', side: defaultSide, amount: '', cost_center_id: '', description: '' };
}

/**
 * What `positiveSide`'s lines net to less the other side's, as typed so far. Amounts not yet
 * valid count as nothing, and the result is negative while the other side outweighs.
 */
export function cashMovementNetTotal(
  lines: readonly CashMovementLineValues[],
  positiveSide: JournalSide,
): string {
  const negativeSide: JournalSide = positiveSide === 'DEBIT' ? 'CREDIT' : 'DEBIT';
  const amountsOn = (side: JournalSide) =>
    lines.flatMap((line) => {
      const amount = parseAmount(line.amount);
      return line.side === side && amount !== null ? [amount] : [];
    });
  return subtractAmounts(sumAmounts(amountsOn(positiveSide)), sumAmounts(amountsOn(negativeSide)));
}

/** What a Kas Keluar or Kas Masuk form holds apart from who the money went to or came from. */
export interface CashMovementFormValues extends AmountLinedValues {
  cash_account_id: string;
  document_date: string;
  reference: string;
  notes: string;
  lines: CashMovementLineValues[];
}

/**
 * The control of a Kas Keluar or Kas Masuk form, seen as only the fields they share, so one
 * component can draw them. Like amountLinesControl, it only reads and writes those fields by path.
 */
export function cashMovementControl<Values extends CashMovementFormValues>(
  control: Control<Values>,
): Control<CashMovementFormValues> {
  return control as unknown as Control<CashMovementFormValues>;
}

/** The form's lines for a saved document's lines: amounts shown with the currency's decimals. */
export function cashMovementLineValues(
  lines: readonly CashMovementLine[],
  minorUnit: number,
): CashMovementLineValues[] {
  return lines.map((line) => ({
    account_id: line.account.id,
    side: line.side,
    amount: formatAmount(line.amount, minorUnit),
    cost_center_id: line.cost_center?.id ?? '',
    description: line.description ?? '',
  }));
}

/** The request's lines for lines that passed the schema: amounts become exact decimal strings. */
export function cashMovementLineInputs(
  lines: readonly CashMovementLineValues[],
): CashMovementLineInput[] {
  return lines.map((line) => ({
    account_id: line.account_id,
    side: line.side,
    amount: parseAmount(line.amount) ?? line.amount,
    ...(line.cost_center_id === '' ? {} : { cost_center_id: line.cost_center_id }),
    ...(line.description === '' ? {} : { description: line.description }),
  }));
}
