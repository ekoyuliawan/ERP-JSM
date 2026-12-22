import type { UseQueryResult } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  Flex,
  Input,
  Spin,
  Table,
  Tag,
  theme,
  type TableColumnsType,
} from 'antd';
import { type ReactNode, useState } from 'react';

import { useMe } from '../hooks/useAuth';
import type { Me, Permission } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import type { MasterValues } from '../lib/masterRecords';
import { can } from '../lib/permissions';
import { hasOwnData, listRows, loadFailed } from '../lib/queryState';
import { type RecordStatus, recordPageSize } from '../lib/recordSearch';
import { Forbidden } from './Forbidden';
import { LoadFailed } from './LoadFailed';
import {
  type MasterDialogText,
  type MasterForm,
  type MasterRecord,
  MasterRecordDialog,
} from './MasterRecordDialog';
import { RequirePermission } from './RequirePermission';
import { StatusFilter } from './StatusFilter';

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
> extends MasterForm<Record, Values, Create, Update> {
  text: MasterListText;
  /** The resource of its Permissions: `<resource>.read`, `.create`, `.update`. */
  permissions: PermissionResource<Permission>;
  /** Its own columns, between which the module adds the status and the edit action. */
  columns: TableColumnsType<Record>;
  /** Whether the list offers a text search beside the status filter. */
  searchable: boolean;
}

interface MasterRecordPageProps<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
> {
  master: MasterRecordDeclaration<Record, Values, Create, Update>;
  search: MasterSearch;
  /** Moves the list to another page or filter, kept in the URL. */
  onSearch: (change: Partial<MasterSearch>) => void;
  query: UseQueryResult<{ items: Record[]; total: number }>;
}

/** The page of one master: its list with search and status filter, and its dialogs. */
export function MasterRecordPage<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
>(props: MasterRecordPageProps<Record, Values, Create, Update>) {
  const read = `${props.master.permissions}.read` as const;
  return (
    <RequirePermission permission={read}>
      <MasterRecordList {...props} />
    </RequirePermission>
  );
}

/** Which record the dialog is open for: a new one, or an existing one. */
type Dialog<Record> = { mode: 'create' } | { mode: 'edit'; record: Record };

function MasterRecordList<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
>({ master, search, onSearch, query }: MasterRecordPageProps<Record, Values, Create, Update>) {
  const { token } = theme.useToken();
  const { text } = master;
  const me = useMe();
  const [dialog, setDialog] = useState<Dialog<Record> | null>(null);
  const [saved, setSaved] = useState(false);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (me.data === undefined) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }

  const open = (next: Dialog<Record>) => {
    setSaved(false);
    setDialog(next);
  };
  const filtered = search.status !== 'all' || (search.q ?? '') !== '';
  const failed = loadFailed(query);

  return (
    <Card
      title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>}
      extra={
        may(me.data, master, 'create') && (
          <Button
            type="primary"
            onClick={() => {
              open({ mode: 'create' });
            }}
          >
            {text.add}
          </Button>
        )
      }
    >
      {saved && (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.saved}
        />
      )}
      <Flex align="center" gap={token.marginSM} wrap style={{ marginBottom: token.marginMD }}>
        {master.searchable && (
          <Input.Search
            // A new URL, such as the browser's back button, resets what is typed to it.
            key={search.q}
            aria-label={text.searchLabel}
            placeholder={text.searchPlaceholder}
            defaultValue={search.q}
            allowClear
            style={{ maxWidth: 320 }}
            onSearch={(typed) => {
              // A different search has different pages, so it starts from the first.
              onSearch({ q: typed.trim(), page: 1 });
            }}
          />
        )}
        <StatusFilter
          value={search.status}
          onChange={(status) => {
            onSearch({ status, page: 1 });
          }}
        />
      </Flex>
      {failed && (
        <LoadFailed
          message={text.loadFailed}
          retry={[query]}
          style={{ marginBottom: token.marginMD }}
        />
      )}
      {/* A table with nothing loaded would claim there are no records. */}
      {(!failed || hasOwnData(query)) && (
        <Table<Record>
          rowKey="id"
          columns={columnsOf(master, may(me.data, master, 'update'), (record) => {
            open({ mode: 'edit', record });
          })}
          dataSource={listRows(query)}
          loading={query.isFetching}
          locale={{ emptyText: filtered ? text.emptyFiltered : text.empty }}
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
      )}
      {dialog !== null && (
        <MasterRecordDialog
          key={dialog.mode === 'edit' ? dialog.record.id : 'new'}
          form={master}
          record={dialog.mode === 'edit' ? dialog.record : undefined}
          onClose={() => {
            setDialog(null);
          }}
          onSaved={() => {
            setDialog(null);
            setSaved(true);
          }}
        />
      )}
    </Card>
  );
}

function may(
  me: Me,
  master: { permissions: PermissionResource<Permission> },
  action: 'create' | 'update',
): boolean {
  return can(me, `${master.permissions}.${action}`);
}

/** The master's own columns, then its status, then, for whoever may change it, Ubah. */
function columnsOf<Record extends MasterRecord>(
  master: { columns: TableColumnsType<Record>; text: MasterListText },
  editable: boolean,
  edit: (record: Record) => void,
): TableColumnsType<Record> {
  const { text } = master;
  const status: TableColumnsType<Record>[number] = {
    title: text.statusLabel,
    key: 'status',
    render: (_, { is_active }): ReactNode =>
      is_active ? <Tag color="success">{text.active}</Tag> : <Tag>{text.inactive}</Tag>,
  };
  const action: TableColumnsType<Record>[number] = {
    title: text.actionsLabel,
    key: 'actions',
    render: (_, record) => (
      <Button
        size="small"
        onClick={() => {
          edit(record);
        }}
      >
        {text.edit}
      </Button>
    ),
  };
  return editable ? [...master.columns, status, action] : [...master.columns, status];
}
