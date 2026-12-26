import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { Table, type TableColumnsType, Typography } from 'antd';

import { ButtonLink } from '../components/ButtonLink';
import { Forbidden } from '../components/Forbidden';
import { ListContent } from '../components/ListContent';
import { tableContent } from '../components/LoadOutline';
import { NoData, Page } from '../components/Page';
import { nameClass, pageTableLook, rowActionClass, wholeClass } from '../components/pageTable';
import { RequirePermission } from '../components/RequirePermission';
import { SuccessMessage } from '../components/SuccessMessage';
import { useMe } from '../hooks/useAuth';
import { useRoles } from '../hooks/useRoles';
import { useArrivalNotice } from '../hooks/useSaveOutcome';
import { useScrollRegion } from '../hooks/useScrollRegion';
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

function RoleList() {
  const query = useRoles();
  const me = useMe();
  const { notice } = useArrivalNotice();
  const scrollRegion = useScrollRegion(text.title);
  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }

  const columns: TableColumnsType<Role> = [
    {
      title: text.nameLabel,
      key: 'name',
      render: (_, role) => (
        <>
          <span className={nameClass}>{roleName(role)}</span>
          {role.is_system && (
            <div>
              <Typography.Text type="secondary">{text.allPermissions}</Typography.Text>
            </div>
          )}
        </>
      ),
    },
    {
      title: text.userCountLabel,
      key: 'users',
      align: 'right',
      render: (_, role) => role.user_count,
    },
    {
      title: text.updatedLabel,
      key: 'updated',
      render: (_, role) => {
        const at = formatDateTime(role.updated_at);
        return (
          <span className={wholeClass}>
            {role.updated_by === undefined ? at : text.updatedBy(at, role.updated_by.name)}
          </span>
        );
      },
    },
  ];
  if (can(me.data, 'role.update')) {
    columns.push({
      title: text.actionsLabel,
      key: 'actions',
      fixed: 'end',
      render: (_, role) =>
        !role.is_system && (
          <ButtonLink
            to="/settings/roles/$roleId"
            params={{ roleId: role.id }}
            className={rowActionClass}
            variant="link"
            color="primary"
            aria-label={text.editRow(role.name)}
          >
            {text.edit}
          </ButtonLink>
        ),
    });
  }

  return (
    <Page
      title={text.title}
      actions={
        can(me.data, 'role.create') && (
          <ButtonLink primary to="/settings/roles/new" icon={<PlusIcon aria-hidden />}>
            {text.add}
          </ButtonLink>
        )
      }
    >
      {notice !== undefined && <SuccessMessage message={notice} />}
      <ListContent message={text.loadFailed} query={query}>
        {(shown) => (
          <div ref={scrollRegion}>
            <Table<Role>
              {...tableContent(shown, <NoData>{text.empty}</NoData>)}
              rowKey="id"
              columns={columns}
              scroll={{ x: true }}
              {...pageTableLook}
              pagination={false}
            />
          </div>
        )}
      </ListContent>
    </Page>
  );
}
