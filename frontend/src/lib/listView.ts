import { z } from 'zod';

// How a User set the look of one list: which columns, and how close its rows stand. It is kept in
// the browser and is no work of theirs, so it may be lost (spec #518).

export const rowHeights = ['medium', 'compact'] as const;
export type RowHeight = (typeof rowHeights)[number];

const listViewSchema = z.object({
  /** By key, only the columns the User showed or hid. */
  columns: z.record(z.string(), z.boolean()).default({}).catch({}),
  rows: z.enum(rowHeights).default('medium').catch('medium'),
});

export type ListView = z.infer<typeof listViewSchema>;

const keyOf = (list: string) => `erp-jsm.list.${list}`;

/** The view kept for a list; the one everybody starts with when none, or none readable, is. */
export function readListView(list: string): ListView {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(keyOf(list)) ?? '{}');
    return listViewSchema.catch({ columns: {}, rows: 'medium' }).parse(kept);
  } catch {
    // Not JSON, or a browser that keeps nothing.
    return { columns: {}, rows: 'medium' };
  }
}

export function keepListView(list: string, view: ListView): void {
  try {
    window.localStorage.setItem(keyOf(list), JSON.stringify(view));
  } catch {
    // A full or closed store: the view still holds until the page is left.
  }
}
