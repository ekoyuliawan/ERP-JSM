import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi, useBlocker } from '@tanstack/react-router';
import { Form, Typography } from 'antd';
import { useState } from 'react';

import { CheckboxGroupField } from '../components/CheckboxGroupField';
import { ConfirmButton } from '../components/ConfirmButton';
import { nameColumn } from '../components/documentColumns';
import type { AfterSaveProps, MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterRecordDeclaration, MasterRecordPage } from '../components/MasterRecordPage';
import { rowActionClass } from '../components/pageTable';
import { ReadValue } from '../components/ReadValue';
import { SaveErrors } from '../components/SaveErrors';
import { SuccessAnnouncement } from '../components/SuccessMessage';
import { TemporaryPasswordDialog } from '../components/TemporaryPasswordDialog';
import { TextField } from '../components/TextField';
import { useActionFocus } from '../hooks/useActionFocus';
import { useMe } from '../hooks/useAuth';
import { useRoles } from '../hooks/useRoles';
import { type PasswordReset, userApi, useResetUserPassword, useUsers } from '../hooks/useUsers';
import type {
  CreateUserRequest,
  UpdateUserRequest,
  User,
  UserWithTemporaryPassword,
} from '../lib/api/client';
import { formatDateTime } from '../lib/dates';
import { withHeld } from '../lib/masterRecords';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { roleName } from '../lib/roleForm';
import {
  createUserRequest,
  updateUserRequest,
  userDefaults,
  userFields,
  userSchema,
  type UserValues,
} from '../lib/userForm';

const text = messages.users;
const route = getRouteApi('/shell/settings/users');

function lastChange({ updated_at, updated_by }: User): string {
  const at = formatDateTime(updated_at);
  return updated_by === undefined ? at : messages.roles.updatedBy(at, updated_by.name);
}

/** The Roles are chosen from all of them, once they load. */
function UserFields({ form: { control }, record }: MasterFieldsProps<User, UserValues>) {
  const roles = useRoles();
  const me = useMe();
  // Whoever changes their own account keeps what lets them manage Users (ADR 0020).
  const own = record !== undefined && record.id === me.data?.id;
  // A held Role stays on offer when the list, read earlier, does not have it yet: dropped as
  // unoffered, the next save would take it away. A Role that is held cannot be removed.
  const offered =
    roles.data &&
    (record?.roles ?? []).reduce<User['roles']>(
      (refs, held) => withHeld(refs, held),
      roles.data.items,
    );
  return (
    <>
      {record !== undefined && (
        <Form.Item label={text.updatedLabel} htmlFor="user-updated">
          <ReadValue id="user-updated">{lastChange(record)}</ReadValue>
        </Form.Item>
      )}
      <TextField control={control} idPrefix="user" name="name" label={text.nameLabel} required />
      <TextField control={control} idPrefix="user" name="email" label={text.emailLabel} required />
      <CheckboxGroupField
        control={control}
        idPrefix="user"
        name="role_ids"
        label={text.rolesLabel}
        extra={text.rolesHelp}
        options={offered?.map((role) => ({
          value: role.id,
          label: roleName(role),
          ...(own && role.is_system ? { locked: text.adminRoleSelf } : {}),
        }))}
        source={{ query: roles, failedMessage: text.rolesFailed }}
      />
      {own && <Typography.Paragraph type="secondary">{text.ownPasswordHint}</Typography.Paragraph>}
    </>
  );
}

function AfterSave({ revealed, opener, onClose }: AfterSaveProps<UserWithTemporaryPassword>) {
  return (
    <TemporaryPasswordDialog
      name={revealed.name}
      email={revealed.email}
      password={revealed.temporary_password}
      opener={opener}
      onClose={onClose}
    />
  );
}

type UserMaster = MasterRecordDeclaration<
  User,
  UserValues,
  CreateUserRequest,
  Omit<UpdateUserRequest, 'version'>,
  UserWithTemporaryPassword
>;

/** The User master as the User signed in, `ownId`, sees it. */
function userMaster(ownId: string | undefined, rowActions: UserMaster['rowActions']): UserMaster {
  return {
    entity: 'users',
    api: userApi,
    text,
    permissions: 'user',
    idPrefix: 'user',
    searchable: true,
    codeLocked: false,
    columns: [
      nameColumn<User>('email', text.emailLabel, (user) => user.email, { width: 'email' }),
      nameColumn<User>('roles', text.rolesLabel, (user) => user.roles.map(roleName).join(', ')),
      nameColumn<User>(
        'last_login',
        text.lastLoginLabel,
        ({ last_login_at }) =>
          last_login_at === undefined ? text.neverLoggedIn : formatDateTime(last_login_at),
        { width: 'moment', yields: 2 },
      ),
      nameColumn<User>('updated', text.updatedLabel, lastChange, { width: 'moment', yields: 1 }),
    ],
    ...(rowActions === undefined ? {} : { rowActions }),
    resolver: () => zodResolver(userSchema),
    defaults: userDefaults,
    fields: userFields,
    toCreate: createUserRequest,
    toUpdate: updateUserRequest,
    Fields: UserFields,
    AfterSave,
    // Only reactivating a User answers a Temporary Password.
    revealed: (changed) =>
      'temporary_password' in changed && typeof changed.temporary_password === 'string'
        ? { ...changed, temporary_password: changed.temporary_password }
        : undefined,
    activeNote: (user) => {
      if (user.id === ownId) {
        return { text: text.activeSelf, locked: true };
      }
      return user.is_active ? undefined : { text: text.reactivateHelp, locked: false };
    },
    confirmDeactivate: (user) => ({
      title: text.deactivateTitle(user.name),
      description: text.deactivateHelp,
      confirmLabel: text.deactivate,
    }),
  };
}

export function UsersPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const me = useMe();
  const reset = useResetUserPassword();
  const [resetName, setResetName] = useState<string>();
  const { sentFrom, mayFocus } = useActionFocus();
  // The new password is only in the answer: the page is not left before it is shown. Its own
  // search and filters may change meanwhile.
  useBlocker({
    shouldBlockFn: ({ current, next }) => reset.isPending && current.pathname !== next.pathname,
    enableBeforeUnload: reset.isPending,
  });

  const send = (request: PasswordReset) => {
    setResetName(undefined);
    sentFrom(request.opener);
    return reset.mutateAsync(request);
  };
  const rowActions = (user: User, tabIndex: number) =>
    // Their own password a User changes with Ganti password, and an inactive User has none to reset.
    user.is_active &&
    user.id !== me.data?.id && (
      <ConfirmButton
        type="link"
        className={rowActionClass}
        tabIndex={tabIndex}
        aria-label={text.resetRow(user.name)}
        title={text.resetTitle(user.name)}
        description={text.resetHelp}
        confirmLabel={text.resetConfirm}
        cancelLabel={text.cancel}
        // One password at a time: a second answer would take the first one's place.
        disabled={reset.isPending && reset.variables.user.id !== user.id}
        onConfirm={(opener) => send({ user, opener })}
      >
        {text.resetPassword}
      </ConfirmButton>
    );
  const mayReset = me.data !== undefined && can(me.data, 'user.update');

  return (
    <>
      <MasterRecordPage
        master={userMaster(me.data?.id, mayReset ? rowActions : undefined)}
        search={search}
        onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
        query={useUsers(search)}
        notice={
          <>
            <SaveErrors
              error={reset.error}
              fields={[]}
              conflictMessage={text.resetConflict}
              failedMessage={text.resetFailed}
              mayFocus={mayFocus}
            />
            <SuccessAnnouncement
              message={resetName === undefined ? undefined : text.resetDone(resetName)}
            />
          </>
        }
      />
      {reset.data !== undefined && (
        <TemporaryPasswordDialog
          name={reset.data.name}
          email={reset.data.email}
          password={reset.data.temporary_password}
          opener={reset.variables.opener}
          onClose={() => {
            setResetName(reset.data.name);
            reset.reset();
          }}
        />
      )}
    </>
  );
}
