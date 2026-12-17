import { z } from 'zod';

import type { Currency, JournalSide, ManualJournal, ManualJournalInput } from './api/client';
import { documentFields, documentLines, documentText } from './documentForm';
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
    description: documentText('long', text.descriptionRequired),
    external_reference: documentText('short'),
    lines: documentLines(
      z.object({
        account_id: z.string().min(1, { error: text.accountRequired }),
        side: z.enum(journalSides),
        amount,
        cost_center_id: z.string(),
        memo: documentText('long'),
      }),
    ),
  }) satisfies z.ZodType<ManualJournalValues>;
}

const headerFields = ['journal_date', 'description', 'external_reference'] as const;
const lineFields = ['account_id', 'side', 'amount', 'cost_center_id', 'memo'] as const;

/** Every field the form shows a server error on, for a form with `lineCount` lines. */
export function manualJournalFields(lineCount: number) {
  return documentFields(headerFields, lineFields, lineCount);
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
