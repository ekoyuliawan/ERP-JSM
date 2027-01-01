import { InfoIcon } from '@phosphor-icons/react/dist/csr/Info';
import { Checkbox, Flex, Table, type TableColumnsType, Tabs, theme, Typography } from 'antd';

import { usePrinting, useStickyTable } from '../hooks/usePrinting';
import { useScrollRegion } from '../hooks/useScrollRegion';
import type { Permission } from '../lib/api/client';
import { messages } from '../lib/messages';
import {
  type PermissionGroup,
  type PermissionRow,
  permissionActions,
  permissionGroups,
  withPermission,
} from '../lib/permissionTable';
import styles from './PermissionTable.module.css';

const text = messages.roles;

type TableRow =
  { key: string; section: string } | ({ key: string; section?: undefined } & PermissionRow);

/** The rows of a module, under Dokumen and Master where it has pages of both kinds. */
function sectioned({ rows }: PermissionGroup): TableRow[] {
  const mixed =
    rows.some((each) => each.master === true) && rows.some((each) => each.master !== true);
  const firstMaster = rows.findIndex((each) => each.master === true);
  return rows.flatMap((each, index) => {
    const row: TableRow = { key: each.label, ...each };
    if (!mixed || (index !== 0 && index !== firstMaster)) {
      return [row];
    }
    const section = index === firstMaster ? text.sectionMasters : text.sectionDocuments;
    return [{ key: section, section }, row];
  });
}

/** What the module's Permissions mean beyond their columns' names, each said once. */
function notesOf({ rows }: PermissionGroup): string[] {
  const notes = rows.flatMap(({ label, note }) => {
    if (note === undefined) {
      return [];
    }
    return [note === text.documentNote ? note : text.rowNote(label, note)];
  });
  return [...new Set(notes)];
}

interface PermissionProps {
  value: readonly Permission[];
  onChange: (permissions: Permission[]) => void;
}

/**
 * The Permissions of a Role: the menu's modules on the left, each with how many it holds, and on
 * the right a row for each page of the one chosen, a column for each action. Paper has every
 * module, one under the next.
 */
export function PermissionModules({ value, onChange }: PermissionProps) {
  const { token } = theme.useToken();
  const printing = usePrinting();
  const held = new Set(value);
  const countLabel = (group: PermissionGroup) => {
    const count = group.rows
      .flatMap((each): readonly Permission[] => each.permissions)
      .filter((permission) => held.has(permission)).length;
    return count === 0 ? text.moduleEmpty : text.moduleCount(count);
  };
  return (
    <>
      {/* Only hidden on paper, so the module chosen is still open afterwards. */}
      <Tabs
        className={`${styles.tabs ?? ''} ${styles.screenOnly ?? ''}`}
        tabPlacement="start"
        tabBarExtraContent={{
          left: <span className={styles.modules}>{text.modulesLabel}</span>,
        }}
        items={permissionGroups.map((group) => ({
          key: group.module,
          label: (
            <Flex justify="space-between" gap={token.marginLG} className={styles.module ?? ''}>
              <span>{group.module}</span>
              <Typography.Text type="secondary">{countLabel(group)}</Typography.Text>
            </Flex>
          ),
          children: <PermissionTable group={group} value={value} onChange={onChange} />,
        }))}
      />
      {printing &&
        permissionGroups.map((group) => (
          <section key={group.module} className={styles.onPaper}>
            <h2 className={styles.paperTitle}>
              {group.module}
              <Typography.Text type="secondary">{countLabel(group)}</Typography.Text>
            </h2>
            <PermissionTable group={group} value={value} onChange={onChange} />
          </section>
        ))}
      <Flex gap={token.marginXS} align="start" className={styles.separation ?? ''}>
        <InfoIcon aria-hidden />
        <Typography.Text type="secondary">{text.separationNote}</Typography.Text>
      </Flex>
    </>
  );
}

/** The Permissions of one module; no box where a page has no such action. */
function PermissionTable({ group, value, onChange }: PermissionProps & { group: PermissionGroup }) {
  const { token } = theme.useToken();
  const label = `${text.permissionsTitle} ${group.module}`;
  const scrollRegion = useScrollRegion(label);
  const printing = usePrinting();
  const stickyTable = useStickyTable(true, true);
  const held = new Set(value);

  const columns: TableColumnsType<TableRow> = [
    {
      title: text.pageColumn,
      key: 'page',
      onCell: (row) =>
        row.section === undefined
          ? {}
          : { colSpan: permissionActions.length + 1, className: styles.section ?? '' },
      render: (_, row) =>
        row.section !== undefined ? (
          <Typography.Text strong>{row.section}</Typography.Text>
        ) : (
          <span style={{ paddingInlineStart: row.nested === true ? token.marginLG : 0 }}>
            {row.label}
          </span>
        ),
    },
    ...permissionActions.map((action) => ({
      title: text.actions[action],
      key: action,
      align: 'center' as const,
      // Every action as wide as the next, whatever its name is long. Narrower on paper, where the
      // pages' names would otherwise take two lines.
      width: printing ? '8%' : '10%',
      onCell: (row: TableRow) => (row.section === undefined ? {} : { colSpan: 0 }),
      render: (_: unknown, row: TableRow) => {
        if (row.section !== undefined) {
          return null;
        }
        const permission = row.permissions.find((each) => each.endsWith(`.${action}`));
        return permission === undefined ? (
          <Typography.Text type="secondary" aria-hidden>
            {text.noAction}
          </Typography.Text>
        ) : (
          <Checkbox
            aria-label={text.checkboxLabel(row.label, text.actions[action])}
            checked={held.has(permission)}
            onChange={(event) => {
              onChange(withPermission(value, permission, event.target.checked));
            }}
          />
        );
      },
    })),
  ];
  const notes = notesOf(group);

  return (
    <>
      <div ref={scrollRegion}>
        <Table<TableRow>
          className={styles.table ?? ''}
          aria-label={label}
          rowKey="key"
          size="small"
          columns={columns}
          dataSource={sectioned(group)}
          pagination={false}
          scroll={stickyTable.scroll}
          sticky={stickyTable.sticky}
        />
      </div>
      {notes.length > 0 && (
        <ul className={styles.notes}>
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </>
  );
}
