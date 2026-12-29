// Whether a User has a statement show its Akun Detail lines. It is kept in the browser like the
// columns of a list (listView.ts) and is no work of theirs, so it may be lost (spec #518).

export type StatementReport = 'profit-and-loss' | 'balance-sheet' | 'cash-flow';

const keyOf = (report: StatementReport) => `erp-jsm.report.${report}.accounts`;

/** Shown, unless the User hid them. */
export function readAccountLines(report: StatementReport): boolean {
  try {
    return window.localStorage.getItem(keyOf(report)) !== 'hidden';
  } catch {
    // A browser that keeps nothing.
    return true;
  }
}

export function keepAccountLines(report: StatementReport, shown: boolean): void {
  try {
    window.localStorage.setItem(keyOf(report), shown ? 'shown' : 'hidden');
  } catch {
    // A full or closed store: the choice still holds until the page is left.
  }
}
