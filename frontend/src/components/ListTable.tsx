import { ArrowDownIcon } from '@phosphor-icons/react/dist/csr/ArrowDown';
import { ArrowUpIcon } from '@phosphor-icons/react/dist/csr/ArrowUp';
import { CaretUpDownIcon } from '@phosphor-icons/react/dist/csr/CaretUpDown';
import { Link, useNavigate } from '@tanstack/react-router';
import { ConfigProvider, Table, type TableColumnsType, type TableColumnType } from 'antd';
import { type MouseEvent, type ReactNode, type Ref, useCallback, useMemo } from 'react';

import { useListThemes, useListWidths } from '../hooks/useContentTheme';
import { useFirstRowKey } from '../hooks/useFirstRowKey';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { useRememberRow, useReturnToRow } from '../hooks/useReturnToRow';
import { usePopupAtPointerDown } from '../hooks/usePopupAtPointerDown';
import { RowStopContext, useRowStop, useRowStops } from '../hooks/useRowStops';
import { whenFollowedHere } from '../lib/followedHere';
import type { RowHeight } from '../lib/listView';
import { messages } from '../lib/messages';
import { workScrollerId } from '../lib/pageScroller';
import type { Destination } from '../lib/sourceDocuments';
import styles from './ListTable.module.css';
import { CutText } from './CutText';
import { columnWidth, foldedTitle, type ListColumn } from './documentColumns';
import { OutlineRows } from './LoadOutline';
import { actionsColumnClass, codeClass, mutedRowClass } from './pageTable';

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
  /** How the server sorts the rows, in a list it sorts: a `sortKey`, with "-" for downwards. */
  sort?: ListSort | undefined;
  /** The ref of the box the rows scroll in. */
  boxRef?: Ref<HTMLDivElement>;
  /** Of a list whose rows can be chosen. */
  selection?: ListSelection<Row> | undefined;
}

export interface ListSelection<Row> {
  keys: readonly string[];
  onChange: (keys: string[]) => void;
  /** The Kode of a row, which names its checkbox. */
  rowCode: (row: Row) => string;
  /** The id of the head's checkbox, where the focus goes when the choice is taken back. */
  allId: string;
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

/**
 * A code too long for its column is cut with an ellipsis, rather than running into the next. A
 * document's number, whose parts a slash divides, is cut at its start.
 */
const cutInCell = (children: ReactNode) =>
  typeof children === 'string' ? (
    <CutText whole={children} keepsEnd={children.includes('/')} />
  ) : (
    children
  );

/** The Kode of a row, a link to its document and the row's one stop of the Tab key. */
export function RowLink({
  id,
  to,
  label,
  isNumber = false,
  children,
}: {
  id: string;
  to: Destination;
  /** Names the link where its words alone do not say what it does, as Ubah on a master's. */
  label?: string;
  /** A document's number or a Draf's code, which paper does not break in two. */
  isNumber?: boolean;
  children: ReactNode;
}) {
  const remember = useRememberRow();
  return (
    <Link
      {...to}
      {...useRowStop(id)}
      className={isNumber ? `${codeClass} ${styles.number ?? ''}` : codeClass}
      aria-label={label}
      onClick={whenFollowedHere(() => {
        remember(id);
      })}
    >
      {cutInCell(children)}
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
      {cutInCell(children)}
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
    // The cell of a row's checkbox chooses the row, however near the miss.
    event.target.closest('a, button, input, label, .ant-table-selection-column') === null &&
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
  sort,
  boxRef,
  selection,
}: ListTableProps<Row>) {
  const widths = useListWidths();
  const themes = useListThemes();
  const navigate = useNavigate();
  const popupWasOpen = usePopupAtPointerDown();
  const remember = useRememberRow();
  useReturnToRow(rows !== undefined);
  const opens = useCallback(
    (row: Row) => (detail ?? open) !== undefined && openable?.(row) !== false,
    [detail, open, openable],
  );
  const { stop, ...stops } = useRowStops(
    (rows ?? []).filter(opens).map(({ id }) => id),
    selection &&
      ((id) => {
        selection.onChange(
          selection.keys.includes(id)
            ? selection.keys.filter((key) => key !== id)
            : [...selection.keys, id],
        );
      }),
  );

  useFirstRowKey(workScrollerId, stop !== undefined);

  // Moving the focus changes only which link is the stop, so the table is not drawn again.
  const table = useMemo(() => {
    // A name takes what the others leave; a list with none gives it to the status. Shared out
    // instead, the room would widen the checkboxes and move the Kode off its column (#635).
    const named = columns.some(({ width }) => width === 'name');
    const shown: TableColumnsType<Row> = columns.map((column) => {
      const { key, title, width, align, fixed, render } = column;
      return {
        key,
        title: column.folds ? <span className={styles.folding}>{foldedTitle(title)}</span> : title,
        ...(width === 'name' && { className: styles.name ?? '' }),
        ...(align !== undefined && { align }),
        // The column that stays at the end holds the actions of the row.
        ...(fixed !== undefined && {
          fixed,
          className: `${styles.actions ?? ''} ${actionsColumnClass}`,
        }),
        ...((named
          ? !column.absorbs && (width !== 'name' || column.fitted !== undefined)
          : key !== 'status') && {
          width: columnWidth(widths, column),
        }),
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
        scroll={{
          x: columns.reduce(
            (sum, column) => sum + columnWidth(widths, column),
            selection === undefined ? 0 : widths.check,
          ),
        }}
        {...(selection !== undefined && {
          rowSelection: {
            selectedRowKeys: [...selection.keys],
            onChange: (keys) => {
              selection.onChange(keys.map(String));
            },
            columnWidth: widths.check,
            // No stop of the Tab key of their own: Spasi on the row does it.
            getCheckboxProps: (row) => ({
              'aria-label': messages.documentList.select(selection.rowCode(row)),
              // A row that opens nothing has no stop of its own, so its checkbox is one.
              ...(opens(row) && { tabIndex: -1 }),
            }),
            getTitleCheckboxProps: () => ({
              id: selection.allId,
              'aria-label': messages.documentList.selectPage,
            }),
          },
        })}
        className={[
          styles.table,
          selection === undefined ? '' : styles.selectable,
          // The widths follow the words of the rows, so the heads after the Kode wait for them.
          rows === undefined ? styles.unmeasured : '',
        ]
          .filter(Boolean)
          .join(' ')}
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
              remember(row.id);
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
        onChange={(_pages, _filters, sorter, { action }) => {
          const chosen = Array.isArray(sorter) ? sorter[0] : sorter;
          const sortKey = columns.find(({ key }) => key === chosen?.columnKey)?.sortKey;
          if (action === 'sort' && sortKey !== undefined && sort !== undefined) {
            sort.onChange(chosen?.order === 'descend' ? `-${sortKey}` : sortKey);
          }
        }}
      />
    );
  }, [
    columns,
    detail,
    label,
    loading,
    muted,
    navigate,
    open,
    opens,
    popupWasOpen,
    remember,
    rows,
    selection,
    sort,
    widths,
  ]);

  return (
    // With no row to open, nothing inside carries the focus, so the box itself can be scrolled.
    <WorkScroller boxRef={boxRef} {...stops} {...(stop === undefined && { scrollLabel: label })}>
      <ConfigProvider theme={themes[rowHeight]}>
        <RowStopContext value={stop}>{table}</RowStopContext>
      </ConfigProvider>
    </WorkScroller>
  );
}

/** The one box of a page as tall as the window that scrolls. */
function WorkScroller({
  children,
  scrollLabel,
  boxRef,
  ...stops
}: Omit<ReturnType<typeof useRowStops>, 'stop'> & {
  children: ReactNode;
  scrollLabel?: string;
  boxRef: Ref<HTMLDivElement> | undefined;
}) {
  return (
    <div
      ref={boxRef}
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
