import { Link, useNavigate } from '@tanstack/react-router';
import { ConfigProvider, Skeleton, Table, type TableColumnsType } from 'antd';
import { type MouseEvent, type ReactNode, useCallback, useMemo } from 'react';

import { useCompactRowsTheme, useListWidths } from '../hooks/useContentTheme';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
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
  /** The page of a row's own record. */
  detail?: ((row: Row) => Destination) | undefined;
  /** What opening a row does where it has no page, told the button that stands for the row. */
  open?: ((row: Row, opener: HTMLElement) => void) | undefined;
  /** False for a row there is nothing to open of, such as the Role Administrator. */
  openable?: ((row: Row) => boolean) | undefined;
  /** A row that no longer counts, such as a Dibatalkan document. */
  muted: (row: Row) => boolean;
}

/** The Kode of a row, a link to its document and the row's one stop of the Tab key. */
export function RowLink({
  id,
  to,
  label,
  children,
}: {
  id: string;
  to: Destination;
  /** Names the link where its words alone do not say what it does, as Ubah on a master's. */
  label?: string;
  children: ReactNode;
}) {
  return (
    <Link {...to} {...useRowStop(id)} className={codeClass} aria-label={label}>
      {children}
    </Link>
  );
}

/** The same for a row that opens a dialog instead of a page. */
export function RowButton({
  id,
  label,
  onPress,
  children,
}: {
  id: string;
  label: string;
  onPress: (button: HTMLElement) => void;
  children: ReactNode;
}) {
  // A save can take the row off the list while its button has the focus, such as given back to
  // it by the dialog that saved.
  const keepFocus = useKeepFocusInPage();
  return (
    <button
      ref={keepFocus}
      type="button"
      {...useRowStop(id)}
      className={`${codeClass} ${styles.opener ?? ''}`}
      aria-label={label}
      onClick={(event) => {
        onPress(event.currentTarget);
      }}
    >
      {children}
    </button>
  );
}

type RowClick = Pick<
  MouseEvent,
  'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'target' | 'currentTarget'
>;

/**
 * Whether a click on a row asks to open it: not one the link or control under it answers, one
 * from a dialog its cell opened, one asking for another tab, or the end of dragging over text to
 * copy it.
 */
function opensRow(event: RowClick): boolean {
  return (
    !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) &&
    // React hands a click in a dialog or popup to the row that opened it.
    event.target instanceof Element &&
    event.currentTarget.contains(event.target) &&
    event.target.closest('a, button, input, label') === null &&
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
  open,
  openable,
  muted,
}: ListTableProps<Row>) {
  const widths = useListWidths();
  const compact = useCompactRowsTheme();
  const navigate = useNavigate();
  const popupWasOpen = usePopupAtPointerDown();
  const opens = useCallback(
    (row: Row) => (detail ?? open) !== undefined && openable?.(row) !== false,
    [detail, open, openable],
  );
  const { stop, ...stops } = useRowStops((rows ?? []).filter(opens).map(({ id }) => id));

  // Moving the focus changes only which link is the stop, so the table is not drawn again.
  const table = useMemo(() => {
    const shown: TableColumnsType<Row> = columns.map(
      ({ key, title, width, align, fixed, render }) => ({
        key,
        title,
        ...(align !== undefined && { align }),
        // The column that stays at the end holds the actions of the row.
        ...(fixed !== undefined && { fixed, className: styles.actions ?? '' }),
        // A name takes what the others leave.
        ...(width !== 'name' && { width: widths[width] }),
        render: (_: unknown, row: Row) => render(row),
      }),
    );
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
        rowClassName={(row) =>
          [muted(row) ? mutedRowClass : '', opens(row) ? '' : (styles.still ?? '')]
            .filter(Boolean)
            .join(' ')
        }
        onRow={(row) => ({
          onClick: (event) => {
            if (popupWasOpen.current || !opensRow(event) || !opens(row)) {
              return;
            }
            if (detail !== undefined) {
              void navigate(detail(row));
              return;
            }
            const line: unknown = event.currentTarget;
            const opener =
              line instanceof Element ? line.querySelector<HTMLElement>('[data-row-stop]') : null;
            if (opener !== null) {
              open?.(row, opener);
            }
          },
        })}
        pagination={false}
      />
    );
  }, [columns, detail, label, loading, muted, navigate, open, opens, popupWasOpen, rows, widths]);

  return (
    // With no row to open, nothing inside carries the focus, so the box itself can be scrolled.
    <WorkScroller {...stops} {...(stop === undefined && { scrollLabel: label })}>
      <ConfigProvider theme={rowHeight === 'compact' ? compact : {}}>
        <RowStopContext value={stop}>{table}</RowStopContext>
      </ConfigProvider>
    </WorkScroller>
  );
}

/** The one box of a page as tall as the window that scrolls. */
function WorkScroller({
  children,
  scrollLabel,
  ...stops
}: Omit<ReturnType<typeof useRowStops>, 'stop'> & { children: ReactNode; scrollLabel?: string }) {
  return (
    <div
      id={workScrollerId}
      data-scroll-restoration-id={workScrollerId}
      tabIndex={scrollLabel === undefined ? -1 : 0}
      {...(scrollLabel !== undefined && { role: 'group', 'aria-label': scrollLabel })}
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
