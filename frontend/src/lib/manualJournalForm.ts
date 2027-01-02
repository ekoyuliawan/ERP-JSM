import { z } from 'zod';

import { formatDate, requiredDate } from './dates';
import type {
  Currency,
  JournalSide,
  ManualJournal,
  ManualJournalFormOptions,
  ManualJournalInput,
} from './api/client';
import { lostRefs } from './documentCopy';
import {
  type AmountLineValues,
  amountLineInputs,
  documentFields,
  documentLines,
  documentText,
  isCompleteAmountLine,
  journalSides,
  positiveAmount,
} from './documentForm';
import { messages } from './messages';
import { monthYear, moveMonths } from './months';
import { formatAmount, parseAmount, subtractAmounts, sumAmounts } from './money';

const text = messages.manualJournals;

/** A line as the form holds it: the amount as typed (id-ID), an unchosen id as "". */
export interface ManualJournalLineValues extends AmountLineValues {
  memo: string;
}

export interface ManualJournalValues {
  journal_date: string;
  description: string;
  external_reference: string;
  reverse_next_month: boolean;
  lines: ManualJournalLineValues[];
}

/**
 * The draft rules the server also checks, so most mistakes show before saving. A Draf may leave
 * its Keterangan and a line's Akun or Nominal empty: it is saved incomplete, and Ajukan says what
 * is missing.
 */
export function manualJournalSchema(currency: Currency) {
  const amount = positiveAmount(currency, text, { partial: true });
  return z.object({
    journal_date: requiredDate(text.dateRequired),
    description: documentText('long'),
    external_reference: documentText('short'),
    reverse_next_month: z.boolean(),
    lines: documentLines(
      z.object({
        account_id: z.string(),
        side: z.enum(journalSides),
        amount,
        cost_center_id: z.string(),
        memo: documentText('long'),
      }),
    ),
  }) satisfies z.ZodType<ManualJournalValues>;
}

const headerFields = [
  'journal_date',
  'description',
  'external_reference',
  'reverse_next_month',
] as const;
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
    reverse_next_month: false,
    lines: [emptyLine('DEBIT'), emptyLine('CREDIT')],
  };
}

export function manualJournalValues(journal: ManualJournal): ManualJournalValues {
  return {
    journal_date: journal.journal_date,
    description: journal.description,
    external_reference: journal.external_reference ?? '',
    reverse_next_month: journal.reverse_next_month,
    lines: journal.lines.map((line) => ({
      account_id: line.account?.id ?? '',
      side: line.side,
      amount:
        line.amount === undefined ? '' : formatAmount(line.amount, journal.currency.minor_unit),
      cost_center_id: line.cost_center?.id ?? '',
      memo: line.memo ?? '',
    })),
  };
}

/**
 * A new Jurnal Umum of `day` copied from `source`: its Deskripsi and lines, with the month of the
 * source's date named in them moved to that of `day`. The Referensi eksternal points at another
 * month's paper and is left empty, as is what the form no longer offers. `changes` and `emptied`
 * say what was changed and left empty on the way.
 */
export function manualJournalCopy(
  source: ManualJournal,
  options: ManualJournalFormOptions,
  day: string,
): { values: ManualJournalValues; summary: string; changes: string[]; emptied: string[] } {
  const move = { from: source.journal_date, to: day };
  const moveNamed = (words: string) => moveMonths(words, [move]);
  const lost = lostRefs([text.accountLabel, text.costCenterLabel]);
  const values = manualJournalValues(source);
  const description = moveNamed(values.description);
  const renamed: number[] = [];
  const lines = source.lines.map((line, index) => {
    const no = index + 1;
    const memo = moveNamed(line.memo ?? '');
    if (memo.moved.length > 0) {
      renamed.push(no);
    }
    return {
      ...(values.lines[index] ?? emptyLine()),
      account_id: lost.idIfOffered(options.accounts, text.accountLabel, line.account, no),
      cost_center_id: lost.idIfOffered(
        options.cost_centers,
        text.costCenterLabel,
        line.cost_center,
        no,
      ),
      memo: memo.text,
    };
  });
  const from = monthYear(move.from);
  const to = monthYear(move.to);
  const emptied = lost.emptied(text.copiedEmptiedLines);
  const { documentForm } = messages;
  const summary = documentForm.copiedSummary([
    documentForm.copiedNewDate,
    ...(source.external_reference === undefined ? [] : [text.copiedReferenceShort]),
    ...(description.moved.length > 0 || renamed.length > 0 ? [documentForm.copiedMonthsShort] : []),
    ...(emptied.length > 0 ? [documentForm.copiedEmptiedShort] : []),
  ]);
  return {
    values: {
      journal_date: day,
      description: description.text,
      external_reference: '',
      reverse_next_month: source.reverse_next_month,
      lines,
    },
    summary,
    changes: [
      text.copiedDate(formatDate(day)),
      ...(source.external_reference === undefined
        ? []
        : [text.copiedReferenceCleared(source.external_reference)]),
      ...(description.moved.length === 0 ? [] : [text.copiedDescriptionMonth(from, to)]),
      ...(renamed.length === 0 ? [] : [text.copiedMemoMonth(renamed.join(', '), from, to)]),
    ],
    emptied,
  };
}

/** The request for values that passed the schema, its lines as amountLineInputs gives them. */
export function manualJournalInput(values: ManualJournalValues): ManualJournalInput {
  return {
    journal_date: values.journal_date,
    description: values.description,
    ...(values.external_reference === '' ? {} : { external_reference: values.external_reference }),
    // Left out, the server reads it as not marked.
    ...(values.reverse_next_month ? { reverse_next_month: true } : {}),
    lines: amountLineInputs(values.lines, ({ memo }) => (memo === '' ? {} : { memo })),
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

/** Running totals as typed so far; only complete lines count, as on the saved Draf. */
export function lineTotals(lines: readonly ManualJournalLineValues[]): LineTotals {
  const amountsOn = (side: JournalSide) =>
    lines.flatMap((line) => {
      const amount = parseAmount(line.amount);
      return line.side === side && isCompleteAmountLine(line) && amount !== null ? [amount] : [];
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
