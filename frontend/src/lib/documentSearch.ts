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

/** A filter that is either on or not there at all, such as `?mine=true`. */
const flag = z.literal(true).optional().catch(undefined);

/** The search of a document's list, with the filters of its own in `filters`. */
export function documentSearchSchema<Filters extends z.ZodRawShape>(filters: Filters) {
  return z.object({
    page: z.number().int().min(1).default(1).catch(1),
    status: z.enum(documentStatusFilters).default('all').catch('all'),
    // Beranda's "Draf saya" and "Dikembalikan ke Draf" (#538): only what the User made, and only
    // the Draf sent back and not submitted since.
    mine: flag,
    returned: flag,
    ...filters,
  });
}

/** The kinds of work waiting in a list the server queues (#528), the first of them for none. */
export const listQueues = [
  '',
  'OPEN',
  'OVERDUE',
  'AWAITING_APPROVAL',
  'SUBMITTED',
  'NO_TAX_INVOICE',
  'UNREVERSED',
] as const;
export type ListQueueName = (typeof listQueues)[number];

/** The queues of a list whose documents are not owed: none, or one a Diajukan document waits in. */
export const submittedQueues = ['', 'AWAITING_APPROVAL', 'SUBMITTED'] as const;

/** The word a list the server searches is narrowed by, empty for none. */
export const searchWord = z
  // The router reads a hand-typed number or true back as what it looks like.
  .union([z.string(), z.number(), z.boolean()])
  .transform(String)
  .default('')
  .catch('');

/**
 * The search of a list the server searches, sorts and queues, for its `documentSearchSchema`:
 * `sortKeys` are what it can be sorted by, each either way, and empty is its own order. `queues`
 * are those it has.
 */
export function listOrderFilters(
  sortKeys: readonly string[],
  queues: readonly [ListQueueName, ...ListQueueName[]] = listQueues,
) {
  return {
    search: searchWord,
    sort: z
      .string()
      .refine((sort) => sort === '' || sortKeys.some((key) => sort === key || sort === `-${key}`))
      .default('')
      .catch(''),
    queue: z.enum(queues).default('').catch(''),
  };
}

/** What every document's list search holds. */
export interface DocumentSearch {
  page: number;
  status: (typeof documentStatusFilters)[number];
  mine?: true | undefined;
  returned?: true | undefined;
  /** Only the lists of documents that are owed have it. */
  settlement_status?: '' | SettlementStatus;
  /** Only the lists of documents that wait for a Faktur Pajak have it. */
  tax_invoice_recorded?: string;
  /** Only the lists the server searches, sorts and queues have these three. */
  search?: string;
  sort?: string;
  queue?: ListQueueName;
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

/** What a search sets besides its page: nothing empty or "all". */
function chosenEntries(search: DocumentSearch): [string, unknown][] {
  return Object.entries(search).filter(
    ([key, value]) => key !== 'page' && value !== undefined && value !== '' && value !== 'all',
  );
}

/** The filters a search sets, by key; how it is sorted narrows nothing. */
function activeFilters(search: DocumentSearch): [string, unknown][] {
  return chosenEntries(search).filter(([key]) => key !== 'sort');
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

/**
 * The change that lifts what narrows a search besides its word: its queue and its filters, and not
 * its dates, which a search ignores. Undefined when the word alone narrows it.
 */
export function widenedSearch<Search extends DocumentSearch>(
  search: Search,
  ranges: readonly DateRange<Search>[],
): Partial<Search> | undefined {
  const kept = new Set<string>(['search', ...ranges.flatMap(({ from, to }) => [from, to])]);
  const lifted = activeFilters(search).filter(([key]) => !kept.has(key));
  if (lifted.length === 0) {
    return undefined;
  }
  const cleared = lifted.map(([key]) => [key, key === 'status' ? 'all' : '']);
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
): DocumentListQuery &
  Partial<Omit<Search, 'page' | 'status' | 'queue' | 'mine' | 'returned'>> & {
    queue?: Exclude<ListQueueName, ''>;
    mine?: true;
    returned?: true;
  } {
  const filters = chosenEntries(search);
  // Every key besides page and status is a parameter the list endpoint takes under the same name.
  return {
    // An empty queue is left out with every other empty value.
    ...(Object.fromEntries(filters) as Partial<
      Omit<Search, 'page' | 'status' | 'queue' | 'mine' | 'returned'>
    >),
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

/** A word typed in the search of a list the server searches, which starts from the first page. */
export function searchChange<Search extends DocumentSearch>(word: string): Partial<Search> {
  return { search: word, page: 1 } as Partial<Search>;
}

/** A change to both ends of a date range at once. */
export function rangeChange<Search extends DocumentSearch>(
  { from, to }: DateRange<Search>,
  start: string,
  end: string,
): Partial<Search> {
  return { [from]: start, [to]: end, page: 1 } as Partial<Search>;
}

/** The change that switches `mine` or `returned` off, which starts from the first page. */
export function flagOff<Search extends DocumentSearch>(key: 'mine' | 'returned'): Partial<Search> {
  return { [key]: undefined, page: 1 } as Partial<Search>;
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

/**
 * The search of a list the server queues, as it is read: an older address names a queue by its
 * Faktur Pajak, which is read as that queue so the counts are of the whole list. The status
 * Diajukan is no queue: it holds those of Menunggu persetujuan too (#678).
 */
export function queuedSearch<Search extends DocumentSearch>(search: Search): Search {
  return search.queue === '' && search.tax_invoice_recorded === 'missing'
    ? { ...search, tax_invoice_recorded: '', queue: 'NO_TAX_INVOICE' }
    : search;
}

/** A move to another queue of a list the server queues, which leaves the other filters. */
export function listQueueChange<Search extends DocumentSearch>(
  search: Search,
  queue: string,
): Partial<Search> {
  const { status, tax_invoice_recorded: taxInvoice } = queuedSearch(search);
  return {
    status,
    ...(taxInvoice !== undefined && { tax_invoice_recorded: taxInvoice }),
    queue: listQueues.find((name) => name === queue) ?? '',
    page: 1,
  } as Partial<Search>;
}

/** How a list is sorted when its address says nothing: the longest overdue first among those. */
function ownSort(queue: ListQueueName | undefined): string {
  return queue === 'OVERDUE' ? 'due_date' : '-date';
}

/** How the list on the screen is sorted. */
export function shownSort({ sort, queue }: DocumentSearch): string {
  return sort === undefined || sort === '' ? ownSort(queue) : sort;
}

/** What is asked of the server for a queued search: the sort its queue has is named. */
export function askedSearch<Search extends DocumentSearch>(search: Search): Search {
  return search.sort === '' && search.queue === 'OVERDUE'
    ? { ...search, sort: ownSort(search.queue) }
    : search;
}

/** A change of the sort; the list's own order is left out of the address. */
export function sortChange<Search extends DocumentSearch>(
  search: Search,
  sort: string,
): Partial<Search> {
  return { sort: sort === ownSort(search.queue) ? '' : sort, page: 1 } as Partial<Search>;
}
