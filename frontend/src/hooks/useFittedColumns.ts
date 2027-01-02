import { theme } from 'antd';
import { useMemo } from 'react';

import { columnWidth, foldedTitle, type ListColumn } from '../components/documentColumns';
import { textWidth } from '../lib/textWidth';
import { iconGap, listCodeMost, listNameLeast, listNameMost, pagePadding } from '../theme';
import { useListCellPadding, useListWidths } from './useContentTheme';
import { useFontsArrived } from './useTextWidth';

interface Options {
  /** The inside of the box the rows scroll in (useScrollbarRoom). */
  boxWidth: number;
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

/** The page of a list, as its query holds it. */
interface PageQuery<Row> {
  data?: { items: readonly Row[] } | undefined;
  isPlaceholderData: boolean;
}

/** What a column takes on a page: its words, its heading, and the room at its sides. */
function useColumnMeasure<Row>() {
  const { token } = theme.useToken();
  const widths = useListWidths();
  const cellPadding = useListCellPadding();
  const fontsArrived = useFontsArrived();

  return useMemo(() => {
    const font = (weight: number, size: number) =>
      `${String(weight)} ${String(size)}px ${token.fontFamily}`;
    const weights = { plain: 400, medium: 500, strong: token.fontWeightStrong };
    return {
      padding: (index: number, count: number) =>
        index === count - 1 ? cellPadding + pagePadding : 2 * cellPadding,
      // The first column keeps the page's own room before it, as useCodeRoom reckons it.
      leading: (padding: number) => Math.max(padding, pagePadding + token.paddingXXS),
      // A heading is drawn heavier when the rows stand in its order, beside the mark of it. Neither
      // weight is the wider one of every word: "NPWP" is a pixel wider in the lighter.
      heading: ({ title, sortKey, folds }: ListColumn<Row>) => {
        const lines = folds ? foldedTitle(title).split(' ').join('\n') : title;
        return (
          Math.max(
            textWidth(lines, font(500, token.fontSizeSM)),
            textWidth(lines, font(token.fontWeightStrong, token.fontSizeSM)),
          ) + (sortKey === undefined ? 0 : token.fontSizeSM + iconGap)
        );
      },
      longest: (column: ListColumn<Row>, rows: readonly Row[]) =>
        textWidth(
          rows.map((row) => column.words?.(row) ?? '').join('\n'),
          font(weights[column.weight ?? 'plain'], column.small ? token.fontSizeSM : token.fontSize),
        ) + (column.mark ? token.fontSize + iconGap : 0),
      sum: (total: unknown) =>
        typeof total === 'string'
          ? textWidth(total, font(token.fontWeightStrong, token.fontSize))
          : 0,
      widths,
      cellPadding,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a font that arrived draws anew
  }, [widths, cellPadding, token, fontsArrived]);
}

/**
 * What a column that lends takes to hold `words` with the room `beside` them, one pixel over; not
 * past what a Kode may grow to, as the User's own text may be of any length.
 */
const widened = (words: number, beside: number) =>
  Math.min(Math.ceil(words + beside + 1), listCodeMost);

/** A party keeps room for a name of 25 letters, however short those of this page (#711). */
const partyLeast = ({ always, width }: { always?: true; width: string }) =>
  always === true && width === 'name' ? listNameLeast : 0;

/**
 * The narrowest each column of a list can be and still hold what the page holds without cutting it,
 * a name up to listNameMost: what says whether a column the width of the window leaves out has
 * room after all (#805). Undefined until the page has rows.
 */
export function useColumnNeed<Row>(
  columns: readonly ListColumn<Row>[],
  query: PageQuery<Row> | undefined,
  sums?: Partial<Record<string, string>>,
): ((key: string) => number) | undefined {
  const measure = useColumnMeasure<Row>();
  // A page kept while the next is on its way says nothing of what the next one needs.
  const rows = query?.isPlaceholderData === false ? query.data?.items : undefined;
  const summed = JSON.stringify(sums ?? {});

  return useMemo(() => {
    if (rows === undefined || rows.length === 0) {
      return undefined;
    }
    const sum = new Map<string, unknown>(Object.entries(JSON.parse(summed) as object));
    const needOf = (key: string) => {
      const index = columns.findIndex((column) => column.key === key);
      const column = columns[index];
      if (column === undefined) {
        return 0;
      }
      const own = columnWidth(measure.widths, column);
      if (column.words === undefined) {
        return own;
      }
      const padding = measure.padding(index, columns.length);
      const words = measure.longest(column, rows);
      const heading = measure.heading(column);
      if (column.width === 'amount') {
        const most = measure.widths.amount + padding - 2 * measure.cellPadding;
        return Math.min(Math.max(words, measure.sum(sum.get(key)), heading) + padding + 1, most);
      }
      if (column.lends !== undefined) {
        const beside = index === 0 ? measure.leading(padding) : padding;
        return Math.max(
          widened(words, beside),
          Math.min(own, Math.max(words, heading) + beside + 1),
        );
      }
      return Math.max(
        Math.max(Math.min(words, listNameMost), heading) + padding + 1,
        partyLeast(column),
      );
    };
    // Measuring lays the page out, so each column is measured once.
    const known = new Map<string, number>();
    return (key: string) => {
      const need = known.get(key) ?? needOf(key);
      known.set(key, need);
      return need;
    };
  }, [columns, rows, summed, measure]);
}

/**
 * The columns of a list, each as wide as what the page holds (#778): an amount takes what the
 * longest of the page needs, never more than 13 digits, and what it leaves goes to the names first,
 * then to the numbers and terms of the User's own.
 */
export function useFittedColumns<Row>(
  columns: readonly ListColumn<Row>[],
  rows: readonly Row[] | undefined,
  { boxWidth, sums, beside = 0 }: Options,
) {
  const measure = useColumnMeasure<Row>();
  // The same words, however often the object that holds them is made anew.
  const summed = JSON.stringify(sums ?? {});

  const fitted = useMemo(() => {
    if (rows === undefined || rows.length === 0) {
      return columns;
    }
    const { widths, cellPadding, heading } = measure;
    const sum = new Map<string, unknown>(Object.entries(JSON.parse(summed) as object));
    const padding = (index: number) => measure.padding(index, columns.length);
    const longest = (column: ListColumn<Row>) => measure.longest(column, rows);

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
        const before = index === 0 ? measure.leading(padding(index)) : padding(index);
        const need = widened(longest(column), before);
        return need > columnWidth(widths, column) ? { ...column, fitted: need } : column;
      }
      const need = Math.max(longest(column), measure.sum(sum.get(column.key)), heading(column));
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
        partyLeast(column),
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
    // What each column that keeps room it does not use can give up of it.
    const lenders = sized.flatMap((column, index) => {
      if (column.lends === undefined) {
        return [];
      }
      const own = columnWidth(widths, column);
      const beside = index === 0 ? measure.leading(padding(index)) : padding(index);
      const least = Math.max(longest(column), heading(column)) + beside + 1;
      return [{ key: column.key, own, most: Math.max(own - least, 0) }];
    });
    // With less than that even so the table scrolls sideways, and each column keeps its own width.
    if (absorbing === undefined || spare + lenders.reduce((sum, { most }) => sum + most, 0) < 0) {
      return sized;
    }
    // What the names and numbers lack is taken from the lenders.
    let lacking = shares.reduce((sum, { given, need }) => sum + need - given, 0) - spare;
    const lent = new Map<string, number>();
    for (const { key, own, most } of lenders) {
      if (lacking <= 0) {
        break;
      }
      const taken = Math.min(most, Math.ceil(lacking));
      lent.set(key, own - taken);
      lacking -= taken;
      spare += taken;
    }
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
  }, [columns, rows, summed, beside, boxWidth, measure]);

  return fitted;
}
