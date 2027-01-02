import { theme } from 'antd';
import { useMemo } from 'react';

import { columnWidth, type ListColumn } from '../components/documentColumns';
import { textWidth } from '../lib/textWidth';
import { iconGap, listNameMost, pagePadding } from '../theme';
import { useListCellPadding, useListWidths } from './useContentTheme';
import { useScrollbarRoom } from './useScrollbarRoom';
import { useFontsArrived } from './useTextWidth';

interface Options {
  /** The sums at the foot, by the key of the column each stands under. */
  sums?: Partial<Record<string, string>> | undefined;
  /** The width of what stands in the table besides the columns, such as the checkboxes. */
  beside?: number | undefined;
}

/** A column that shares the room, as far as sharing goes. */
interface Share {
  key: string;
  /** Whether it is a name, which comes before a number or a term. */
  first: boolean;
  given: number;
  need: number;
}

/** Gives each of `shares` what it needs of `spare`, evenly while there is not enough for all. */
function share(shares: Share[], spare: number): number {
  let left = spare;
  let short = shares.filter(({ given, need }) => given < need);
  while (left >= 1 && short.length > 0) {
    const each = left / short.length;
    for (const one of short) {
      const more = Math.min(each, one.need - one.given);
      one.given += more;
      left -= more;
    }
    short = short.filter(({ given, need }) => need - given >= 1);
  }
  return left;
}

/**
 * The columns of a list, each as wide as what the page holds (#778): an amount takes what the
 * longest of the page needs, never more than 13 digits, and what it leaves goes to the names first,
 * then to the numbers and terms of the User's own. Returns them with the ref of the box the rows
 * scroll in and the width of its scroll bar.
 */
export function useFittedColumns<Row>(
  columns: readonly ListColumn<Row>[],
  rows: readonly Row[] | undefined,
  { sums, beside = 0 }: Options = {},
) {
  const { token } = theme.useToken();
  const widths = useListWidths();
  const cellPadding = useListCellPadding();
  const fontsArrived = useFontsArrived();
  const [boxRef, scrollbar, boxWidth] = useScrollbarRoom();
  // The same words, however often the object that holds them is made anew.
  const summed = JSON.stringify(sums ?? {});

  const fitted = useMemo(() => {
    if (rows === undefined || rows.length === 0) {
      return columns;
    }
    const font = (weight: number, size: number) =>
      `${String(weight)} ${String(size)}px ${token.fontFamily}`;
    const sum = new Map<string, unknown>(Object.entries(JSON.parse(summed) as object));
    const padding = (index: number) =>
      index === columns.length - 1 ? cellPadding + pagePadding : 2 * cellPadding;
    // A heading is drawn heavier when the rows stand in its order, beside the mark of it. Neither
    // weight is the wider one of every word: "NPWP" is a pixel wider in the lighter.
    const heading = ({ title, sortKey }: ListColumn<Row>) =>
      Math.max(
        textWidth(title, font(500, token.fontSizeSM)),
        textWidth(title, font(token.fontWeightStrong, token.fontSizeSM)),
      ) + (sortKey === undefined ? 0 : token.fontSizeSM + iconGap);
    const weights = { plain: 400, medium: 500, strong: token.fontWeightStrong };
    const longest = (column: ListColumn<Row>) =>
      textWidth(
        rows.map((row) => column.words?.(row) ?? '').join('\n'),
        font(weights[column.weight ?? 'plain'], token.fontSize),
      ) + (column.mark ? token.fontSize + iconGap : 0);

    // One pixel over, so a part of one does not draw an ellipsis.
    const sized = columns.map((column, index) => {
      if (column.words === undefined) {
        return column;
      }
      if (column.width !== 'amount') {
        if (column.lends === undefined) {
          return column;
        }
        // A width of its kind that no longer holds its words, as where a reader widens the spacing
        // of letters, gives way: the table scrolls sideways rather than cut them (#780).
        const before =
          index === 0 ? Math.max(padding(index), pagePadding + token.paddingXXS) : padding(index);
        const need = Math.ceil(longest(column) + before + 1);
        return need > columnWidth(widths, column) ? { ...column, fitted: need } : column;
      }
      const total = sum.get(column.key);
      const need = Math.max(
        longest(column),
        typeof total === 'string'
          ? textWidth(total, font(token.fontWeightStrong, token.fontSize))
          : 0,
        heading(column),
      );
      // 13 digits, with the room the page keeps after the last column.
      const most = widths.amount + padding(index) - 2 * cellPadding;
      return { ...column, fitted: Math.min(need + padding(index) + 1, most) };
    });

    const shares: Share[] = sized.flatMap((column, index) => {
      if (column.width === 'amount' || column.words === undefined || column.lends !== undefined) {
        return [];
      }
      const need = Math.max(
        Math.min(longest(column), listNameMost) + padding(index) + 1,
        heading(column) + padding(index) + 1,
      );
      return [
        {
          key: column.key,
          first: column.width === 'name',
          given: Math.min(columnWidth(widths, column), need),
          need,
        },
      ];
    });
    const absorbing = shares.find(({ first }) => first);
    const shared = new Set(shares.map(({ key }) => key));
    const room =
      boxWidth -
      beside -
      sized.reduce(
        (taken, column) => taken + (shared.has(column.key) ? 0 : columnWidth(widths, column)),
        0,
      );
    let spare = room - shares.reduce((taken, { given }) => taken + given, 0);
    // With less than that the table scrolls sideways, and each column keeps its own width.
    if (absorbing === undefined || spare < 0) {
      return sized;
    }
    // What the names and numbers lack is taken from the columns that keep room they do not use.
    let lacking = shares.reduce((sum, { given, need }) => sum + need - given, 0) - spare;
    const lent = new Map<string, number>();
    sized.forEach((column, index) => {
      if (column.lends === undefined || lacking <= 0) {
        return;
      }
      const own = columnWidth(widths, column);
      // The first column keeps the page's own room before it, as useCodeRoom reckons it.
      const beside =
        index === 0 ? Math.max(padding(index), pagePadding + token.paddingXXS) : padding(index);
      const least = Math.max(longest(column), heading(column)) + beside + 1;
      const taken = Math.min(Math.max(own - least, 0), Math.ceil(lacking));
      lent.set(column.key, own - taken);
      lacking -= taken;
      spare += taken;
    });
    share(
      shares.filter(({ first }) => !first),
      share(
        shares.filter(({ first }) => first),
        spare,
      ),
    );
    return sized.map((column) => {
      const own = shares.find(({ key }) => key === column.key);
      const cut = lent.get(column.key);
      if (cut !== undefined) {
        return { ...column, fitted: cut };
      }
      return own === undefined
        ? column
        : {
            ...column,
            fitted: Math.floor(own.given),
            ...(own === absorbing && { absorbs: true as const }),
          };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a font that arrived draws anew
  }, [columns, rows, summed, beside, boxWidth, widths, cellPadding, token, fontsArrived]);

  return { columns: fitted, boxRef, scrollbar };
}
