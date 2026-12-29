import type { ManualJournalLine } from './api/client';

/**
 * What of a document's lines is odd before its Posting, by their number. A document declares a
 * list only for a column its lines have.
 */
export interface LineChecks {
  zeroPrice?: number[];
  untaxed?: number[];
  uncentred?: number[];
  /** Lines whose PPN, or PPh 23, the User made differ from what their Kode Pajak gives. */
  ppnChanged?: number[];
  pph23Changed?: number[];
  /** Lines that withhold PPh 23 from a person, who is commonly withheld PPh 21. */
  pph23Individual?: number[];
  /** A Transfer fee without its Pusat Biaya; the fee is a field, not a numbered line. */
  uncentredFee?: boolean;
}

/** The numbers of the lines `odd` picks, as the document numbers them, from 1. */
export function lineNumbers<Line>(lines: readonly Line[], odd: (line: Line) => boolean): number[] {
  return lines.flatMap((line, index) => (odd(line) ? [index + 1] : []));
}

export function uncentredLines(lines: readonly { cost_center?: unknown }[]): number[] {
  return lineNumbers(lines, (line) => line.cost_center === undefined);
}

/**
 * uncentredLines for a document whose lines may name any Account: only Pendapatan and Beban are
 * reported per Pusat Biaya, so a balance sheet line without one is as expected.
 */
export function uncentredResultLines(
  lines: readonly Pick<ManualJournalLine, 'account_type' | 'cost_center'>[],
): number[] {
  return lineNumbers(
    lines,
    ({ account_type, cost_center }) =>
      cost_center === undefined && (account_type === 'REVENUE' || account_type === 'EXPENSE'),
  );
}

const rowId = (no: number) => `document-line-${String(no)}`;

/** What makes the row of line `no` somewhere to be sent to, without a place in the Tab order. */
export function lineRow(no: number) {
  return { id: rowId(no), tabIndex: -1 };
}

/** Brings line `no` to the middle of the window, clear of the page's head, and focuses it. */
export function goToLine(no: number) {
  const row = document.getElementById(rowId(no));
  // A line not yet shown is shown first, with the others (SheetLines).
  if (row?.hidden === true) {
    row.closest('[data-sheet-lines]')?.querySelector<HTMLElement>('[data-show-all]')?.click();
  }
  row?.scrollIntoView({ block: 'center' });
  row?.focus({ preventScroll: true });
}
