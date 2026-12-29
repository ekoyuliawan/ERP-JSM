import { Pagination } from 'antd';
import type { ReactNode } from 'react';

import { useScreenShortcuts } from '../hooks/useScreenShortcuts';
import { messages } from '../lib/messages';
import { listShortcuts, selectingListShortcuts } from '../lib/shortcuts';
import { KeyHints } from './KeyHints';
import styles from './ListFoot.module.css';

interface ListFootProps {
  page: number;
  pageSize: number;
  total: number;
  /** Says how many there are, e.g. "67 Faktur Penjualan". */
  totalText: (total: number) => string;
  onPage: (page: number) => void;
  /** What a list adds up over every page, which then stands for `totalText`. */
  totals?: ListTotals | undefined;
  /** False where no row can be opened, so the keys that move among them say nothing. */
  keys?: boolean;
  /** The width of the column of checkboxes before the Kode, in a list whose rows can be chosen. */
  checkWidth?: number | undefined;
}

export interface ListTotals {
  /** Such as "59 faktur diposting". */
  counted: string;
  /**
   * The sums under their columns, from the first summed column to the last one, in the order of the
   * columns. One without an amount only keeps the room of its column.
   */
  figures: { label: string; amount: ReactNode; width: number }[];
  /** The width of the Kode column, under which "Total" stands. */
  codeWidth: number;
  /** What a cell of the table keeps at its sides. */
  cellPadding: number;
  /** The width of the rows' scroll bar, which the sums leave free to stand under their columns. */
  scrollbar: number;
}

/** Under the rows of a list: which of all its documents they are, the pages, and the keys. */
export function ListFoot({
  page,
  pageSize,
  total,
  totalText,
  onPage,
  totals,
  keys = true,
  checkWidth,
}: ListFootProps) {
  const shortcuts = checkWidth === undefined ? listShortcuts : selectingListShortcuts;
  useScreenShortcuts(keys ? shortcuts.list : undefined);
  const first = (page - 1) * pageSize + 1;
  const rows = messages.documentList.rowsOf(first, Math.min(page * pageSize, total));
  return (
    <div
      className={`${styles.foot ?? ''} ${totals === undefined ? '' : (styles.summed ?? '')}`}
      {...(totals !== undefined && { style: { paddingInlineEnd: totals.scrollbar } })}
    >
      {totals !== undefined && (
        <>
          {/* Ends where the next column's words begin. */}
          <div
            className={`${styles.heading ?? ''} ${checkWidth === undefined ? '' : (styles.pastChecks ?? '')}`}
            style={
              checkWidth === undefined
                ? {
                    width: `calc(${String(totals.codeWidth + totals.cellPadding)}px - var(--ant-page-padding) - var(--ant-margin-lg))`,
                  }
                : {
                    // "Total" stands under the Kode, past the checkboxes.
                    marginInlineStart: `calc(${String(checkWidth + totals.cellPadding)}px - var(--ant-page-padding))`,
                    width: `calc(${String(totals.codeWidth)}px - var(--ant-margin-lg))`,
                  }
            }
          >
            {messages.documentList.totals}
          </div>
          <div className={styles.total}>{totals.counted}</div>
        </>
      )}
      <div className={styles.count}>
        {totals === undefined ? (
          <>
            {rows} <span className={styles.total}>{totalText(total)}</span>
          </>
        ) : (
          `${rows} ${messages.documentList.count(total)}`
        )}
      </div>
      <Pagination
        size="small"
        className={styles.pages ?? ''}
        current={page}
        pageSize={pageSize}
        total={total}
        showSizeChanger={false}
        onChange={onPage}
      />
      {keys && (
        <div className={styles.hints}>
          <KeyHints hints={shortcuts.hints} />
        </div>
      )}
      {totals !== undefined && (
        <div className={styles.figures}>
          {totals.figures.map(({ label, amount, width }, at) =>
            amount === undefined ? (
              <div key={label} aria-hidden className={styles.spacer} style={{ width }} />
            ) : (
              <div
                key={label}
                className={styles.figure}
                style={{
                  width,
                  paddingInlineStart: totals.cellPadding,
                  // The last keeps what the page keeps at its edge.
                  ...(at < totals.figures.length - 1 && { paddingInlineEnd: totals.cellPadding }),
                }}
              >
                <span className={styles.hidden}>{`${messages.documentList.totals} `}</span>
                {/* Seen where the sum does not stand under its column: a narrow window and paper. */}
                <span className={styles.name}>{`${label} `}</span>
                {amount}
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}
