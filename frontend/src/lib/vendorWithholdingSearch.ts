import { z } from 'zod';

import { dateBound, optionalId, rangesValid, searchWord } from './documentSearch';
import { monthRange, today } from './dates';

// The URL search of the Bukti Potong Vendor page: its filters and page. An empty date means the
// current month, the one tax staff work on; an empty id or "all" means no filter.

export const vendorWithholdingPageSize = 50;

export const vendorWithholdingStates = ['all', 'pending', 'recorded'] as const;

export const vendorWithholdingSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  vendor_id: optionalId,
  search: searchWord,
  state: z.enum(vendorWithholdingStates).default('all').catch('all'),
  posting_date_from: dateBound,
  posting_date_to: dateBound,
});

export type VendorWithholdingSearch = z.infer<typeof vendorWithholdingSearchSchema>;

/** Left out of the URL, so a plain link and the first page of the month look the same. */
export const vendorWithholdingSearchDefaults: VendorWithholdingSearch = {
  page: 1,
  vendor_id: '',
  search: '',
  state: 'all',
  posting_date_from: '',
  posting_date_to: '',
};

/** The posting dates the page covers: those of the URL, else the whole current month. */
export function vendorWithholdingRange(search: VendorWithholdingSearch, now = new Date()) {
  const month = monthRange(today(now), 0);
  return {
    posting_date_from: search.posting_date_from === '' ? month.from : search.posting_date_from,
    posting_date_to: search.posting_date_to === '' ? month.to : search.posting_date_to,
  };
}

/** Whether the range of dates ends on or after it starts, or a search reads every date. */
export function isVendorWithholdingRangeValid(search: VendorWithholdingSearch): boolean {
  return (
    search.search.trim() !== '' ||
    rangesValid(vendorWithholdingRange(search), [
      { from: 'posting_date_from', to: 'posting_date_to' },
    ])
  );
}

/** What the list and its export are narrowed to, as the API names it. */
export interface VendorWithholdingFilterQuery {
  posting_date_from?: string;
  posting_date_to?: string;
  search?: string;
  vendor_id?: string;
  recorded?: boolean;
}

export function vendorWithholdingFilterQuery(
  search: VendorWithholdingSearch,
): VendorWithholdingFilterQuery {
  // A search reads every date.
  const word = search.search.trim();
  return {
    ...(word === '' ? vendorWithholdingRange(search) : { search: word }),
    ...(search.vendor_id === '' ? {} : { vendor_id: search.vendor_id }),
    ...(search.state === 'all' ? {} : { recorded: search.state === 'recorded' }),
  };
}

export function vendorWithholdingQuery(search: VendorWithholdingSearch) {
  return {
    ...vendorWithholdingFilterQuery(search),
    page: search.page,
    page_size: vendorWithholdingPageSize,
  };
}

/** Whether a Vendor or a state narrows the list; the month it always has is not a filter. */
export function isVendorWithholdingFiltered(search: VendorWithholdingSearch): boolean {
  return search.vendor_id !== '' || search.state !== 'all';
}
