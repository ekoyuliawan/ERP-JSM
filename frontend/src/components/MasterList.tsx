import { ColumnsIcon } from '@phosphor-icons/react/dist/csr/Columns';
import { FunnelIcon } from '@phosphor-icons/react/dist/csr/Funnel';
import { TrayIcon } from '@phosphor-icons/react/dist/csr/Tray';
import type { UseQueryResult } from '@tanstack/react-query';
import { Button, ConfigProvider } from 'antd';
import { type ReactNode, useContext } from 'react';

import { usePageHelp } from '../hooks/useScreenShortcuts';
import { useListWidths } from '../hooks/useContentTheme';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { useColumnNeed, useFittedColumns } from '../hooks/useFittedColumns';
import { useScrollbarRoom } from '../hooks/useScrollbarRoom';
import { useListView } from '../hooks/useListView';
import { RowStopContext } from '../hooks/useRowStops';
import type { Permission } from '../lib/api/client';
import { messages } from '../lib/messages';
import { listRows } from '../lib/queryState';
import { type RecordStatus, recordPageSize, recordStatuses } from '../lib/recordSearch';
import type { Destination } from '../lib/sourceDocuments';
import { listBarTheme } from '../theme';
import { ActiveStatus } from './ActiveStatus';
import { CenteredNotice } from './CenteredNotice';
import { CutText } from './CutText';
import type { ListColumn } from './documentColumns';
import { QueueTabs, ViewPanel } from './ListBar';
import bar from './ListBar.module.css';
import { ListFoot } from './ListFoot';
import page from './ListPage.module.css';
import { ListSearch } from './ListSearch';
import { ListTable, RowButton, RowLink } from './ListTable';
import { LoadedContent } from './LoadedContent';
import styles from './MasterList.module.css';
import { Page } from './Page';
import { PanelButton } from './PanelButton';
import { ResultAnnouncement } from './ResultAnnouncement';

const view = messages.documentList;
const statuses = messages.statusFilter;

/** What every master record has: whether it is still in use, and for most a code that names it. */
export interface ListedRecord {
  id: string;
  code?: string;
  /** What a row's buttons call it. */
  name: string;
  is_active: boolean;
}

/** The texts of a master's list, from its own messages. */
export interface MasterListText {
  title: string;
  loadFailed: string;
  empty: string;
  emptyFiltered: string;
  add: string;
  statusLabel: string;
  actionsLabel: string;
  /** None for a master without a code, whose name then opens its row. */
  codeLabel?: string;
  /** The heading of the Nama column; a master whose code is its name has none. */
  nameLabel?: string;
  active: string;
  inactive: string;
  total: (total: number) => string;
  searchLabel?: string;
  searchPlaceholder?: string;
}

/** A master's list search: a page, a status, and for some a text search. */
export interface MasterSearch {
  page: number;
  status: RecordStatus;
  q?: string;
  /** What the rows are sorted by, "-" before it for downwards; empty is the list's own order. */
  sort: string;
}

/** A resource whose records are read, created, and updated under Permissions of their own. */
export type PermissionResource<P extends Permission> = P extends `${infer Resource}.update`
  ? `${Resource}.read` | `${Resource}.create` extends Permission
    ? Resource
    : never
  : never;

/** What a master says of its list. */
export interface MasterListDeclaration<Record extends ListedRecord> {
  text: MasterListText;
  /** The resource of its Permissions: `<resource>.read`, `.create`, `.update`. */
  permissions: PermissionResource<Permission>;
  /** Makes the ids on the page unique and names the list where the browser keeps its view. */
  idPrefix: string;
  /** Its own columns, between the Kode and Nama and the status. */
  columns: readonly ListColumn<Record>[];
  /**
   * What else can be done to a row, in the last column, told the `tabIndex` its controls take:
   * only those of the row the keyboard is on are a stop of the Tab key.
   */
  rowActions?: (record: Record, tabIndex: number) => ReactNode;
  /** Whether the list offers a text search beside the status. */
  searchable: boolean;
}

export interface MasterListProps<Record extends ListedRecord> {
  master: MasterListDeclaration<Record>;
  search: MasterSearch;
  /** Moves the list to another page or filter, kept in the URL. */
  onSearch: (change: Partial<MasterSearch>) => void;
  query: UseQueryResult<{ items: Record[]; total: number }>;
  /** The way to add one, left out for a User who may not. */
  add?: ReactNode;
  /** The page of a row's record, for a User who may change it. */
  detail?: ((record: Record) => Destination) | undefined;
  /** What opens a row in place of a page, told the button that stands for it. */
  open?: ((record: Record, opener: HTMLElement) => void) | undefined;
  /** What the page says of what was saved or done, above the list. */
  notice?: ReactNode;
}

/** What a page as tall as the window says of what was saved or done, over its list. */
export function ListNotices({ children }: { children: ReactNode }) {
  return <div className={styles.notices}>{children}</div>;
}

/**
 * The list of a master, as tall as the window: its title and way to add one, its statuses, search
 * and columns, the rows, which alone scroll, and its foot.
 */
export function MasterList<Record extends ListedRecord>({
  master,
  search,
  onSearch,
  query,
  add,
  detail,
  open,
  notice,
}: MasterListProps<Record>) {
  const { text } = master;
  const widths = useListWidths();
  usePageHelp(messages.help.master);
  const columns = columnsOf(master, detail, open);
  // A list is by Kode where it has one apart from the name, and by Nama where not.
  const own = text.codeLabel !== undefined && text.nameLabel !== undefined ? 'code' : 'name';
  const sort = {
    value: search.sort === '' ? own : search.sort,
    onChange: (next: string) => {
      onSearch({ sort: next === own ? '' : next, page: 1 });
    },
  };
  const [boxRef, scrollbar, boxWidth] = useScrollbarRoom();
  const rows = listRows(query);
  const need = useColumnNeed(columns, query);
  const listView = useListView(
    `master-${master.idPrefix}`,
    columns.map((column) => ({ ...column, width: widths[column.width] })),
    0,
    { inside: boxWidth, outside: boxWidth + scrollbar, need },
  );
  const fittedColumns = useFittedColumns(
    columns.filter(({ key }) => listView.shows(key)),
    rows,
    { boxWidth },
  );
  const keepFocus = useKeepFocusInPage();
  const q = search.q ?? '';
  const filtered = search.status !== 'all' || q !== '';
  const empty = filtered ? text.emptyFiltered : text.empty;
  const total = query.data?.total ?? 0;
  const clear = () => {
    onSearch({ status: 'all', page: 1, ...(master.searchable ? { q: '' } : {}) });
  };

  return (
    <Page
      fill
      title={text.title}
      search={
        master.searchable && (
          <ListSearch
            id={`${master.idPrefix}-search`}
            list={text.title}
            {...(text.searchLabel !== undefined && { label: text.searchLabel })}
            {...(text.searchPlaceholder !== undefined && { placeholder: text.searchPlaceholder })}
            live={false}
            word={q}
            onSearch={(typed) => {
              // A different search has different pages, so it starts from the first.
              onSearch({ q: typed.trim(), page: 1 });
            }}
          />
        )
      }
      actions={add}
    >
      <ListNotices>{notice}</ListNotices>
      <ConfigProvider theme={listBarTheme}>
        <div className={bar.bar}>
          <QueueTabs
            label={statuses.label}
            value={search.status}
            options={recordStatuses.map((value) => ({ value, label: statuses[value] }))}
            onChange={(chosen) => {
              const status = recordStatuses.find((each) => each === chosen);
              if (status !== undefined) {
                onSearch({ status, page: 1 });
              }
            }}
          />
          <div className={bar.controls}>
            <PanelButton
              type="text"
              icon={<ColumnsIcon aria-hidden />}
              label={view.view}
              buttonLabel={view.view}
              panel={<ViewPanel columns={columns} view={listView} />}
            />
          </div>
        </div>
      </ConfigProvider>
      <p className={page.printed}>
        {[
          search.status !== 'all' && view.filterValue(statuses.label, statuses[search.status]),
          q !== '' && view.filterValue(text.searchLabel ?? '', q),
        ]
          .filter((part) => part !== false)
          .join(' · ')}
      </p>
      <LoadedContent fill message={text.loadFailed} query={query}>
        {(loading) => {
          const rows = listRows(query);
          if (rows?.length === 0 && !loading) {
            // The last record of a page may have left it, such as by a change of status.
            if (total > 0) {
              return (
                <CenteredNotice
                  Icon={TrayIcon}
                  action={
                    <span ref={keepFocus}>
                      <Button
                        onClick={() => {
                          onSearch({ page: Math.ceil(total / recordPageSize) });
                        }}
                      >
                        {view.lastPage}
                      </Button>
                    </span>
                  }
                >
                  {view.emptyPage}
                </CenteredNotice>
              );
            }
            return filtered ? (
              <CenteredNotice
                Icon={FunnelIcon}
                action={
                  <span ref={keepFocus}>
                    <Button onClick={clear}>{messages.documentForm.clearFilters}</Button>
                  </span>
                }
              >
                {empty}
              </CenteredNotice>
            ) : (
              <CenteredNotice
                Icon={TrayIcon}
                {...(add !== undefined && add !== false && { hint: view.createHint(text.add) })}
              >
                {empty}
              </CenteredNotice>
            );
          }
          return (
            <>
              <ListTable
                label={text.title}
                rows={rows}
                loading={loading}
                columns={fittedColumns}
                boxRef={boxRef}
                rowHeight={listView.rows}
                sort={sort}
                detail={detail}
                open={open}
                muted={(record) => !record.is_active}
              />
              {total > 0 && (
                <ListFoot
                  page={search.page}
                  pageSize={recordPageSize}
                  total={total}
                  totalText={text.total}
                  keys={detail !== undefined || open !== undefined}
                  onPage={(next) => {
                    onSearch({ page: next });
                  }}
                />
              )}
            </>
          );
        }}
      </LoadedContent>
      <ResultAnnouncement query={query} total={text.total} empty={empty} />
    </Page>
  );
}

/**
 * The buttons of one row, stops of the Tab key while the keyboard is on their row; where no row
 * opens, each of them is one. A save can take the row off the list while one has the focus.
 */
function RowActions({
  id,
  opens,
  children,
}: {
  id: string;
  opens: boolean;
  children: (tabIndex: number) => ReactNode;
}) {
  const stop = useContext(RowStopContext);
  const keepFocus = useKeepFocusInPage();
  return <span ref={keepFocus}>{children(!opens || stop === id ? 0 : -1)}</span>;
}

/**
 * The Kode and Nama, the master's own columns, the status, and in the last column, which stays at
 * the end of a table wider than its page, what else can be done to a row. The Kode, or the name of
 * a master without one, opens the row.
 */
function columnsOf<Record extends ListedRecord>(
  { text, columns, rowActions }: MasterListDeclaration<Record>,
  detail: ((record: Record) => Destination) | undefined,
  open: ((record: Record, opener: HTMLElement) => void) | undefined,
): ListColumn<Record>[] {
  const opening = (record: Record, words: string) => {
    const said = <CutText whole={words} />;
    const label = messages.masterRecords.editRow(words);
    if (detail !== undefined) {
      return (
        <RowLink id={record.id} to={detail(record)} label={label}>
          {said}
        </RowLink>
      );
    }
    return open === undefined ? (
      said
    ) : (
      <RowButton
        id={record.id}
        label={label}
        onPress={(button) => {
          open(record, button);
        }}
      >
        {said}
      </RowButton>
    );
  };
  const shown: ListColumn<Record>[] = [];
  if (text.codeLabel !== undefined) {
    shown.push({
      key: 'code',
      title: text.codeLabel,
      words: (record: Record) => record.code ?? '',
      weight: 'strong' as const,
      // A Kode beside a name gives the names the room it keeps and does not use.
      ...(text.nameLabel !== undefined && { lends: true as const }),
      // A code that is the record's name takes what a name takes.
      sortKey: text.nameLabel === undefined ? 'name' : 'code',
      width: text.nameLabel === undefined ? 'name' : 'code',
      always: true,
      render: (record) => opening(record, record.code ?? ''),
    });
  }
  if (text.nameLabel !== undefined) {
    const first = text.codeLabel === undefined;
    shown.push({
      key: 'name',
      title: text.nameLabel,
      words: (record) => record.name,
      ...(first && { weight: 'strong' as const }),
      sortKey: 'name',
      width: 'name',
      always: true,
      render: (record) => (first ? opening(record, record.name) : <CutText whole={record.name} />),
    });
  }
  shown.push(...columns, {
    key: 'status',
    title: text.statusLabel,
    width: 'status',
    words: ({ is_active }) => (is_active ? text.active : text.inactive),
    weight: 'medium',
    mark: true,
    lends: true,
    render: ({ is_active }) => <ActiveStatus active={is_active} text={text} />,
  });
  if (rowActions !== undefined) {
    const opens = detail !== undefined || open !== undefined;
    shown.push({
      key: 'actions',
      title: text.actionsLabel,
      width: 'actions',
      always: true,
      fixed: 'end',
      render: (record) => (
        <RowActions id={record.id} opens={opens}>
          {(tabIndex) => rowActions(record, tabIndex)}
        </RowActions>
      ),
    });
  }
  return shown;
}
