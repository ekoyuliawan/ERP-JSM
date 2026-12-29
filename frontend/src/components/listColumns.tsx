import styles from './listColumns.module.css';
import { codeClass } from './pageTable';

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

/** The Kode that names a record, heavier than the words beside it. */
export function codeColumn(title: string) {
  return {
    title,
    key: 'code',
    render: (_: unknown, row: { code?: string }) => (
      <span className={`${codeClass} ${styles.text ?? ''}`}>{row.code}</span>
    ),
  };
}
