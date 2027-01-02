import { useState } from 'react';

import { type ListView, type RowHeight, keepListView, readListView } from '../lib/listView';
import { besideList } from '../theme';
import { useMediaQueries } from './useMediaQuery';
import { usePrinting } from './usePrinting';

/** A column as far as whether it is shown goes. */
export interface ViewedColumn {
  key: string;
  /** In pixels; of a column that stretches, the least it keeps. */
  width: number;
  /** What a row is known by, which cannot be hidden: its Kode, its party and its Total. */
  always?: boolean;
  /** Left out where the window has no room for it, the lowest first. */
  yields?: number;
  /** Not left out where the table scrolls sideways even without what yields. */
  stays?: boolean;
}

/** What the page shows of a list, which may leave room for what the window's width leaves out. */
export interface ListRoom {
  /** The inside of the box the rows scroll in, 0 until it is drawn. */
  inside: number;
  /** The box with its scroll bar, which changes only with the window. */
  outside: number;
  /** What a column needs for the words of the page; undefined until there are rows. */
  need: ((key: string) => number) | undefined;
}

export interface ListViewControl {
  shows: (key: string) => boolean;
  show: (key: string, shown: boolean) => void;
  /** Too narrow a window even with every column that yields gone. */
  cramped: boolean;
  rows: RowHeight;
  setRows: (rows: RowHeight) => void;
}

/**
 * Which columns of a list are on the screen and how close its rows stand. What the User chose is
 * kept in the browser for `list`, and wins over what the width of the window leaves out. The window
 * leaves out by the longest a column may hold; where the words of the page leave room, the column
 * stays (#805). Only a page whose words need the room takes it away again, and it then stays away
 * while the list is open at this width, so paging does not make columns come and go. Paper does
 * not scroll, so it has every column the User did not hide (#814).
 */
export function useListView(
  list: string,
  columns: readonly ViewedColumn[],
  /** The width of what stands in the table besides them, such as the checkboxes. */
  beside = 0,
  room?: ListRoom,
): ListViewControl {
  const [view, setView] = useState(() => readListView(list));
  const change = (next: ListView) => {
    setView(next);
    keepListView(list, next);
  };

  const wanted = columns.filter(
    ({ key, always }) => always === true || view.columns[key] !== false,
  );
  const yielding = wanted
    .flatMap(({ key, width, always, yields, stays }) =>
      yields === undefined || always === true || view.columns[key] === true
        ? []
        : [{ key, width, yields, stays }],
    )
    .sort((a, b) => a.yields - b.yields);
  const needed = wanted.reduce((sum, { width }) => sum + width, besideList + beside);
  const queries = yielding.map((_, index) => {
    const gone = yielding.slice(0, index).reduce((sum, { width }) => sum + width, 0);
    // On screen only: a print has room of its own.
    return `screen and (max-width: ${String(needed - gone - 0.02)}px)`;
  });
  const spared = yielding.reduce((sum, { width }) => sum + width, 0);
  const crampedQuery = `screen and (max-width: ${String(needed - spared - 0.02)}px)`;
  const without = useMediaQueries([...queries, crampedQuery]);
  const cramped = without[queries.length] === true;
  const left = new Set(
    yielding
      .filter(({ stays }, index) => without[index] === true && !(cramped && stays === true))
      .map(({ key }) => key),
  );
  // The one that gives way last comes back first, and none comes back past one that does not fit.
  const candidates = yielding.filter(({ key }) => left.has(key)).reverse();
  const fitting: string[] = [];
  // Whether there is something to bring back, and the page and its box to measure it by.
  let measured = false;
  if (candidates.length > 0 && room?.need !== undefined) {
    const { need, inside } = room;
    measured = inside > 0;
    let taken = wanted.reduce((sum, { key }) => sum + (left.has(key) ? 0 : need(key)), beside);
    for (const { key } of candidates) {
      taken += need(key);
      if (taken > inside) {
        break;
      }
      fitting.push(key);
    }
  }
  // Decided afresh for another window, other columns, or another order of them.
  const at = [room?.outside, ...wanted.map(({ key }) => key), '', ...yielding.map(({ key }) => key)]
    .map(String)
    .join(' ');
  // What came back, and for what it was decided.
  const [found, setFound] = useState<{ at: string; came: readonly string[] }>({
    at: '',
    came: [],
  });
  const kept = found.at === at ? found.came : undefined;
  // While the next page is on its way, what was there stays.
  const back = measured ? fitting.filter((key) => kept?.includes(key) ?? true) : found.came;
  if (measured && kept?.length !== back.length) {
    setFound({ at, came: back });
  }
  const printing = usePrinting();
  const shown = new Set(
    wanted.flatMap(({ key }) => (!printing && left.has(key) && !back.includes(key) ? [] : [key])),
  );

  return {
    cramped,
    shows: (key) => shown.has(key),
    show: (key, on) => {
      change({ ...view, columns: { ...view.columns, [key]: on } });
    },
    rows: view.rows,
    setRows: (rows) => {
      change({ ...view, rows });
    },
  };
}
