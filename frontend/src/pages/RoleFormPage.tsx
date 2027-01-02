import { CopyIcon } from '@phosphor-icons/react/dist/csr/Copy';
import { Link, getRouteApi, useNavigate } from '@tanstack/react-router';
import { Alert } from 'antd';
import { useState } from 'react';

import { ButtonLink } from '../components/ButtonLink';
import { DeleteRoleDialog } from '../components/DeleteRoleDialog';
import { Forbidden } from '../components/Forbidden';
import { MoreActions } from '../components/MoreActions';
import { Page } from '../components/Page';
import { RunningHead } from '../components/PrintedPage';
import { RequirePermission } from '../components/RequirePermission';
import { RoleForm } from '../components/RoleForm';
import { Loading, Unavailable } from '../components/Unavailable';
import { useMe } from '../hooks/useAuth';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { usePageSubject } from '../hooks/usePageSubject';
import { useForgetRole, useRole } from '../hooks/useRoles';
import type { RoleDetail } from '../lib/api/client';
import { NotFoundError, PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';

const text = messages.roles;
const route = getRouteApi('/shell/settings/roles/$roleId');
const newRoute = getRouteApi('/shell/settings/roles/new');
const back = { to: '/settings/roles' } as const;

export function NewRolePage() {
  const { from } = newRoute.useSearch();
  return (
    <RequirePermission permission="role.create">
      {from === undefined ? (
        <Page title={text.newTitle} paper={false}>
          <RoleForm />
        </Page>
      ) : (
        <CopiedRole key={from} from={from} />
      )}
    </RequirePermission>
  );
}

/** A new Role that starts with the Permissions of the Role `from`. */
function CopiedRole({ from }: { from: string }) {
  const query = useRole(from);
  const failure = useLoadFailure(query);
  // Taken once: what another User does to the Role afterwards leaves the new one as it is typed.
  const [copied, setCopied] = useState<RoleDetail['permissions']>();
  if (copied === undefined && query.data !== undefined && !query.isFetching && !query.isError) {
    // Administrator holds what no other Role may, so there is nothing to copy from it.
    setCopied(query.data.is_system ? [] : query.data.permissions);
  }
  if (copied !== undefined) {
    return (
      <Page title={text.newTitle} paper={false}>
        <RoleForm copied={copied} />
      </Page>
    );
  }
  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const gone = query.error instanceof NotFoundError;
  if (gone || failure !== null) {
    return (
      <Unavailable
        title={text.newTitle}
        framed
        message={gone ? text.notFound : text.loadFailed}
        retry={gone ? [] : [query]}
        back={back}
        backLabel={text.backToList}
      />
    );
  }
  return <Loading title={text.newTitle} framed />;
}

export function EditRolePage() {
  const { roleId } = route.useParams();
  return (
    <RequirePermission permission="role.read">
      <RoleContent key={roleId} id={roleId} />
    </RequirePermission>
  );
}

function RoleContent({ id }: { id: string }) {
  const query = useRole(id);
  const failure = useLoadFailure(query);
  const me = useMe();
  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // A Role removed by someone else is gone, whatever was loaded of it before.
  const gone = query.error instanceof NotFoundError;
  if (gone || (query.data === undefined && failure !== null)) {
    return (
      <Unavailable
        title={text.editPageTitle}
        framed
        message={gone ? text.notFound : text.loadFailed}
        retry={gone ? [] : [query]}
        back={back}
        backLabel={text.backToList}
      />
    );
  }
  // RequirePermission shows the page only once me has loaded.
  if (query.data === undefined || me.data === undefined) {
    return <Loading title={text.editPageTitle} framed />;
  }
  if (query.data.is_system) {
    return <AdministratorRole />;
  }
  return (
    <RoleEditor
      role={query.data}
      editable={can(me.data, 'role.update')}
      copyable={can(me.data, 'role.create')}
      reloading={query.isFetching}
      refetch={async () => (await query.refetch()).isSuccess}
    />
  );
}

/** ADMINISTRATOR holds every Permission and cannot change, so it has nothing to fill in. */
function AdministratorRole() {
  usePageSubject(text.administratorTitle);
  return (
    <Page title={text.administratorTitle}>
      <Alert type="info" showIcon title={text.allPermissions} />
      <p>
        <Link {...back}>{text.backToList}</Link>
      </p>
    </Page>
  );
}

interface RoleEditorProps {
  role: RoleDetail;
  editable: boolean;
  copyable: boolean;
  reloading: boolean;
  /** Whether the Role was loaded again. */
  refetch: () => Promise<boolean>;
}

function RoleEditor({ role, editable, copyable, reloading, refetch }: RoleEditorProps) {
  const navigate = useNavigate();
  const forgetRole = useForgetRole();
  const [deleting, setDeleting] = useState(false);
  // Counts the Muat ulang that went through: each starts the form over from what it loaded.
  const [reloads, setReloads] = useState(0);
  const title = text.editTitle(role.name);
  usePageSubject(title);

  const reload = async () => {
    // A load that fails keeps what was typed, and the message with its button.
    if (await refetch()) {
      setDeleting(false);
      setReloads((count) => count + 1);
    }
  };

  // A Role is only read by whoever may also change it: core refuses it to every other Role.
  if (!editable) {
    return <Forbidden />;
  }
  return (
    <Page
      title={title}
      paper={false}
      note={text.usedBy(role.user_count)}
      actions={
        <>
          {copyable && (
            <ButtonLink
              to="/settings/roles/new"
              search={{ from: role.id }}
              icon={<CopyIcon aria-hidden />}
            >
              {text.copy}
            </ButtonLink>
          )}
          <MoreActions
            label={text.moreActions}
            actions={[
              {
                key: 'delete',
                label: text.delete,
                danger: true,
                onSelect: () => {
                  setDeleting(true);
                },
              },
            ]}
          />
        </>
      }
    >
      <RunningHead words={title} />
      <RoleForm key={reloads} role={role} reloading={reloading} onReload={reload}>
        {(shown, typed) =>
          deleting && (
            <DeleteRoleDialog
              role={shown}
              losesInput={typed}
              reloading={reloading}
              onReload={() => void reload()}
              onClose={() => {
                setDeleting(false);
              }}
              onDeleted={() => {
                // What was typed goes with the Role, so nothing is asked about it.
                void navigate({
                  ...back,
                  ignoreBlocker: true,
                  state: { notice: text.deleted(shown.name) },
                }).then(() => {
                  forgetRole(shown.id);
                });
              }}
            />
          )
        }
      </RoleForm>
    </Page>
  );
}
