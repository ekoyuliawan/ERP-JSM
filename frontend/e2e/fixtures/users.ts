// The User screens (#394): the list, the dialog that adds one, and the Temporary Password.
import { type Schemas, longName, me, unbroken, user } from '../fixtures.ts';
import * as roleData from './roles.ts';

const userId = (index: number) =>
  `0190f1d2-0000-7000-8000-0000b000${String(index).padStart(4, '0')}`;

const administrator = { id: roleData.list.items[0].id, name: 'ADMINISTRATOR', is_system: true };
const sales = { id: roleData.sales.id, name: roleData.sales.name, is_system: false };

const account = (
  index: number,
  name: string,
  email: string,
  fields: Partial<Schemas['User']> = {},
): Schemas['User'] => ({
  id: userId(index),
  name,
  email,
  roles: [sales],
  is_active: true,
  last_login_at: '2026-04-20T01:30:00Z',
  version: 1,
  updated_at: '2026-04-01T02:00:00Z',
  updated_by: user,
  ...fields,
});

const users = [
  account(1, 'Siti Rahma', 'siti.rahma@jsm.co.id', { roles: [administrator] }),
  account(2, 'Budi Santoso', 'budi.santoso@jsm.co.id'),
  account(3, 'Dewi Lestari', 'dewi.lestari@jsm.co.id', { is_active: false }),
];
delete users[1]?.last_login_at;

export const list: Schemas['UserPage'] = { items: users, total: users.length };

/** The longest name, unbroken, and an email as long as an address may be. */
export const longEmail = `${'akuntansi.dan.keuangan.'.repeat(2)}${unbroken}@cabang-bekasi.jsm.co.id`;

export const worstList: Schemas['UserPage'] = {
  items: [
    account(4, unbroken, longEmail, {
      roles: [administrator, { ...sales, name: unbroken }, { ...sales, name: longName }],
      updated_by: { ...user, name: unbroken },
    }),
  ],
  total: 9_999_999,
};

/** A User who may manage Users, which takes the Roles to choose from. */
export const manager: Schemas['Me'] = {
  ...me,
  permissions: [...me.permissions, 'user.read', 'user.create', 'user.update', 'role.read'],
};

export const added: Schemas['UserWithTemporaryPassword'] = {
  ...account(5, unbroken, longEmail),
  temporary_password: 'k7mq-x2fd-9aaz-hb4n',
};
