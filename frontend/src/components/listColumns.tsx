import type { DocumentStatus } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { Amount } from './Amount';
import styles from './listColumns.module.css';

// The columns of a list that hold words of the User's own: a long one turns to a second line
// instead of widening the table.

/** A name or description, or nothing when the row has none. */
export function textColumn<Row>(key: string, title: string, of: (row: Row) => string | undefined) {
  return {
    title,
    key,
    render: (_: unknown, row: Row) => <span className={styles.text}>{of(row)}</span>,
  };
}

/** A record named by its code and name, such as a Pelanggan or a Rekening Kas/Bank. */
export function refColumn<Row>(
  key: string,
  title: string,
  of: (row: Row) => { code: string; name: string },
) {
  return textColumn<Row>(key, title, (row) => {
    const { code, name } = of(row);
    return messages.documentForm.refLabel(code, name);
  });
}

/** An amount of a Source Document's list; a Dibatalkan document's is struck through. */
export function amountColumn<
  Row extends { status: DocumentStatus; currency: { minor_unit: number } },
>(key: string, title: string, of: (row: Row) => string) {
  return {
    title,
    key,
    align: 'right' as const,
    render: (_: unknown, row: Row) => (
      <Amount
        shown={formatAmount(of(row), row.currency.minor_unit)}
        struck={row.status === 'VOIDED'}
      />
    ),
  };
}
