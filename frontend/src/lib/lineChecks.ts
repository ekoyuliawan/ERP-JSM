/**
 * The lines of a document that are odd before its Posting, by their number. A document declares a
 * list only for a column its lines have.
 */
export interface LineChecks {
  zeroPrice?: number[];
  untaxed?: number[];
  uncentred?: number[];
}

/** The numbers of the lines `odd` picks, as the document numbers them, from 1. */
export function lineNumbers<Line>(lines: readonly Line[], odd: (line: Line) => boolean): number[] {
  return lines.flatMap((line, index) => (odd(line) ? [index + 1] : []));
}

export function uncentredLines(lines: readonly { cost_center?: unknown }[]): number[] {
  return lineNumbers(lines, (line) => line.cost_center === undefined);
}

const rowId = (no: number) => `document-line-${String(no)}`;

/** What makes the row of line `no` somewhere to be sent to, without a place in the Tab order. */
export function lineRow(no: number) {
  return { id: rowId(no), tabIndex: -1 };
}

/** Brings line `no` to the middle of the window, clear of the page's head, and focuses it. */
export function goToLine(no: number) {
  const row = document.getElementById(rowId(no));
  row?.scrollIntoView({ block: 'center' });
  row?.focus({ preventScroll: true });
}
