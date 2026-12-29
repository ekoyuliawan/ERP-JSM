import { z } from 'zod';

import type { DocumentStatus, SettlementStatus } from './api/client';
import { isSettlementStatus } from './settlementSearch';
import { documentStatuses } from './sourceDocuments';

// The URL search of a Source Document's list: a page, a status, date ranges, and any filter of
// its own (e.g. Pelanggan). An empty value means no filter. A hand-edited or stale URL falls
// back to the first page of every document instead of failing the page.

export const documentPageSize = 50;

export const documentStatusFilters = ['all', ...documentStatuses] as const;

/** One end of a date range; empty when the range is open on that side. */
/** A filter by one record's id: empty for every record, and an id that is no uuid counts as empty. */
export const optionalId = z
  .union([z.uuid(), z.literal('')])
  .default('')
  .catch('');

export const dateBound = z
  .union([z.iso.date(), z.literal('')])
  .default('')
  .catch('');

/** The search of a document's list, with the filters of its own in `filters`. */
export function documentSearchSchema<Filters extends z.ZodRawShape>(filters: Filters) {
  return z.object({
    page: z.number().int().min(1).default(1).catch(1),
    status: z.enum(documentStatusFilters).default('all').catch('all'),
    ...filters,
  });
}

/** What every document's list search holds. */
export interface DocumentSearch {
  page: number;
  status: (typeof documentStatusFilters)[number];
  /** Only the lists of documents that are owed have it. */
  settlement_status?: '' | SettlementStatus;
  /** Only the lists of documents that wait for a Faktur Pajak have it. */
  tax_invoice_recorded?: string;
}

/** The search keys of Search that hold text, such as a date bound or a Pelanggan id. */
export type TextFilter<Search> = {
  [Key in keyof Search]: Search[Key] extends string ? Key : never;
}[keyof Search] &
  string;

/** A date range of a list's search, by its two keys. */
export interface DateRange<Search> {
  from: TextFilter<Search>;
  to: TextFilter<Search>;
}

/** Whether every range ends on or after it starts; ISO dates compare correctly as text. */
export function rangesValid<Search>(search: Search, ranges: readonly DateRange<Search>[]): boolean {
  return ranges.every(({ from, to }) => {
    const start = search[from];
    const end = search[to];
    return (
      typeof start !== 'string' ||
      typeof end !== 'string' ||
      start === '' ||
      end === '' ||
      start <= end
    );
  });
}

/** The filters a search sets, by key: neither its page nor an empty or "all" value. */
function activeFilters(search: DocumentSearch): [string, unknown][] {
  return Object.entries(search).filter(
    ([key, value]) => key !== 'page' && value !== '' && value !== 'all',
  );
}

/** How many filters the search sets; the two ends of a date range are one filter. */
export function activeFilterCount<Search extends DocumentSearch>(
  search: Search,
  ranges: readonly DateRange<Search>[],
): number {
  const ends = new Map<string, string>(ranges.map(({ from, to }) => [to, from]));
  return new Set(activeFilters(search).map(([key]) => ends.get(key) ?? key)).size;
}

/** The change that lifts every filter and starts from the first page. */
export function clearedFilters<Search extends DocumentSearch>(search: Search): Partial<Search> {
  const cleared = activeFilters(search).map(([key]) => [key, key === 'status' ? 'all' : '']);
  return { ...Object.fromEntries(cleared), page: 1 } as Partial<Search>;
}

/** The list query of a search: its page, and only the filters it sets. */
export interface DocumentListQuery {
  page: number;
  page_size: number;
  status?: DocumentStatus;
}

export function documentListQuery<Search extends DocumentSearch>(
  search: Search,
): DocumentListQuery & Partial<Omit<Search, 'page' | 'status'>> {
  const filters = activeFilters(search);
  // Every key besides page and status is a filter the list endpoint takes under the same name.
  return {
    ...(Object.fromEntries(filters) as Partial<Omit<Search, 'page' | 'status'>>),
    page: search.page,
    page_size: documentPageSize,
  };
}

/** A change to one filter, which starts the list from its first page. */
export function filterChange<Search extends DocumentSearch>(
  key: TextFilter<Search> | 'status',
  value: string,
): Partial<Search> {
  // A different filter has different pages, so it starts from the first.
  return { [key]: value, page: 1 } as Partial<Search>;
}

/** A change to both ends of a date range at once. */
export function rangeChange<Search extends DocumentSearch>(
  { from, to }: DateRange<Search>,
  start: string,
  end: string,
): Partial<Search> {
  return { [from]: start, [to]: end, page: 1 } as Partial<Search>;
}

/** A move to another page of the same search. */
export function pageChange<Search extends DocumentSearch>(page: number): Partial<Search> {
  return { page } as Partial<Search>;
}

/** What the status filter of a list shows as chosen: a Pelunasan stands in for its Diposting. */
export function chosenStatus(search: DocumentSearch): string {
  return search.settlement_status === undefined || search.settlement_status === ''
    ? search.status
    : search.settlement_status;
}

/**
 * A choice of the status filter. A list that `settles` offers the Pelunasan of its posted documents
 * in the same filter, so choosing one of the two lifts the other.
 */
export function statusChange<Search extends DocumentSearch>(
  chosen: string,
  settles: boolean,
): Partial<Search> {
  if (!settles) {
    return filterChange<Search>('status', chosen);
  }
  const settlement = isSettlementStatus(chosen);
  return {
    status: settlement ? 'all' : chosen,
    settlement_status: settlement ? chosen : '',
    page: 1,
  } as Partial<Search>;
}

/** The work waiting in a list that it is narrowed to: all of it, or one queue. */
export type DocumentQueue = 'all' | 'submitted' | 'missing';

export function documentQueue(search: DocumentSearch): DocumentQueue {
  if (search.tax_invoice_recorded === 'missing') {
    return 'missing';
  }
  return search.status === 'SUBMITTED' && chosenStatus(search) === 'SUBMITTED'
    ? 'submitted'
    : 'all';
}

/** A move to another queue: it sets the status and the Faktur Pajak, and leaves other filters. */
export function queueChange<Search extends DocumentSearch>(
  search: Search,
  queue: string,
): Partial<Search> {
  return {
    status: queue === 'submitted' ? 'SUBMITTED' : 'all',
    ...(search.settlement_status !== undefined && { settlement_status: '' }),
    ...(search.tax_invoice_recorded !== undefined && {
      tax_invoice_recorded: queue === 'missing' ? 'missing' : '',
    }),
    page: 1,
  } as Partial<Search>;
}
