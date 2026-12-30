import { z } from 'zod';

import type { operations } from './api/schema';

export const generalLedgerPageSize = 50;

// An empty date means the default of the report (see reportRange). A hand-edited or stale
// URL falls back to that default instead of failing the page.
const dateBound = z
  .union([z.iso.date(), z.literal('')])
  .default('')
  .catch('');

const optionalId = z
  .union([z.uuid(), z.literal('')])
  .default('')
  .catch('');

export const trialBalanceSearchSchema = z.object({ date_from: dateBound, date_to: dateBound });

export type TrialBalanceSearch = z.infer<typeof trialBalanceSearchSchema>;

export const trialBalanceSearchDefaults: TrialBalanceSearch = { date_from: '', date_to: '' };

/** Paper takes every line of the range, so its address names no page. */
export const generalLedgerPrintSearchSchema = trialBalanceSearchSchema.extend({
  account_id: optionalId,
  cost_center_id: optionalId,
});

export type GeneralLedgerPrintSearch = z.infer<typeof generalLedgerPrintSearchSchema>;

export const generalLedgerSearchSchema = generalLedgerPrintSearchSchema.extend({
  page: z.number().int().min(1).default(1).catch(1),
});

export type GeneralLedgerSearch = z.infer<typeof generalLedgerSearchSchema>;

/** Left out of the URL, so a plain link and the default report look the same. */
export const generalLedgerPrintSearchDefaults: GeneralLedgerPrintSearch = {
  ...trialBalanceSearchDefaults,
  account_id: '',
  cost_center_id: '',
};

export const generalLedgerSearchDefaults: GeneralLedgerSearch = {
  ...generalLedgerPrintSearchDefaults,
  page: 1,
};

/** The dates a report covers, both inclusive, as ISO dates. */
export interface ReportRange {
  date_from: string;
  date_to: string;
}

function isoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * The dates a report covers: those in the URL, or else from the first of today's month up to
 * today, in the User's own calendar.
 */
export function reportRange({ date_from, date_to }: TrialBalanceSearch, today: Date): ReportRange {
  const year = today.getFullYear();
  const month = today.getMonth() + 1;
  return {
    date_from: date_from === '' ? isoDate(year, month, 1) : date_from,
    date_to: date_to === '' ? isoDate(year, month, today.getDate()) : date_to,
  };
}

/** ISO dates compare correctly as text. */
export function isRangeValid(range: ReportRange): boolean {
  return range.date_from <= range.date_to;
}

export type GeneralLedgerQuery = operations['getGeneralLedger']['parameters']['query'];
export type TrialBalanceQuery = operations['getTrialBalance']['parameters']['query'];

export type GeneralLedgerFilter = operations['exportGeneralLedger']['parameters']['query'];

/** What the Buku Besar on screen shows, whichever page: the Excel export takes all of it. */
export function generalLedgerFilter(
  search: GeneralLedgerPrintSearch,
  range: ReportRange,
): GeneralLedgerFilter {
  const filter: GeneralLedgerFilter = { account_id: search.account_id, ...range };
  if (search.cost_center_id !== '') {
    filter.cost_center_id = search.cost_center_id;
  }
  return filter;
}

export function generalLedgerQuery(
  search: GeneralLedgerSearch,
  range: ReportRange,
): GeneralLedgerQuery {
  return {
    ...generalLedgerFilter(search, range),
    page: search.page,
    page_size: generalLedgerPageSize,
  };
}

/** The longest Buku Besar that is printed; a longer one goes to Excel or takes a shorter range. */
export const generalLedgerPrintLimit = 5000;

/** The largest page the server gives. */
export const generalLedgerPrintPageSize = 200;

export const profitAndLossSearchSchema = trialBalanceSearchSchema.extend({
  cost_center_id: optionalId,
  compare: z.boolean().default(false).catch(false),
});

export type ProfitAndLossSearch = z.infer<typeof profitAndLossSearchSchema>;

export const profitAndLossSearchDefaults: ProfitAndLossSearch = {
  ...trialBalanceSearchDefaults,
  cost_center_id: '',
  compare: false,
};

/**
 * The dates a financial statement covers: those in the URL, or else from the first day of
 * the current Fiscal Year up to today, in the User's own calendar.
 */
export function fiscalYearToDate(
  { date_from, date_to }: TrialBalanceSearch,
  today: Date,
  fiscalYearStartMonth: number,
): ReportRange {
  const month = today.getMonth() + 1;
  const startYear = month >= fiscalYearStartMonth ? today.getFullYear() : today.getFullYear() - 1;
  return {
    date_from: date_from === '' ? isoDate(startYear, fiscalYearStartMonth, 1) : date_from,
    date_to: date_to === '' ? isoDate(today.getFullYear(), month, today.getDate()) : date_to,
  };
}

export type ProfitAndLossQuery = operations['getProfitAndLoss']['parameters']['query'];

export function profitAndLossQuery(
  search: ProfitAndLossSearch,
  range: ReportRange,
): ProfitAndLossQuery {
  const query: ProfitAndLossQuery = { ...range };
  if (search.cost_center_id !== '') {
    query.cost_center_id = search.cost_center_id;
  }
  if (search.compare) {
    query.compare = true;
  }
  return query;
}

export const cashFlowSearchSchema = trialBalanceSearchSchema.extend({
  compare: z.boolean().default(false).catch(false),
});

export type CashFlowSearch = z.infer<typeof cashFlowSearchSchema>;

export const cashFlowSearchDefaults: CashFlowSearch = {
  ...trialBalanceSearchDefaults,
  compare: false,
};

export type CashFlowQuery = operations['getCashFlow']['parameters']['query'];

export function cashFlowQuery(search: CashFlowSearch, range: ReportRange): CashFlowQuery {
  const query: CashFlowQuery = { ...range };
  if (search.compare) {
    query.compare = true;
  }
  return query;
}

/** The date of a report as of a day: the one in the URL, or else today in the User's own calendar. */
function asOfOrToday(asOf: string, today: Date): string {
  return asOf === '' ? isoDate(today.getFullYear(), today.getMonth() + 1, today.getDate()) : asOf;
}

/** The Laporan PPN is asked for by Masa Pajak, `YYYY-MM`. */
export const vatSearchSchema = z.object({
  period: z
    .union([z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), z.literal('')])
    .default('')
    .catch(''),
});

export type VATSearch = z.infer<typeof vatSearchSchema>;

export const vatSearchDefaults: VATSearch = { period: '' };

export type VATReportQuery = operations['getVATReport']['parameters']['query'];

/** The Masa Pajak in the URL, or else today's month in the User's own calendar. */
export function vatQuery(search: VATSearch, today: Date): VATReportQuery {
  return { period: search.period === '' ? asOfOrToday('', today).slice(0, 7) : search.period };
}

export const balanceSheetSearchSchema = z.object({
  as_of: dateBound,
  compare: z.boolean().default(false).catch(false),
});

export type BalanceSheetSearch = z.infer<typeof balanceSheetSearchSchema>;

export const balanceSheetSearchDefaults: BalanceSheetSearch = { as_of: '', compare: false };

export type BalanceSheetQuery = operations['getBalanceSheet']['parameters']['query'];

/** Umur Piutang and Umur Utang are asked for by the date their ages are counted to. */
export const agingSearchSchema = z.object({ as_of: dateBound });

export type AgingSearch = z.infer<typeof agingSearchSchema>;

export const agingSearchDefaults: AgingSearch = { as_of: '' };

export type ReceivablesAgingQuery = operations['getReceivablesAging']['parameters']['query'];

export type PayablesAgingQuery = operations['getPayablesAging']['parameters']['query'];

/** An aging report's date is the one in the URL, or else today in the User's own calendar. */
export function agingQuery(search: AgingSearch, today: Date): ReceivablesAgingQuery {
  return { as_of: asOfOrToday(search.as_of, today) };
}

/** The Neraca's date is the one in the URL, or else today in the User's own calendar. */
export function balanceSheetQuery(search: BalanceSheetSearch, today: Date): BalanceSheetQuery {
  const query: BalanceSheetQuery = { as_of: asOfOrToday(search.as_of, today) };
  if (search.compare) {
    query.compare = true;
  }
  return query;
}
