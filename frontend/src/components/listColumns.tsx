import { messages } from '../lib/messages';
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
