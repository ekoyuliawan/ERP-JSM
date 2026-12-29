import { Link, useNavigate } from '@tanstack/react-router';
import { ConfigProvider, Skeleton, Table, type TableColumnsType } from 'antd';
import { type MouseEvent, type ReactNode, useMemo } from 'react';

import { useCompactRowsTheme, useListWidths } from '../hooks/useContentTheme';
import { usePopupAtPointerDown } from '../hooks/usePopupAtPointerDown';
import { RowStopContext, useRowStop, useRowStops } from '../hooks/useRowStops';
import type { RowHeight } from '../lib/listView';
import { workScrollerId } from '../lib/pageScroller';
import type { Destination } from '../lib/sourceDocuments';
import styles from './ListTable.module.css';
import type { ListColumn } from './documentColumns';
import { codeClass, mutedRowClass } from './pageTable';

interface ListTableProps<Row extends { id: string }> {
  /** Named after its list, for screen readers. */
  label: string;
  /** Undefined until the first rows arrive, whose outline is shown meanwhile. */
  rows: Row[] | undefined;
  loading: boolean;
  /** Those shown, the Kode first. */
  columns: readonly ListColumn<Row>[];
  rowHeight: RowHeight;
  /** The page of a row's own document. */
  detail: (row: Row) => Destination;
  /** A row that no longer counts, such as a Dibatalkan document. */
  muted: (row: Row) => boolean;
}

/** The Kode of a row, a link to its document and the row's one stop of the Tab key. */
export function RowLink({ id, to, children }: { id: string; to: Destination; children: string }) {
  return (
    <Link {...to} {...useRowStop(id)} className={codeClass}>
      {children}
    </Link>
  );
}

type RowClick = Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'target'>;

/**
 * Whether a click on a row asks to open its document: not one the link or control under it
 * answers, one asking for another tab, or the end of dragging over text to copy it.
 */
function opensRow(event: RowClick): boolean {
  return (
    !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) &&
    !(
      event.target instanceof Element && event.target.closest('a, button, input, label') !== null
    ) &&
    (window.getSelection()?.isCollapsed ?? true)
  );
}

/**
 * The rows of a list, one line of text each, which scroll by themselves under their column heads.
 * The whole table is one stop of the Tab key: the arrows move from row to row and Enter opens one.
 */
export function ListTable<Row extends { id: string }>({
  label,
  rows,
  loading,
  columns,
  rowHeight,
  detail,
  muted,
}: ListTableProps<Row>) {
  const widths = useListWidths();
  const compact = useCompactRowsTheme();
  const navigate = useNavigate();
  const popupWasOpen = usePopupAtPointerDown();
  const { stop, ...stops } = useRowStops((rows ?? []).map(({ id }) => id));

  // Moving the focus changes only which link is the stop, so the table is not drawn again.
  const table = useMemo(() => {
    const shown: TableColumnsType<Row> = columns.map(({ key, title, width, align, render }) => ({
      key,
      title,
      ...(align !== undefined && { align }),
      // A name takes what the others leave.
      ...(width !== 'name' && { width: widths[width] }),
      render: (_: unknown, row: Row) => render(row),
    }));
    return (
      <Table<Row>
        aria-label={label}
        dataSource={rows ?? []}
        loading={rows !== undefined && loading}
        locale={{ emptyText: <OutlineRows /> }}
        rowKey="id"
        columns={shown}
        tableLayout="fixed"
        scroll={{ x: columns.reduce((sum, { width }) => sum + widths[width], 0) }}
        className={styles.table ?? ''}
        rowClassName={(row) => (muted(row) ? mutedRowClass : '')}
        onRow={(row) => ({
          onClick: (event) => {
            if (!popupWasOpen.current && opensRow(event)) {
              void navigate(detail(row));
            }
          },
        })}
        pagination={false}
      />
    );
  }, [columns, detail, label, loading, muted, navigate, popupWasOpen, rows, widths]);

  return (
    <WorkScroller {...stops}>
      <ConfigProvider theme={rowHeight === 'compact' ? compact : {}}>
        <RowStopContext value={stop}>{table}</RowStopContext>
      </ConfigProvider>
    </WorkScroller>
  );
}

/** The one box of a page as tall as the window that scrolls. */
function WorkScroller({
  children,
  ...stops
}: Omit<ReturnType<typeof useRowStops>, 'stop'> & { children: ReactNode }) {
  return (
    <div
      id={workScrollerId}
      data-scroll-restoration-id={workScrollerId}
      tabIndex={-1}
      className={styles.scroller}
      {...stops}
    >
      {children}
    </div>
  );
}

/** Bars where the rows are about to be, as far apart as they are. */
function OutlineRows() {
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
