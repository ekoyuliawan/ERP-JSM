import type { LastPrice } from './api/client';

/** The price an Item was last billed at in `unit`, the unit a new line of it sells in. */
export function lastPriceOf(
  prices: readonly LastPrice[],
  itemId: string,
  unit: string,
): LastPrice | undefined {
  return prices.find((price) => price.item_id === itemId && price.unit === unit);
}
