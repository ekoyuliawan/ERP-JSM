import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { TrayIcon } from '@phosphor-icons/react/dist/csr/Tray';
import { linkOptions } from '@tanstack/react-router';
import { Typography } from 'antd';

import { ButtonLink } from '../components/ButtonLink';
import { CenteredNotice } from '../components/CenteredNotice';
import { CutText } from '../components/CutText';
import { type ListColumn, nameColumn } from '../components/documentColumns';
import { Forbidden } from '../components/Forbidden';
import { ListFoot } from '../components/ListFoot';
import { ListTable, RowLink } from '../components/ListTable';
import { LoadedContent } from '../components/LoadedContent';
import { ListNotices } from '../components/MasterList';
import { Page } from '../components/Page';
import { RequirePermission } from '../components/RequirePermission';
import { SuccessMessage } from '../components/SuccessMessage';
import { usePageHelp } from '../hooks/useScreenShortcuts';
import { useMe } from '../hooks/useAuth';
import { useListWidths } from '../hooks/useContentTheme';
import { useListView } from '../hooks/useListView';
import { useRoles } from '../hooks/useRoles';
import { useArrivalNotice } from '../hooks/useSaveOutcome';
import type { Role } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { roleName } from '../lib/roleForm';

const text = messages.roles;

export function RolesPage() {
  return (
    <RequirePermission permission="role.read">
      <RoleList />
    </RequirePermission>
  );
}

const roleRecord = (role: Role) =>
  linkOptions({ to: '/settings/roles/$roleId', params: { roleId: role.id } });

/** Administrator holds every Permission and cannot change, so there is nothing to open of it. */
const openable = (role: Role) => !role.is_system;

function lastChange(role: Role): string {
  const at = formatDateTime(role.updated_at);
  return role.updated_by === undefined ? at : text.updatedBy(at, role.updated_by.name);
}

function RoleList() {
  usePageHelp(messages.help.roles);
  const query = useRoles();
  const me = useMe();
  const { notice } = useArrivalNotice();
  const editable = me.data !== undefined && can(me.data, 'role.update');
  const widths = useListWidths();

  const columns: ListColumn<Role>[] = [
    {
      key: 'name',
      title: text.nameLabel,
      width: 'name',
      always: true,
      render: (role) => {
        const name = <CutText whole={roleName(role)} />;
        if (role.is_system) {
          return (
            <>
              {roleName(role)}{' '}
              <Typography.Text type="secondary">{text.allPermissions}</Typography.Text>
            </>
          );
        }
        return editable ? (
          <RowLink id={role.id} to={roleRecord(role)} label={text.editRow(role.name)}>
            {name}
          </RowLink>
        ) : (
          name
        );
      },
    },
    {
      key: 'users',
      title: text.userCountLabel,
      width: 'count',
      align: 'right',
      render: (role) => role.user_count,
    },
    nameColumn<Role>('updated', text.updatedLabel, lastChange, { yields: 1 }),
  ];
  const listView = useListView(
    'master-role',
    columns.map((column) => ({ ...column, width: widths[column.width] })),
  );

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }

  return (
    <Page
      fill
      title={text.title}
      actions={
        can(me.data, 'role.create') && (
          <ButtonLink primary to="/settings/roles/new" icon={<PlusIcon aria-hidden />}>
            {text.add}
          </ButtonLink>
        )
      }
    >
      <ListNotices>{notice !== undefined && <SuccessMessage message={notice} />}</ListNotices>
      <LoadedContent fill message={text.loadFailed} query={query}>
        {(loading) => {
          const roles = query.data?.items;
          if (roles?.length === 0 && !loading) {
            return <CenteredNotice Icon={TrayIcon}>{text.empty}</CenteredNotice>;
          }
          return (
            <>
              <ListTable
                label={text.title}
                rows={roles}
                loading={loading}
                columns={columns.filter(({ key }) => listView.shows(key))}
                rowHeight={listView.rows}
                detail={editable ? roleRecord : undefined}
                openable={openable}
                muted={() => false}
              />
              {roles !== undefined && (
                <ListFoot
                  page={1}
                  pageSize={roles.length}
                  total={roles.length}
                  totalText={text.total}
                  keys={editable}
                  onPage={() => undefined}
                />
              )}
            </>
          );
        }}
      </LoadedContent>
    </Page>
  );
}
