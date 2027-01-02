import { Table, type TableProps } from 'antd';
import { useContext } from 'react';

import { useStickyTable } from '../hooks/usePrinting';
import { useScrollRegion } from '../hooks/useScrollRegion';
import { CutText } from './CutText';
import { tableContent } from './LoadOutline';
import { NoData } from './Page';
import { nameClass, pageTableLook, shortNameClass, shortSheetNameClass } from './pageTable';
import { ReportSheetContext } from './reportSheetContext';

/**
 * The name of an Account or a Pelanggan, or a description, in a report's table. In a ReportSheet it
 * is one line, whole on hover and on focus.
 */
export function ReportName({
  short = false,
  whole,
  more,
  children,
}: {
  short?: boolean;
  /** The whole of it in words, where `children` is more than a text. */
  whole?: string;
  /** The row says less than `whole`, which is then shown also while nothing is cut. */
  more?: boolean;
  children: React.ReactNode;
}) {
  const inSheet = useContext(ReportSheetContext);
  if (!inSheet) {
    return <div className={short ? `${nameClass} ${shortNameClass}` : nameClass}>{children}</div>;
  }
  const words = whole ?? (typeof children === 'string' ? children : undefined);
  return (
    <div className={short ? shortSheetNameClass : nameClass}>
      {words === undefined ? (
        children
      ) : (
        <CutText whole={words} {...(more && { more })}>
          {children}
        </CutText>
      )}
    </div>
  );
}

export interface ReportTableProps<Row> extends Pick<
  TableProps<Row>,
  'rowKey' | 'columns' | 'pagination' | 'summary' | 'rowClassName'
> {
  /** Undefined while there is no report to show. */
  dataSource: Row[] | undefined;
  loading: boolean;
  /** What is said of a report with no rows. */
  emptyText?: string;
  /** Names, to the keyboard, the box the table scrolls sideways in. */
  label: string;
  /** On paper: nothing scrolls or stays, and the table keeps the ruling of the document. */
  printed?: boolean | undefined;
  /** The ruling and density of the printed document. */
  paper?: Pick<TableProps<Row>, 'bordered' | 'size'>;
}

/**
 * The table of a report. On screen it runs across the sheet with column heads that stay at the top
 * of the window, and columns that do not fit scroll, also by keyboard.
 */
export function ReportTable<Row extends object>({
  label,
  printed = false,
  paper,
  rowClassName,
  pagination = false,
  dataSource,
  loading,
  emptyText,
  ...props
}: ReportTableProps<Row>) {
  const scrollRegion = useScrollRegion(label);
  // A ReportSheet scrolls the table and keeps its heads and its foot, which the table then does not.
  const inSheet = useContext(ReportSheetContext);
  const stickyTable = useStickyTable(true, !inSheet);
  return (
    <div ref={printed || inSheet ? undefined : scrollRegion}>
      <Table<Row>
        {...props}
        {...tableContent(
          { dataSource, loading },
          // On paper the words stand alone.
          printed || emptyText === undefined ? emptyText : <NoData>{emptyText}</NoData>,
        )}
        pagination={pagination}
        scroll={printed ? {} : stickyTable.scroll}
        sticky={!printed && stickyTable.sticky}
        // AntD takes each of these only when it has one.
        {...(printed && paper)}
        {...(!printed && pageTableLook)}
        {...(!printed && rowClassName !== undefined && { rowClassName })}
      />
    </div>
  );
}
