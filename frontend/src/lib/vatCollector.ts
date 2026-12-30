import type { VATCollector } from './api/client';
import { compareAmounts, formatAmount, isPositive } from './money';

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

/**
 * What the Uang Muka deducted decide about PPN dipungut Pelanggan, being one transaction with the
 * invoice (spec #547): the choice of those that bear PPN when they agree. A deposit without PPN
 * holds null.
 */
export function depositsCollected(
  deposits: readonly { ppn_collected_by_customer: boolean | null }[],
): boolean | undefined {
  const [first, ...others] = deposits.flatMap(({ ppn_collected_by_customer: byCustomer }) =>
    byCustomer === null ? [] : [byCustomer],
  );
  return others.every((other) => other === first) ? first : undefined;
}

/** Whether a deducted Uang Muka pays its PPN by the other one than `collected` says of the invoice. */
export function collectedDiffers(
  { ppn_collected_by_customer: byCustomer }: { ppn_collected_by_customer: boolean | null },
  collected: boolean,
): boolean {
  return byCustomer !== null && byCustomer !== collected;
}

/**
 * What PPN dipungut Pelanggan is filled with until the User chooses: what `decided` it, else the
 * limit of `collector`.
 */
export function filledVatCollected(
  collector: VATCollector,
  figures: { subtotal: string; total: string; totalPpn: string },
  decided?: boolean,
): boolean {
  return isPositive(figures.totalPpn) && (decided ?? isOverCollectorLimit(collector, figures));
}

/** PPN dipungut Pelanggan as a form previews it, `choice` being null while the User has not chosen. */
export function previewCollected(
  collector: VATCollector,
  figures: { subtotal: string; total: string; totalPpn: string },
  choice: boolean | null,
  decided?: boolean,
) {
  const hasPpn = isPositive(figures.totalPpn);
  const filled = filledVatCollected(collector, figures, decided);
  return { collector, hasPpn, filled, collected: hasPpn && (choice ?? filled), decided };
}

export type CollectedPreview = ReturnType<typeof previewCollected>;

/**
 * What a form says of PPN dipungut Pelanggan before Ajukan: yes for a Pelanggan who collects none is
 * refused, and a choice other than the limit's is only pointed out. A choice the deducted Uang Muka
 * decide is held to them instead.
 */
export function collectedStanding(
  { collector, collected, filled, decided }: CollectedPreview,
  text: {
    collectedNotCollector: string;
    governmentLimit: (amount: string) => string;
    otherCollectorLimit: (amount: string) => string;
  },
): { blocks: boolean; notes: string[] } {
  const blocks = collected && collector === 'NONE';
  const notes = blocks ? [text.collectedNotCollector] : [];
  if (collector !== 'NONE' && collected !== filled && decided === undefined) {
    const limit = formatAmount(vatCollectorLimits[collector].amount, 0);
    notes.push(
      (collector === 'GOVERNMENT' ? text.governmentLimit : text.otherCollectorLimit)(limit),
    );
  }
  return { blocks, notes };
}
