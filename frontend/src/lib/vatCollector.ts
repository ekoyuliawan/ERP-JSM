import type { VATCollector } from './api/client';
import { compareAmounts } from './money';

/**
 * Above which a VAT Collector pays the PPN of a bill itself; at it or below, JSM collects it as
 * from anyone else. The server does not use them: the User decides on each invoice, and this only
 * fills the choice in.
 */
export const vatCollectorLimits = {
  // PMK 59/PMK.03/2022 Pasal 18 ayat (1) huruf a: the payment without its PPN.
  GOVERNMENT: { amount: '2000000', of: 'subtotal' },
  // PMK 81 Tahun 2024 Pasal 294 ayat (1): the payment with its PPN.
  OTHER: { amount: '10000000', of: 'total' },
} as const;

/** Whether an invoice of these figures, before any Uang Muka, is above the limit of `collector`. */
export function isOverCollectorLimit(
  collector: VATCollector | undefined,
  figures: { subtotal: string; total: string },
): boolean {
  if (collector === undefined || collector === 'NONE') {
    return false;
  }
  const { amount, of } = vatCollectorLimits[collector];
  return compareAmounts(figures[of], amount) > 0;
}

/** The transaction code of the Faktur Pajak of an invoice whose PPN `collector` pays itself. */
export function fakturPajakCode(collector: VATCollector): '02' | '03' | undefined {
  return collector === 'GOVERNMENT' ? '02' : collector === 'OTHER' ? '03' : undefined;
}
