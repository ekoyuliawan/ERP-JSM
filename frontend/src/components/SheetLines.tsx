import { Table, type TableProps } from 'antd';

import { useStickyOffset } from '../hooks/useStickyHead';
import styles from './SheetLines.module.css';

/**
 * A document's lines on its sheet: ruled above and below their column heads, which stay under the
 * page's head however many lines there are.
 */
export function SheetLines<Row extends object>({
  rowKey,
  columns,
  dataSource,
}: Pick<TableProps<Row>, 'rowKey' | 'columns' | 'dataSource'>) {
  const offsetHeader = useStickyOffset();
  return (
    <Table<Row>
      // AntD takes each of these only when it has one.
      {...(rowKey !== undefined && { rowKey })}
      {...(columns !== undefined && { columns })}
      {...(dataSource !== undefined && { dataSource })}
      size="small"
      pagination={false}
      scroll={{ x: true }}
      sticky={{ offsetHeader }}
      className={styles.lines ?? ''}
      classNames={{ header: { cell: styles.headCell ?? '' }, body: { cell: styles.cell ?? '' } }}
    />
  );
}
