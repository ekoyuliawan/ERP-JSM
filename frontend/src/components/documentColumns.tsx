import { Typography } from 'antd';
import type { ReactNode } from 'react';

import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import type { ListColumnWidth } from '../theme';
import { Amount } from './Amount';
import { CutText } from './CutText';
import styles from './documentColumns.module.css';

/** A column of a list of documents, whose rows are one line of text each. */
export interface ListColumn<Row> {
  key: string;
  title: string;
  /** `name` also takes what the others leave. */
  width: ListColumnWidth;
  /** In pixels, where its words need more than its kind, such as a long number. */
  least?: number;
  align?: 'right';
  /** What a row is known by, which cannot be hidden: its party and its Total. */
  always?: true;
  /**
   * A party whose name of 25 letters the columns that yield give way for, below 1366px. From
   * there the list has room for it without hiding any (#765).
   */
  keepsName?: true;
  /** Left out where the window has no room for it, the lowest first. */
  yields?: number;
  /** Its heading takes two lines, so that a column of short words stays narrow (foldedTitle). */
  folds?: true;
  /**
   * Stays at the end of a table wider than its page. Only for what can be done to a row: paper
   * leaves such a column out.
   */
  fixed?: 'end';
  /** What the server sorts by for this column, in a list it sorts; absent for a column it cannot. */
  sortKey?: string;
  /** The first press sorts it downwards, such as a date or an amount. */
  sortsDownFirst?: true;
  render: (row: Row) => ReactNode;
  /**
   * The words a cell draws, of a column as wide as what the page holds: an amount, and a name or a
   * number of the User's own. Without it a column keeps its width.
   */
  words?: (row: Row) => string;
  /** How heavy they are drawn, where heavier than the rest: as what opens a row is `strong`. */
  weight?: 'medium' | 'strong';
  /** They are drawn a size smaller. */
  small?: true;
  /** An icon stands before them, as before a status. */
  mark?: true;
  /**
   * Gives up room it does not use while a name or a number of the User's own is short of it: down
   * to what its words and heading need.
   */
  lends?: true;
  /** In pixels, what the page's words need of the room (useFittedColumns). */
  fitted?: number;
  /** Takes what the others leave, so the table is given no width for it. */
  absorbs?: true;
  /** The amount an amount column shows, which the chosen rows are added up by. */
  amountOf?: (row: Row) => string;
}

/** How wide a column is, or at least is for a `name`. */
export function columnWidth(
  widths: Record<ListColumnWidth, number>,
  { width, least = 0, fitted }: { width: ListColumnWidth; least?: number; fitted?: number },
): number {
  return fitted ?? Math.max(widths[width], least);
}

/** A heading with its lines broken at the spaces it may break at: the last two words hold on. */
export const foldedTitle = (title: string) =>
  title.split(' ').length > 2 ? title.replace(/ (\S+)$/, '\u00a0$1') : title;

type ColumnOptions = Pick<
  ListColumn<never>,
  'always' | 'keepsName' | 'least' | 'yields' | 'folds' | 'sortKey' | 'sortsDownFirst'
>;

/** Where a row has nothing to say, such as the Sisa of a Draf. */
/** A number longer than this may break on paper, or it leaves the names no room. */
const unbrokenMost = 35;

export const nothing = (
  <Typography.Text type="secondary" aria-hidden>
    –
  </Typography.Text>
);

/** A name or description of the User's own, cut short where it does not fit. */
export function nameColumn<Row>(
  key: string,
  title: string,
  of: (row: Row) => string | undefined,
  {
    whole,
    isNumber = false,
    ...options
  }: ColumnOptions & {
    /** The number of a document, which paper does not break in two. */
    isNumber?: boolean;
    width?: ListColumnWidth;
    /** What the pointer is shown, where it says more than the row does. */
    whole?: (row: Row) => string;
  } = {},
): ListColumn<Row> {
  return {
    key,
    title,
    width: 'name',
    ...options,
    words: (row) => of(row) ?? '',
    render: (row) => {
      const name = of(row) ?? '';
      if (name === '') {
        return nothing;
      }
      if (isNumber && name.length <= unbrokenMost) {
        return (
          <span className={styles.number}>
            <CutText whole={name} />
          </span>
        );
      }
      return whole === undefined ? (
        <CutText whole={name} />
      ) : (
        <CutText whole={whole(row)} more>
          {name}
        </CutText>
      );
    },
  };
}

/** A record such as a Pelanggan or a Rekening Kas/Bank, by its name; its code is in the whole. */
export function refColumn<Row>(
  key: string,
  title: string,
  of: (row: Row) => { code: string; name: string },
  { readsCode = false, ...options }: ColumnOptions & { readsCode?: boolean } = {},
): ListColumn<Row> {
  return {
    key,
    title,
    width: 'name',
    ...options,
    words: (row) => of(row).name,
    render: (row) => {
      const { code, name } = of(row);
      return (
        // `readsCode`: the code is read out and printed with the name too (#751).
        <CutText whole={messages.documentForm.refLabel(code, name)} more={readsCode}>
          {name}
        </CutText>
      );
    },
  };
}

export function dateColumn<Row>(
  key: string,
  title: string,
  of: (row: Row) => string | undefined,
  options: ColumnOptions = {},
): ListColumn<Row> {
  return {
    key,
    title,
    // As wide as its heading needs, such as "Tanggal pembukuan".
    width:
      title.length <= 14 ? 'date' : options.sortKey === undefined ? 'longDate' : 'sortedLongDate',
    words: (row) => {
      const date = of(row);
      return date === undefined ? '' : formatDate(date);
    },
    lends: true,
    ...options,
    render: (row) => {
      const date = of(row);
      return date === undefined ? nothing : formatDate(date);
    },
  };
}

/** An amount of a document's list; a Dibatalkan document's is struck through. */
export function amountColumn<Row extends { status: string; currency: { minor_unit: number } }>(
  key: string,
  title: string,
  of: (row: Row) => string,
  options: ColumnOptions = { always: true },
): ListColumn<Row> {
  return {
    key,
    title,
    width: 'amount',
    align: 'right',
    amountOf: of,
    words: (row) => formatAmount(of(row), row.currency.minor_unit),
    ...options,
    render: (row) => (
      <Amount
        shown={formatAmount(of(row), row.currency.minor_unit)}
        // A Source Document is voided, a Tanda Terima cancelled: both read Dibatalkan.
        struck={row.status === 'VOIDED' || row.status === 'CANCELLED'}
      />
    ),
  };
}

/** The Sisa of a list: what is left of a posted document, and nothing for any other. */
export const outstandingColumn: ListColumn<{
  outstanding?: string | undefined;
  currency: { minor_unit: number };
}> = {
  key: 'outstanding',
  sortKey: 'outstanding',
  sortsDownFirst: true,
  title: messages.settlement.outstandingColumn,
  width: 'amount',
  align: 'right',
  words: (row) =>
    row.outstanding === undefined ? '' : formatAmount(row.outstanding, row.currency.minor_unit),
  render: (row) =>
    row.outstanding === undefined ? (
      nothing
    ) : (
      <Amount shown={formatAmount(row.outstanding, row.currency.minor_unit)} />
    ),
};

/** The Faktur Pajak column: its number, or that a posted document with PPN still waits for it. */
export function taxInvoiceColumn(text: {
  taxInvoiceColumn: string;
  taxInvoiceMissing: string;
}): ListColumn<{ tax_invoice_number?: string | undefined; awaiting_tax_invoice: boolean }> {
  return {
    key: 'tax-invoice',
    title: text.taxInvoiceColumn,
    width: 'taxInvoice',
    yields: 1,
    words: (row) =>
      row.awaiting_tax_invoice ? text.taxInvoiceMissing : (row.tax_invoice_number ?? ''),
    small: true,
    lends: true,
    render: (row) =>
      row.awaiting_tax_invoice ? (
        <Typography.Text type="warning" className={styles.long ?? ''}>
          {text.taxInvoiceMissing}
        </Typography.Text>
      ) : row.tax_invoice_number === undefined ? (
        nothing
      ) : (
        <span className={styles.long}>{row.tax_invoice_number}</span>
      ),
  };
}

/** How many faktur a Saldo Awal holds. */
export function countColumn<Row>(
  key: string,
  title: string,
  of: (row: Row) => number,
): ListColumn<Row> {
  return { key, title, width: 'count', align: 'right', render: of };
}

/** How long past its due date a document with a Sisa is, shown in the queue of the overdue. */
export const overdueColumn: ListColumn<{ days_overdue?: number | undefined }> = {
  key: 'days-overdue',
  title: messages.documentList.overdueColumn,
  width: 'days',
  align: 'right',
  render: ({ days_overdue: days }) =>
    days === undefined ? (
      nothing
    ) : (
      <Typography.Text type="danger">{messages.documentList.days(days)}</Typography.Text>
    ),
};
