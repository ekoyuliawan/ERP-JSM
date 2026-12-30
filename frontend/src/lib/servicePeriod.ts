import type { SalesInvoice } from './api/client';
import { monthSpan } from './months';

/** The Periode jasa of an invoice as a bill writes it, or undefined without one. */
export function servicePeriodText({
  service_period_from: from,
  service_period_to: to,
}: Pick<SalesInvoice, 'service_period_from' | 'service_period_to'>): string | undefined {
  return from === undefined || to === undefined ? undefined : monthSpan(from, to);
}
