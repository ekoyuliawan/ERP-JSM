import { type FocusEvent, type KeyboardEvent, createContext, useContext, useState } from 'react';

/** The row the Tab key stops at, by its id. */
export const RowStopContext = createContext<string | undefined>(undefined);

/** What the link that opens a row carries, so the table is one stop of the Tab key. */
export function useRowStop(id: string) {
  const stop = useContext(RowStopContext);
  return { tabIndex: id === stop ? 0 : -1, 'data-row-stop': id };
}

/** Where a key goes from the row at `at` of `count`; undefined for a key that moves nothing. */
function destination(key: string, at: number, count: number): number | undefined {
  switch (key) {
    case 'ArrowDown':
      return Math.min(at + 1, count - 1);
    case 'ArrowUp':
      return Math.max(at - 1, 0);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return undefined;
  }
}

/**
 * One stop of the Tab key for all the rows of a table: the row last focused, or the first of `ids`.
 * ↑ and ↓ move to the row beside it, Home and End to the first and last; its link does the rest.
 * Spasi chooses the row where `toggle` says its rows can be chosen.
 */
export function useRowStops(ids: readonly string[], toggle?: (id: string) => void) {
  const [focused, setFocused] = useState<string>();
  return {
    stop: focused !== undefined && ids.includes(focused) ? focused : ids[0],
    onFocus: ({ target }: FocusEvent<HTMLElement>) => {
      const id = target.dataset.rowStop;
      if (id !== undefined) {
        setFocused(id);
      }
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      const links = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-row-stop]')];
      // The row of what has the focus, which its checkbox may have after a click.
      const own =
        event.target instanceof Element
          ? event.target.closest('tbody tr')?.querySelector('[data-row-stop]')
          : undefined;
      const at = links.findIndex((link) => link === event.target || link === own);
      const chosen = links[at];
      if (event.key === ' ' && toggle !== undefined && chosen === event.target) {
        // Or the list would scroll.
        event.preventDefault();
        const id = chosen.dataset.rowStop;
        if (id !== undefined) {
          toggle(id);
        }
        return;
      }
      const to = at === -1 ? undefined : destination(event.key, at, links.length);
      if (to === undefined) {
        return;
      }
      event.preventDefault();
      const link = links[to];
      link?.focus({ preventScroll: true });
      // The row, not its link, which stands still at the left while the table scrolls sideways.
      link?.closest('tr')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
  };
}
