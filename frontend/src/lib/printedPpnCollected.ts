import type { VATCollector } from './api/client';
import { messages } from './messages';
import { isPositive } from './money';
import { fakturPajakCode } from './vatCollector';

/**
 * The row of printed totals taking off the PPN the Pelanggan pays to the state itself, which is why
 * what follows is less than the Total; no row when none is collected.
 */
export function ppnCollectedRows({
  vat_collector: collector,
  ppn_collected: amount,
}: {
  vat_collector: VATCollector;
  ppn_collected: string;
}): { label: string; amount: string }[] {
  const code = fakturPajakCode(collector);
  return code !== undefined && isPositive(amount)
    ? [{ label: messages.salesInvoicePrint.ppnCollected(code), amount }]
    : [];
}
