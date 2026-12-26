import { Checkbox, Flex, Table, type TableColumnsType, theme, Typography } from 'antd';

import { useScrollRegion } from '../hooks/useScrollRegion';
import type { Permission } from '../lib/api/client';
import { messages } from '../lib/messages';
import {
  type PermissionRow,
  permissionActions,
  permissionGroups,
  withPermission,
} from '../lib/permissionTable';

const text = messages.roles;

type TableRow =
  { key: string; module: string } | ({ key: string; module?: undefined } & PermissionRow);

const rows: readonly TableRow[] = permissionGroups.flatMap((group) => [
  { key: group.module, module: group.module },
  ...group.rows.map((each) => ({ key: each.label, ...each })),
]);

interface PermissionTableProps {
  value: readonly Permission[];
  onChange: (permissions: Permission[]) => void;
}

/**
 * The Permissions of a Role: a row for each page under its menu module, a column for each action,
 * and no box where a page has no such action.
 */
export function PermissionTable({ value, onChange }: PermissionTableProps) {
  const { token } = theme.useToken();
  const scrollRegion = useScrollRegion(text.permissionsTitle);
  const held = new Set(value);

  const columns: TableColumnsType<TableRow> = [
    {
      title: text.pageColumn,
      key: 'page',
      onCell: (row) => (row.module === undefined ? {} : { colSpan: permissionActions.length + 1 }),
      render: (_, row) =>
        row.module !== undefined ? (
          <Typography.Text strong>{row.module}</Typography.Text>
        ) : (
          <Flex
            vertical
            style={{ paddingInlineStart: row.nested === true ? token.marginXL : token.margin }}
          >
            <span>{row.label}</span>
            {row.note !== undefined && (
              <Typography.Text type="secondary" style={{ fontSize: token.fontSizeSM }}>
                {row.note}
              </Typography.Text>
            )}
          </Flex>
        ),
    },
    ...permissionActions.map((action) => ({
      title: text.actions[action],
      key: action,
      align: 'center' as const,
      onCell: (row: TableRow) => (row.module === undefined ? {} : { colSpan: 0 }),
      render: (_: unknown, row: TableRow) => {
        if (row.module !== undefined) {
          return null;
        }
        const permission = row.permissions.find((each) => each.endsWith(`.${action}`));
        return (
          permission !== undefined && (
            <Checkbox
              aria-label={text.checkboxLabel(row.label, text.actions[action])}
              checked={held.has(permission)}
              onChange={(event) => {
                onChange(withPermission(value, permission, event.target.checked));
              }}
            />
          )
        );
      },
    })),
  ];

  return (
    <div ref={scrollRegion}>
      <Table<TableRow>
        aria-label={text.permissionsTitle}
        rowKey="key"
        columns={columns}
        dataSource={[...rows]}
        pagination={false}
        scroll={{ x: true }}
        sticky
      />
    </div>
  );
}
