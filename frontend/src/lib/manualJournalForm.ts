import { z } from 'zod';

import type { Currency, JournalSide, ManualJournal, ManualJournalInput } from './api/client';
import { messages } from './messages';
import {
  decimalPlaces,
  formatAmount,
  isPositive,
  parseAmount,
  subtractAmounts,
  sumAmounts,
} from './money';

const text = messages.manualJournals;

export const journalSides = ['DEBIT', 'CREDIT'] as const satisfies readonly JournalSide[];

// The same limits the server checks.
const maxLines = 500;
const maxDescriptionLength = 500;
const maxReferenceLength = 100;
const maxMemoLength = 500;

/** A line as the form holds it: the amount as typed (id-ID), an unchosen id as "". */
export interface ManualJournalLineValues {
  account_id: string;
  side: JournalSide;
  amount: string;
  cost_center_id: string;
  memo: string;
}

export interface ManualJournalValues {
  journal_date: string;
  description: string;
  external_reference: string;
  lines: ManualJournalLineValues[];
}

/** The draft rules the server also checks, so most mistakes show before saving. */
export function manualJournalSchema({ code, minor_unit }: Currency) {
  const amount = z.string().superRefine((value, ctx) => {
    const parsed = parseAmount(value);
    if (parsed === null) {
      ctx.addIssue({
        code: 'custom',
        message: value.trim() === '' ? text.amountRequired : text.amountInvalid,
      });
    } else if (!isPositive(parsed)) {
      ctx.addIssue({ code: 'custom', message: text.amountPositive });
    } else if (decimalPlaces(parsed) > minor_unit) {
      ctx.addIssue({ code: 'custom', message: text.amountDecimals(minor_unit, code) });
    }
  });
  return z.object({
    journal_date: z.iso.date({ error: text.dateRequired }),
    description: z
      .string()
      .trim()
      .min(1, { error: text.descriptionRequired })
      .max(maxDescriptionLength, { error: text.tooLong(maxDescriptionLength) }),
    external_reference: z
      .string()
      .trim()
      .max(maxReferenceLength, { error: text.tooLong(maxReferenceLength) }),
    lines: z
      .array(
        z.object({
          account_id: z.string().min(1, { error: text.accountRequired }),
          side: z.enum(journalSides),
          amount,
          cost_center_id: z.string(),
          memo: z
            .string()
            .trim()
            .max(maxMemoLength, { error: text.tooLong(maxMemoLength) }),
        }),
      )
      .max(maxLines, { error: text.tooManyLines(maxLines) }),
  }) satisfies z.ZodType<ManualJournalValues>;
}

const lineFields = ['account_id', 'side', 'amount', 'cost_center_id', 'memo'] as const;
type LineField = (typeof lineFields)[number];
type LinePath<Field extends LineField = LineField> = `lines.${number}.${Field}`;

/** The form path of one line field, e.g. linePath(2, 'amount') is "lines.2.amount". */
export function linePath<Field extends LineField>(index: number, field: Field): LinePath<Field> {
  // String(index) of an integer index is what the template type stands for.
  return `lines.${String(index)}.${field}` as LinePath<Field>;
}
/** The 1-based line a server error field such as "lines.2.amount" names, if it names one. */
export function lineOfField(field: string): number | undefined {
  const match = /^lines\.(\d+)\./.exec(field);
  return match?.[1] === undefined ? undefined : Number(match[1]) + 1;
}

type FieldPath = 'journal_date' | 'description' | 'external_reference' | LinePath;

/**
 * Every field the form shows a server error on, for a form with `lineCount` lines. The server
 * names a line field by its 0-based index ("lines.2.amount"), the same path react-hook-form
 * uses. An error on `lines` as a whole has no field of its own and shows above the form.
 */
export function manualJournalFields(lineCount: number): FieldPath[] {
  const lines = Array.from({ length: lineCount }, (_, i) =>
    lineFields.map((field) => linePath(i, field)),
  ).flat();
  return ['journal_date', 'description', 'external_reference', ...lines];
}

export function emptyLine(side: JournalSide = 'DEBIT'): ManualJournalLineValues {
  return { account_id: '', side, amount: '', cost_center_id: '', memo: '' };
}

export function newManualJournalValues(today: string): ManualJournalValues {
  return {
    journal_date: today,
    description: '',
    external_reference: '',
    lines: [emptyLine('DEBIT'), emptyLine('CREDIT')],
  };
}

export function manualJournalValues(journal: ManualJournal): ManualJournalValues {
  return {
    journal_date: journal.journal_date,
    description: journal.description,
    external_reference: journal.external_reference ?? '',
    lines: journal.lines.map((line) => ({
      account_id: line.account.id,
      side: line.side,
      amount: formatAmount(line.amount, journal.currency.minor_unit),
      cost_center_id: line.cost_center?.id ?? '',
      memo: line.memo ?? '',
    })),
  };
}

/** The request for values that passed the schema: amounts become exact decimal strings. */
export function manualJournalInput(values: ManualJournalValues): ManualJournalInput {
  return {
    journal_date: values.journal_date,
    description: values.description,
    ...(values.external_reference === '' ? {} : { external_reference: values.external_reference }),
    lines: values.lines.map((line) => ({
      account_id: line.account_id,
      side: line.side,
      amount: parseAmount(line.amount) ?? line.amount,
      ...(line.cost_center_id === '' ? {} : { cost_center_id: line.cost_center_id }),
      ...(line.memo === '' ? {} : { memo: line.memo }),
    })),
  };
}

export interface LineTotals {
  debit: string;
  credit: string;
  /** How far apart the sides are, never negative. */
  difference: string;
  /** The side with the larger total, or null when both are equal. */
  heavier: JournalSide | null;
}

/** Running totals of the amounts typed so far; amounts not yet valid count as nothing. */
export function lineTotals(lines: readonly ManualJournalLineValues[]): LineTotals {
  const amountsOn = (side: JournalSide) =>
    lines.flatMap((line) => {
      const amount = parseAmount(line.amount);
      return line.side === side && amount !== null ? [amount] : [];
    });
  const debit = sumAmounts(amountsOn('DEBIT'));
  const credit = sumAmounts(amountsOn('CREDIT'));
  const gap = subtractAmounts(debit, credit);
  if (gap === '0') {
    return { debit, credit, difference: '0', heavier: null };
  }
  return gap.startsWith('-')
    ? { debit, credit, difference: gap.slice(1), heavier: 'CREDIT' }
    : { debit, credit, difference: gap, heavier: 'DEBIT' };
}

/** Today in the User's own calendar, as the API writes dates. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
