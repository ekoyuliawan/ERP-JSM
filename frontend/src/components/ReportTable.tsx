import { Table, type TableProps } from 'antd';

import { useScrollRegion } from '../hooks/useScrollRegion';
import { nameClass, pageTableLook, shortNameClass } from './pageTable';

/** The name of an Account or a Pelanggan, or a description, in a report's table. */
export function ReportName({
  short = false,
  children,
}: {
  short?: boolean;
  children: React.ReactNode;
}) {
  return <div className={short ? `${nameClass} ${shortNameClass}` : nameClass}>{children}</div>;
}

export interface ReportTableProps<Row> extends Pick<
  TableProps<Row>,
  | 'rowKey'
  | 'columns'
  | 'dataSource'
  | 'loading'
  | 'locale'
  | 'pagination'
  | 'summary'
  | 'rowClassName'
> {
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
  ...props
}: ReportTableProps<Row>) {
  const scrollRegion = useScrollRegion(label);
  return (
    <div ref={printed ? undefined : scrollRegion}>
      <Table<Row>
        {...props}
        pagination={pagination}
        scroll={printed ? {} : { x: true }}
        sticky={!printed}
        // AntD takes each of these only when it has one.
        {...(printed && paper)}
        {...(!printed && pageTableLook)}
        {...(!printed && rowClassName !== undefined && { rowClassName })}
      />
    </div>
  );
}
