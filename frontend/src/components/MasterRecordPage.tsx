import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import type { UseQueryResult } from '@tanstack/react-query';
import { Button, Flex, Form, Input, Table, theme, type TableColumnsType } from 'antd';
import { type ReactNode, useRef, useState } from 'react';

import { useMe } from '../hooks/useAuth';
import { useScrollRegion } from '../hooks/useScrollRegion';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import type { Me, Permission } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import type { MasterValues } from '../lib/masterRecords';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { type RecordStatus, recordPageSize } from '../lib/recordSearch';
import { ActiveFilters } from './ActiveFilters';
import { ActiveStatus } from './ActiveStatus';
import { FilterRow } from './FilterRow';
import filterStyles from './FilterRow.module.css';
import { Forbidden } from './Forbidden';
import { ListContent } from './ListContent';
import { codeColumn, textColumn } from './listColumns';
import {
  type MasterDialogText,
  type MasterForm,
  type MasterRecord,
  MasterRecordDialog,
} from './MasterRecordDialog';
import { tableContent } from './LoadOutline';
import { NoData, Page } from './Page';
import { mutedRowClass, pageTableLook, rowActionClass } from './pageTable';
import { RequirePermission } from './RequirePermission';
import { ResultAnnouncement } from './ResultAnnouncement';
import { StatusFilter } from './StatusFilter';
import { SuccessAnnouncement } from './SuccessMessage';

/** The texts of a master's list, from its own messages. */
export interface MasterListText extends MasterDialogText {
  title: string;
  loadFailed: string;
  empty: string;
  emptyFiltered: string;
  add: string;
  edit: string;
  saved: string;
  statusLabel: string;
  actionsLabel: string;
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
}

/** A resource whose records are read, created, and updated under Permissions of their own. */
type PermissionResource<P extends Permission> = P extends `${infer Resource}.update`
  ? `${Resource}.read` | `${Resource}.create` extends Permission
    ? Resource
    : never
  : never;

/** What a master page declares; the module holds the list, filters, and dialogs. */
export interface MasterRecordDeclaration<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
  Added extends Record = Record,
> extends MasterForm<Record, Values, Create, Update, Added> {
  text: MasterListText;
  /** The resource of its Permissions: `<resource>.read`, `.create`, `.update`. */
  permissions: PermissionResource<Permission>;
  /** Its own columns, between the Kode and Nama and the status. */
  columns: TableColumnsType<Record>;
  /** What else can be done to a row, beside Ubah in the last column. */
  rowActions?: (record: Record) => ReactNode;
  /** Whether the list offers a text search beside the status filter. */
  searchable: boolean;
}

interface MasterRecordPageProps<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
  Added extends Record,
> {
  master: MasterRecordDeclaration<Record, Values, Create, Update, Added>;
  search: MasterSearch;
  /** Moves the list to another page or filter, kept in the URL. */
  onSearch: (change: Partial<MasterSearch>) => void;
  query: UseQueryResult<{ items: Record[]; total: number }>;
  /** What the page says of what its row actions did, above the list. */
  notice?: ReactNode;
}

/** The page of one master: its list with search and status filter, and its dialogs. */
export function MasterRecordPage<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
  Added extends Record = Record,
>(props: MasterRecordPageProps<Record, Values, Create, Update, Added>) {
  const read = `${props.master.permissions}.read` as const;
  return (
    <RequirePermission permission={read}>
      <MasterRecordList {...props} />
    </RequirePermission>
  );
}

/** Which record the dialog is open for: a new one, or an existing one. */
type Dialog<Record> = { mode: 'create' } | { mode: 'edit'; record: Record };

/** What a save revealed and is still being shown, with the button that opened it. */
interface Revealed<Added> {
  record: Added;
  opener: HTMLElement;
}

function MasterRecordList<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
  Added extends Record,
>({
  master,
  search,
  onSearch,
  query,
  notice,
}: MasterRecordPageProps<Record, Values, Create, Update, Added>) {
  const { text, idPrefix } = master;
  const me = useMe();
  const scrollRegion = useScrollRegion(text.title);
  const [dialog, setDialog] = useState<Dialog<Record> | null>(null);
  const [saved, setSaved] = useState(false);
  const [revealed, setRevealed] = useState<Revealed<Added> | null>(null);
  // Where the focus goes back once what a save revealed has been shown.
  const openedBy = useRef<HTMLElement | null>(null);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }

  const open = (next: Dialog<Record>) => {
    setSaved(false);
    setDialog(next);
  };
  const editable = master.toUpdate !== undefined && may(me.data, master, 'update');
  const q = search.q ?? '';
  const filterCount = Number(search.status !== 'all') + Number(q !== '');
  const filtered = filterCount > 0;
  // What the empty table shows, and what is said of no result.
  const emptyText = filtered ? text.emptyFiltered : text.empty;
  const searchId = `${idPrefix}-search`;

  return (
    <Page
      title={text.title}
      actions={
        may(me.data, master, 'create') && (
          <Button
            type="primary"
            icon={<PlusIcon aria-hidden />}
            onClick={(event) => {
              openedBy.current = event.currentTarget;
              open({ mode: 'create' });
            }}
          >
            {text.add}
          </Button>
        )
      }
    >
      <SuccessAnnouncement message={saved ? text.saved : undefined} />
      {notice}
      <FilterRow>
        {master.searchable && (
          <Form.Item label={text.searchLabel} htmlFor={searchId}>
            <Input.Search
              // A new URL, such as the browser's back button, resets what is typed to it.
              key={q}
              id={searchId}
              placeholder={text.searchPlaceholder}
              defaultValue={q}
              allowClear
              className={filterStyles.search ?? ''}
              onSearch={(typed) => {
                // A different search has different pages, so it starts from the first.
                onSearch({ q: typed.trim(), page: 1 });
              }}
            />
          </Form.Item>
        )}
        <StatusFilter
          id={`${idPrefix}-status-filter`}
          value={search.status}
          onChange={(status) => {
            onSearch({ status, page: 1 });
          }}
        />
        <ActiveFilters
          count={filterCount}
          onClear={() => {
            onSearch({ status: 'all', page: 1, ...(master.searchable ? { q: '' } : {}) });
          }}
        />
      </FilterRow>
      <ListContent message={text.loadFailed} query={query}>
        {(shown) => (
          <div ref={scrollRegion}>
            <Table<Record>
              {...tableContent(shown, <NoData filtered={filtered}>{emptyText}</NoData>)}
              rowKey="id"
              columns={columnsOf(master, editable, (record, button) => {
                openedBy.current = button;
                open({ mode: 'edit', record });
              })}
              scroll={{ x: 'max-content' }}
              {...pageTableLook}
              rowClassName={({ is_active }) => (is_active ? '' : mutedRowClass)}
              pagination={{
                current: search.page,
                pageSize: recordPageSize,
                total: query.data?.total ?? 0,
                showSizeChanger: false,
                showTotal: (total) => text.total(total),
                onChange: (page) => {
                  onSearch({ page });
                },
              }}
            />
          </div>
        )}
      </ListContent>
      <ResultAnnouncement query={query} total={text.total} empty={emptyText} />
      {dialog !== null && (
        <MasterRecordDialog
          key={dialog.mode === 'edit' ? dialog.record.id : 'new'}
          form={master}
          record={dialog.mode === 'edit' ? dialog.record : undefined}
          onClose={() => {
            setDialog(null);
          }}
          onSaved={(record) => {
            // Only the dialog that saved: one discarded while it saved may have been followed
            // by another, with input of its own.
            setDialog((current) => (current === dialog ? null : current));
            if (
              master.AfterSave !== undefined &&
              record !== undefined &&
              openedBy.current !== null
            ) {
              setRevealed({ record, opener: openedBy.current });
            } else {
              setSaved(true);
            }
          }}
        />
      )}
      {revealed !== null && master.AfterSave !== undefined && (
        <master.AfterSave
          revealed={revealed.record}
          opener={revealed.opener}
          onClose={() => {
            setRevealed(null);
            setSaved(true);
          }}
        />
      )}
    </Page>
  );
}

/** The buttons of one row. A save can take the row off the list while one of them has the focus. */
function RowActions({ children }: { children: ReactNode }) {
  const { token } = theme.useToken();
  const keepFocus = useKeepFocusInPage();
  return (
    <Flex ref={keepFocus} align="center" gap={token.margin}>
      {children}
    </Flex>
  );
}

function may(
  me: Me,
  master: { permissions: PermissionResource<Permission> },
  action: 'create' | 'update',
): boolean {
  return can(me, `${master.permissions}.${action}`);
}

/**
 * The Kode and Nama, the master's own columns, the status, and in the last column, which stays at
 * the end of a table wider than its page, Ubah for whoever may change the row and what else it
 * can do.
 */
function columnsOf<Record extends MasterRecord>(
  master: {
    columns: TableColumnsType<Record>;
    text: MasterListText;
    rowActions?: (record: Record) => ReactNode;
  },
  editable: boolean,
  edit: (record: Record, button: HTMLElement) => void,
): TableColumnsType<Record> {
  const { text, rowActions } = master;
  const columns: TableColumnsType<Record> =
    text.codeLabel === undefined ? [] : [codeColumn(text.codeLabel)];
  if (text.nameLabel !== undefined) {
    columns.push(textColumn<Record>('name', text.nameLabel, (record) => record.name));
  }
  columns.push(...master.columns, {
    title: text.statusLabel,
    key: 'status',
    render: (_, { is_active }) => <ActiveStatus active={is_active} text={text} />,
  });
  if (editable || rowActions !== undefined) {
    columns.push({
      title: text.actionsLabel,
      key: 'actions',
      fixed: 'end',
      render: (_, record) => (
        <RowActions>
          {editable && (
            <Button
              type="link"
              className={rowActionClass}
              aria-label={messages.masterRecords.editRow(record.name)}
              onClick={(event) => {
                edit(record, event.currentTarget);
              }}
            >
              {text.edit}
            </Button>
          )}
          {rowActions?.(record)}
        </RowActions>
      ),
    });
  }
  return columns;
}
