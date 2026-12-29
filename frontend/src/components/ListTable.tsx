import { ArrowDownIcon } from '@phosphor-icons/react/dist/csr/ArrowDown';
import { ArrowUpIcon } from '@phosphor-icons/react/dist/csr/ArrowUp';
import { CaretUpDownIcon } from '@phosphor-icons/react/dist/csr/CaretUpDown';
import { Link, useNavigate } from '@tanstack/react-router';
import { ConfigProvider, Skeleton, Table, type TableColumnsType, type TableColumnType } from 'antd';
import { type MouseEvent, type ReactNode, type Ref, useMemo } from 'react';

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
  /** How the server sorts the rows, in a list it sorts: a `sortKey`, with "-" for downwards. */
  sort?: ListSort | undefined;
  /** The ref of the box the rows scroll in. */
  boxRef?: Ref<HTMLDivElement>;
}

export interface ListSort {
  value: string;
  onChange: (value: string) => void;
}

/** The heading's mark: which way a column sorts, or that it can. */
function SortMark({ order }: { order: 'ascend' | 'descend' | null | undefined }) {
  const Icon =
    order === 'ascend' ? ArrowUpIcon : order === 'descend' ? ArrowDownIcon : CaretUpDownIcon;
  // As tall as the heading's letters, which keeps a date column as narrow as without it.
  return (
    <Icon aria-hidden size="1em" className={styles.sortMark ?? ''} data-sorting={order ?? ''} />
  );
}

/** What a column of a sorted list adds to its heading. */
function sorting<Row>(
  { sortKey, sortsDownFirst }: ListColumn<Row>,
  sort: ListSort | undefined,
): TableColumnType<Row> {
  if (sort === undefined || sortKey === undefined) {
    return {};
  }
  return {
    sorter: true,
    sortOrder: sort.value === sortKey ? 'ascend' : sort.value === `-${sortKey}` ? 'descend' : null,
    // Never back to unsorted: a second press turns it round.
    sortDirections:
      sortsDownFirst === true ? ['descend', 'ascend', 'descend'] : ['ascend', 'descend', 'ascend'],
    sortIcon: ({ sortOrder }) => <SortMark order={sortOrder} />,
    showSorterTooltip: false,
  };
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
  sort,
  boxRef,
}: ListTableProps<Row>) {
  const widths = useListWidths();
  const compact = useCompactRowsTheme();
  const navigate = useNavigate();
  const popupWasOpen = usePopupAtPointerDown();
  const { stop, ...stops } = useRowStops((rows ?? []).map(({ id }) => id));

  // Moving the focus changes only which link is the stop, so the table is not drawn again.
  const table = useMemo(() => {
    const shown: TableColumnsType<Row> = columns.map((column) => {
      const { key, title, width, align, render } = column;
      return {
        key,
        title,
        ...(align !== undefined && { align }),
        // A name takes what the others leave.
        ...(width !== 'name' && { width: widths[width] }),
        ...sorting(column, sort),
        render: (_: unknown, row: Row) => render(row),
      };
    });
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
        onChange={(_pages, _filters, sorter, { action }) => {
          const chosen = Array.isArray(sorter) ? sorter[0] : sorter;
          const sortKey = columns.find(({ key }) => key === chosen?.columnKey)?.sortKey;
          if (action === 'sort' && sortKey !== undefined && sort !== undefined) {
            sort.onChange(chosen?.order === 'descend' ? `-${sortKey}` : sortKey);
          }
        }}
      />
    );
  }, [columns, detail, label, loading, muted, navigate, popupWasOpen, rows, sort, widths]);

  return (
    <WorkScroller boxRef={boxRef} {...stops}>
      <ConfigProvider theme={rowHeight === 'compact' ? compact : {}}>
        <RowStopContext value={stop}>{table}</RowStopContext>
      </ConfigProvider>
    </WorkScroller>
  );
}

/** The one box of a page as tall as the window that scrolls. */
function WorkScroller({
  children,
  boxRef,
  ...stops
}: Omit<ReturnType<typeof useRowStops>, 'stop'> & {
  children: ReactNode;
  boxRef: Ref<HTMLDivElement> | undefined;
}) {
  return (
    <div
      ref={boxRef}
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
