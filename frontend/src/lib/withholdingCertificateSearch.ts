import { z } from 'zod';

import type { WithholdingCertificateStatus } from './api/client';
import type { operations } from './api/schema';
import { dateBound, rangesValid, searchWord } from './documentSearch';
import { today } from './dates';

// The URL search of the Bukti Potong page: the list's filters and page, and the date the ages of
// the "belum diterima" report are counted to. An empty value means no filter (for the report, today).
// A hand-edited or stale URL falls back to the first page of everything instead of failing the page.

export const withholdingCertificatePageSize = 50;

export const withholdingCertificateStatusFilters = [
  'all',
  'PENDING',
  'RECEIVED',
  'CORRECTION_PENDING',
] as const;

const optionalId = z
  .union([z.uuid(), z.literal('')])
  .default('')
  .catch('');

export const withholdingCertificateSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  status: z.enum(withholdingCertificateStatusFilters).default('all').catch('all'),
  customer_id: optionalId,
  search: searchWord,
  date_from: dateBound,
  date_to: dateBound,
  as_of: dateBound,
});

export type WithholdingCertificateSearch = z.infer<typeof withholdingCertificateSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const withholdingCertificateSearchDefaults: WithholdingCertificateSearch = {
  page: 1,
  status: 'all',
  customer_id: '',
  search: '',
  date_from: '',
  date_to: '',
  as_of: '',
};

/** The list query of a search: its page, and only the filters it sets. */
export interface WithholdingCertificateQuery {
  page: number;
  page_size: number;
  status?: WithholdingCertificateStatus;
  customer_id?: string;
  search?: string;
  date_from?: string;
  date_to?: string;
}

export function withholdingCertificateQuery(
  search: WithholdingCertificateSearch,
): WithholdingCertificateQuery {
  // A search reads every date.
  const word = search.search.trim();
  return {
    page: search.page,
    page_size: withholdingCertificatePageSize,
    ...(search.status === 'all' ? {} : { status: search.status }),
    ...(search.customer_id === '' ? {} : { customer_id: search.customer_id }),
    ...(word !== '' || search.date_from === '' ? {} : { date_from: search.date_from }),
    ...(word !== '' || search.date_to === '' ? {} : { date_to: search.date_to }),
    ...(word === '' ? {} : { search: word }),
  };
}

/** Whether the search narrows the list at all, whatever page it shows. */
export function isWithholdingFiltered(search: WithholdingCertificateSearch): boolean {
  return (
    search.status !== 'all' ||
    search.customer_id !== '' ||
    search.date_from !== '' ||
    search.date_to !== ''
  );
}

/** Whether the range of dates ends on or after it starts, or a search reads every date. */
export function isWithholdingRangeValid(search: WithholdingCertificateSearch): boolean {
  return search.search.trim() !== '' || rangesValid(search, [{ from: 'date_from', to: 'date_to' }]);
}

/** The printed report takes only its date, none of the list's filters. */
export const unreceivedReportSearchSchema = withholdingCertificateSearchSchema.pick({
  as_of: true,
});

export const unreceivedReportSearchDefaults = { as_of: '' };

export type UnreceivedWithholdingCertificatesQuery =
  operations['getUnreceivedWithholdingCertificates']['parameters']['query'];

/** The date the report's ages are counted to: the one chosen, else today. */
export function reportAsOf(search: Pick<WithholdingCertificateSearch, 'as_of'>, now: Date): string {
  return search.as_of === '' ? today(now) : search.as_of;
}

/** Where the Bukti Potong belum diterima report starts on its page, for a link to open it there. */
export const unreceivedReportAnchor = 'belum-diterima';
