import { z } from 'zod';

import { requiredDate } from './dates';
import type { BankReconciliationLine, CashAccountRef } from './api/client';
import { messages } from './messages';
import { parseAmount, subtractAmounts, sumAmounts } from './money';
import { refLabel } from './messages/shared';
import { withoutNumber } from './journalWords';

const text = messages.bankReconciliations;

/** The URL search of the list: the Rekening Kas/Bank it is narrowed to, and its page. */
export const bankReconciliationSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  cash_account_id: z.string().optional().catch(undefined),
});

export type BankReconciliationSearch = z.infer<typeof bankReconciliationSearchSchema>;

export const bankReconciliationPageSize = 50;

/** An amount typed the id-ID way, with a minus for a negative one: "-250,5" is "-250.5". */
export function parseSignedAmount(typed: string): string | null {
  const trimmed = typed.trim();
  if (trimmed.startsWith('-')) {
    const magnitude = parseAmount(trimmed.slice(1));
    return magnitude === null ? null : `-${magnitude}`;
  }
  return parseAmount(trimmed);
}

export function cashAccountOptions(cashAccounts: readonly CashAccountRef[]) {
  return cashAccounts.map(({ id, code, name }) => ({ value: id, label: refLabel(code, name) }));
}

/** The Draf the dialog starts: field names follow the API, so a server error lands on its input. */
export const startReconciliationSchema = z.object({
  cash_account_id: z.string().min(1, { error: text.cashAccountRequired }),
  statement_date: requiredDate(text.statementDateRequired),
  statement_balance: z
    .string()
    .refine((typed) => parseSignedAmount(typed) !== null, { error: text.statementBalanceInvalid }),
});

export type StartReconciliationValues = z.infer<typeof startReconciliationSchema>;

export const startReconciliationFields = [
  'cash_account_id',
  'statement_date',
  'statement_balance',
] as const;

export const startReconciliationDefaults: StartReconciliationValues = {
  cash_account_id: '',
  statement_date: '',
  statement_balance: '',
};

/** Which lines the page shows: every one, or those still to be ticked, or those ticked. */
export const lineViews = ['all', 'unmatched', 'matched'] as const;

export type LineView = (typeof lineViews)[number];

/**
 * Whether a searched word is part of a line's number, Keterangan, or memo, or is its amount
 * exactly, as the lists of documents search. The Keterangan counts both as it is kept and as the
 * row reads it, without the number.
 */
export function isLineFound(line: BankReconciliationLine, word: string): boolean {
  const sought = word.trim().toLowerCase();
  const amount = parseAmount(sought);
  return (
    [
      line.source_number,
      line.description,
      withoutNumber(line.description, line.source_number),
      line.memo ?? '',
    ].some((words) => words.toLowerCase().includes(sought)) ||
    (amount !== null && subtractAmounts(line.amount, amount) === '0')
  );
}

/** The figures under the lines: what the bank should show by the books, and how far it is off. */
export interface ReconciliationFigures {
  receiptsInTransit: string;
  paymentsInTransit: string;
  statementPerBooks: string;
  difference: string;
}

/**
 * The figures the User sees for the lines they have ticked so far: the unticked Debit lines are
 * receipts the bank has not received, the unticked Credit lines payments it has not paid out.
 * The server recomputes the same from what is saved, and refuses Selesai while it is not zero.
 */
export function figuresOf(
  lines: readonly BankReconciliationLine[],
  ticked: ReadonlySet<string>,
  bookBalance: string,
  statementBalance: string,
): ReconciliationFigures {
  const unticked = lines.filter((line) => !ticked.has(line.id));
  const sumOf = (side: BankReconciliationLine['side']) =>
    sumAmounts(unticked.filter((line) => line.side === side).map((line) => line.amount));
  const receiptsInTransit = sumOf('DEBIT');
  const paymentsInTransit = sumOf('CREDIT');
  const statementPerBooks = sumAmounts([
    subtractAmounts(bookBalance, receiptsInTransit),
    paymentsInTransit,
  ]);
  return {
    receiptsInTransit,
    paymentsInTransit,
    statementPerBooks,
    difference: subtractAmounts(statementBalance, statementPerBooks),
  };
}

export function tickedIdsOf(lines: readonly BankReconciliationLine[]): Set<string> {
  return new Set(lines.filter((line) => line.is_ticked).map((line) => line.id));
}

/** The ticked ids in the order of the lines, as the API is sent them. */
export function orderedTicks(
  lines: readonly BankReconciliationLine[],
  ticked: ReadonlySet<string>,
): string[] {
  return lines.filter((line) => ticked.has(line.id)).map((line) => line.id);
}

export function sameTicks(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

/**
 * The lines one click on a line's box sets: that line, or every line shown from `from`, the one
 * last clicked, to it. Given with Shift only; a `from` no longer shown leaves that line alone.
 */
export function linesClicked(
  shown: readonly string[],
  from: string | undefined,
  clicked: string,
): readonly string[] {
  const start = from === undefined ? -1 : shown.indexOf(from);
  const end = shown.indexOf(clicked);
  if (start === -1 || end === -1) {
    return [clicked];
  }
  return shown.slice(Math.min(start, end), Math.max(start, end) + 1);
}
