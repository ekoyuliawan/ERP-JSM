import type { AgingAmounts, AgingInvoice } from './api/client';
import { messages } from './messages';
import { subtractAmounts } from './money';

const text = messages.receivablesAging;

/** The age groups of Umur Piutang and Umur Utang, youngest first. */
export const ageGroups: readonly {
  key: keyof Omit<AgingAmounts, 'total'>;
  bucket: AgingInvoice['bucket'];
  title: string;
}[] = [
  { key: 'current', bucket: 'CURRENT', title: text.current },
  { key: 'days_1_30', bucket: 'DAYS_1_30', title: text.days1To30 },
  { key: 'days_31_60', bucket: 'DAYS_31_60', title: text.days31To60 },
  { key: 'days_61_90', bucket: 'DAYS_61_90', title: text.days61To90 },
  { key: 'over_90', bucket: 'OVER_90', title: text.over90 },
];

/** A Kredit Pelanggan as the deduction it is, a negative amount; null when there is none. */
export function creditDeduction(credit: string | undefined): string | null {
  return credit === undefined || credit === '0' ? null : subtractAmounts('0', credit);
}
