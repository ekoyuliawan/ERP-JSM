import { Typography, theme } from 'antd';
import type { ReactNode } from 'react';

import { InDateWidth } from '../lib/dateIsian';
import styles from './HeaderFields.module.css';

/**
 * The fields of a form above its lines: beside each other, on as many lines as they need. A `short`
 * line holds few of them, so what ends a full one, such as Catatan, stands right after them.
 */
export function HeaderFields({ children, short }: { children: ReactNode; short?: boolean }) {
  return (
    <div className={styles.fields} data-header-fields data-short={short}>
      {children}
    </div>
  );
}

/** Two fields that stay together, such as a fee's Akun and its Nominal: never on two lines. */
export function HeaderPair({ children }: { children: ReactNode }) {
  return <div className={styles.pair}>{children}</div>;
}

/**
 * One of them, as wide as what it holds:
 * - name: who or what, or a sentence, which takes what the others leave.
 * - account: a choice of the User's own, such as an Akun.
 * - cashAccount: a Rekening Kas/Bank, wide enough for its name in capitals.
 * - tightCashAccount: one beside a Pelanggan over a line grid. Below 1366px it is no wider than an
 *   account, as the room would else come from the grid's rows (#806).
 * - number: a number or reference typed.
 * - billNumber: the number another party gave its bill, as long as 21 letters and digits.
 * - amount: 13 digits and the sen.
 * - code: a choice shown by a short name, such as a Kode Pajak.
 * - date: a date, which is also what it is when left out.
 * - range: two months in one box.
 * - party: a name on a form whose fields are many; it gives up width before the line breaks, which
 *   would cost the grid its rows.
 * - subject: what a document is billed for, a sentence as wide as it needs.
 * - read: a value that is only read, such as the Jatuh tempo its Termin gives.
 * - tick: a box with its words, never cut: it starts the next line where they do not fit.
 */
export function HeaderField({
  holds = 'date',
  children,
}: {
  holds?:
    | 'name'
    | 'account'
    | 'cashAccount'
    | 'tightCashAccount'
    | 'number'
    | 'billNumber'
    | 'amount'
    | 'code'
    | 'date'
    | 'range'
    | 'read'
    | 'tick'
    | 'party'
    | 'subject';
  children: ReactNode;
}) {
  return (
    <div className={styles.field} data-holds={holds}>
      <InDateWidth value={holds === 'date'}>{children}</InDateWidth>
    </div>
  );
}

/** What goes with the fields above the lines, under them: a sentence, or the button that fills them. */
export function HeaderNote({ children }: { children: ReactNode }) {
  return (
    <div className={styles.note} data-header-note>
      {children}
    </div>
  );
}

/** Fields of a form that stand apart under a name of their own, such as a transfer's fee. */
export function FormSection({
  title,
  help,
  children,
}: {
  title: string;
  help: string;
  children: ReactNode;
}) {
  const { token } = theme.useToken();
  return (
    <section className={styles.section}>
      <Typography.Title level={2} style={{ fontSize: token.fontSizeHeading5 }}>
        {title}
      </Typography.Title>
      <Typography.Paragraph type="secondary">{help}</Typography.Paragraph>
      {children}
    </section>
  );
}
