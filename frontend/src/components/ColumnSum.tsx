import type { Currency } from '../lib/api/client';
import { formatAmount } from '../lib/money';
import { ReadValue } from './ReadValue';

/** The sum under a column of a grid, named for who does not see which column it stands in. */
export function ColumnSum({
  label,
  amount,
  currency,
}: {
  label: string;
  amount: string;
  currency: Currency;
}) {
  return <ReadValue aria-label={label}>{formatAmount(amount, currency.minor_unit)}</ReadValue>;
}
