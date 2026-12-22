import type { ReceivableMismatch } from './api/client';
import { formatDate } from './dates';
import { messages } from './messages';
import { formatStatementAmount } from './money';

/** What differs between the receivables of the Customers and Piutang Usaha, as the User reads it. */
export function receivableMismatchMessage({
  receivables,
  ledger,
  as_of,
  currency,
}: ReceivableMismatch): string {
  // As the Neraca writes them: a credit balance in parentheses.
  const amount = (value: string) => formatStatementAmount(value, currency.minor_unit);
  return messages.reports.receivableMismatch(
    amount(receivables),
    amount(ledger),
    formatDate(as_of),
  );
}
