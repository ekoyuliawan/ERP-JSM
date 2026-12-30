// What is left of the room a page does not give yet (spec #633): one row for a page, a measure, and
// an element. pages-spacing.spec.ts fails on what is not listed, and on a row that no longer
// happens, so these lists only shrink. One file for each kind of page, so two tickets running side
// by side do not edit one file.
import type { Visit } from '../visits.ts';
import type { Measure } from './measure.ts';

export type Row = `${string} · ${Measure} · ${string}`;

export type PageKind = 'daftar' | 'detail' | 'form' | 'master' | 'laporan';

/** A visit as its rows name it. */
export const pageOf = ({ route, state }: Visit) =>
  state === undefined ? route : `${route} [${state}]`;

// Beranda, Masuk, what is under Pengaturan but its two lists, and the pages of a Pelanggan or a
// Vendor.
const master =
  /^\/($|login$|settings\/(company|health|roles\/)|(sales\/customers|purchasing\/vendors)\/)/;
// The reports, and the tools of Keuangan.
const report =
  /^\/finance\/(profit-and-loss|balance-sheet|cash-flow|vat-report|trial-balance|general-ledger|accounts|fiscal-years|account-mappings)|aging|withholding-certificates|reconciliations/;

/** The list that holds the rows of a route. A print goes with the page it is printed from. */
export function kindOf(route: string): PageKind {
  const screen = route.replace(/^\/print(?=\/)/, '');
  if (master.test(screen)) {
    return 'master';
  }
  if (report.test(screen)) {
    return 'laporan';
  }
  if (/\/(new|edit)$/.test(screen)) {
    return 'form';
  }
  return screen !== route || screen.includes('/$') ? 'detail' : 'daftar';
}
