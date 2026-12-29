import { Pagination } from 'antd';

import { useScreenShortcuts } from '../hooks/useScreenShortcuts';
import { messages } from '../lib/messages';
import { listShortcuts } from '../lib/shortcuts';
import { KeyHints } from './KeyHints';
import styles from './ListFoot.module.css';

interface ListFootProps {
  page: number;
  pageSize: number;
  total: number;
  /** Says how many there are, e.g. "67 Faktur Penjualan". */
  totalText: (total: number) => string;
  onPage: (page: number) => void;
  /** False where no row can be opened, so the keys that move among them say nothing. */
  keys?: boolean;
}

/** Under the rows of a list: which of all its documents they are, the pages, and the keys. */
export function ListFoot({ page, pageSize, total, totalText, onPage, keys = true }: ListFootProps) {
  useScreenShortcuts(keys ? listShortcuts.list : undefined);
  const first = (page - 1) * pageSize + 1;
  return (
    <div className={styles.foot}>
      <div className={styles.count}>
        {messages.documentList.rowsOf(first, Math.min(page * pageSize, total))}{' '}
        <span className={styles.total}>{totalText(total)}</span>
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
          <KeyHints hints={listShortcuts.hints} />
        </div>
      )}
    </div>
  );
}
