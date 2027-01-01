import { Skeleton } from 'antd';

import styles from './LoadOutline.module.css';

/** What stands for a page's content, other than a table, while it first loads. */
export function ContentOutline() {
  return (
    <div aria-busy="true">
      <Skeleton active />
    </div>
  );
}

/** Bars where a table's rows are about to be, as far apart as they are. */
export function OutlineRows() {
  return (
    <div aria-busy="true">
      {Array.from({ length: 12 }, (_, row) => (
        <div key={row} className={styles.outline}>
          <Skeleton.Input active block size="small" />
          <Skeleton.Input active block size="small" />
          <Skeleton.Input active block size="small" />
        </div>
      ))}
    </div>
  );
}

/**
 * What a table is given of its rows, and what it says when it has none. Before the first rows
 * arrive they stand in outline under its column heads, which a report keeps out of sight until then
 * (ReportSheet.module.css); loading again over rows keeps AntD's spinner.
 */
export function tableContent<Row>(
  { dataSource, loading }: { dataSource: Row[] | undefined; loading: boolean },
  emptyText?: React.ReactNode,
) {
  const first = loading && dataSource === undefined;
  return {
    dataSource: first ? [] : dataSource,
    loading: !first && loading,
    locale: { emptyText: first ? <OutlineRows /> : emptyText },
  };
}
