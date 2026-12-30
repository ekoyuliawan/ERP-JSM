import { useSyncExternalStore } from 'react';

let printing = false;

function subscribe(onChange: () => void) {
  const begin = () => {
    printing = true;
    onChange();
  };
  const end = () => {
    printing = false;
    onChange();
  };
  window.addEventListener('beforeprint', begin);
  window.addEventListener('afterprint', end);
  return () => {
    window.removeEventListener('beforeprint', begin);
    window.removeEventListener('afterprint', end);
  };
}

/**
 * Whether the page is being drawn for paper, by Ctrl P as by a button: for what a print stylesheet
 * cannot undo. The browser takes the page as it stands once `beforeprint` is answered.
 */
export function usePrinting(): boolean {
  return useSyncExternalStore(subscribe, () => printing);
}

/**
 * How an AntD table that stays under the page's head scrolls. Its sticky heads are a table of their
 * own, in widths measured on screen, which on paper stand over the wrong columns: there the table
 * is one, and scrolls nowhere, since a box that does loses the rows past its first sheet.
 */
export function useStickyTable(x: number | true, sticky: boolean | { offsetHeader: number }) {
  return usePrinting() ? { scroll: {}, sticky: false } : { scroll: { x }, sticky };
}
