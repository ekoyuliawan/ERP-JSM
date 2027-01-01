import { useState } from 'react';

import { type ListView, type RowHeight, keepListView, readListView } from '../lib/listView';
import { besideList } from '../theme';
import { useMediaQueries } from './useMediaQuery';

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
 * kept in the browser for `list`, and wins over what the width of the window leaves out.
 */
export function useListView(
  list: string,
  columns: readonly ViewedColumn[],
  /** The width of what stands in the table besides them, such as the checkboxes. */
  beside = 0,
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
  const shown = new Set(wanted.flatMap(({ key }) => (left.has(key) ? [] : [key])));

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
