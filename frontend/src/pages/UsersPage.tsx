import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';

import { CheckboxGroupField } from '../components/CheckboxGroupField';
import { textColumn } from '../components/listColumns';
import type { AfterCreateProps, MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterRecordDeclaration, MasterRecordPage } from '../components/MasterRecordPage';
import { TemporaryPasswordDialog } from '../components/TemporaryPasswordDialog';
import { TextField } from '../components/TextField';
import { useRoles } from '../hooks/useRoles';
import { userApi, useUsers } from '../hooks/useUsers';
import type { CreateUserRequest, User, UserWithTemporaryPassword } from '../lib/api/client';
import { formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { roleName } from '../lib/roleForm';
import {
  createUserRequest,
  userDefaults,
  userFields,
  userSchema,
  type UserValues,
} from '../lib/userForm';

const text = messages.users;
const route = getRouteApi('/shell/settings/users');

/** The Roles are chosen from all of them, once they load. */
function UserFields({ form: { control } }: MasterFieldsProps<User, UserValues>) {
  const roles = useRoles();
  return (
    <>
      <TextField control={control} idPrefix="user" name="name" label={text.nameLabel} required />
      <TextField control={control} idPrefix="user" name="email" label={text.emailLabel} required />
      <CheckboxGroupField
        control={control}
        idPrefix="user"
        name="role_ids"
        label={text.rolesLabel}
        extra={text.rolesHelp}
        options={(roles.data?.items ?? []).map((role) => ({
          value: role.id,
          label: roleName(role),
        }))}
        source={{ query: roles, failedMessage: text.rolesFailed }}
      />
    </>
  );
}

function AfterCreate({ added, opener, onClose }: AfterCreateProps<UserWithTemporaryPassword>) {
  return (
    <TemporaryPasswordDialog
      name={added.name}
      email={added.email}
      password={added.temporary_password}
      opener={opener}
      onClose={onClose}
    />
  );
}

const users: MasterRecordDeclaration<
  User,
  UserValues,
  CreateUserRequest,
  never,
  UserWithTemporaryPassword
> = {
  entity: 'users',
  api: userApi,
  text,
  permissions: 'user',
  idPrefix: 'user',
  searchable: true,
  codeLocked: false,
  columns: [
    textColumn<User>('email', text.emailLabel, (user) => user.email),
    textColumn<User>('roles', text.rolesLabel, (user) => user.roles.map(roleName).join(', ')),
    {
      title: text.lastLoginLabel,
      key: 'last_login',
      render: (_, { last_login_at }) =>
        last_login_at === undefined ? text.neverLoggedIn : formatDateTime(last_login_at),
    },
    textColumn<User>('updated', text.updatedLabel, ({ updated_at, updated_by }) => {
      const at = formatDateTime(updated_at);
      return updated_by === undefined ? at : messages.roles.updatedBy(at, updated_by.name);
    }),
  ],
  resolver: () => zodResolver(userSchema),
  defaults: userDefaults,
  fields: userFields,
  toCreate: createUserRequest,
  Fields: UserFields,
  AfterCreate,
};

export function UsersPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <MasterRecordPage
      master={users}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
      query={useUsers(search)}
    />
  );
}
