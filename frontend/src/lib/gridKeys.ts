import type { KeyboardEvent } from 'react';

/**
 * What Alt with ↑ or ↓, or Alt Delete, asks of the row of the cell it is pressed in; null for any
 * other key. A key it answers is taken, ahead of the isian, which would open its list or delete a
 * character.
 */
export function rowKey(event: KeyboardEvent) {
  const { target, key } = event;
  if (!event.altKey || event.ctrlKey || event.metaKey || !(target instanceof Element)) {
    return null;
  }
  // None for a key from a dropdown, which sits outside the table.
  const cell = target.closest('td');
  const row = cell?.parentElement;
  const step: -1 | 0 | 1 = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
  if (
    !(row instanceof HTMLTableRowElement) ||
    // The note under a line belongs to it, and so do the isian in that note.
    (row.dataset.line ?? row.dataset.note) === undefined ||
    cell === null ||
    (step === 0 && key !== 'Delete')
  ) {
    return null;
  }
  event.preventDefault();
  event.stopPropagation();
  return { row, column: cell.cellIndex, step };
}
