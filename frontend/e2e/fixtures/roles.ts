// The Role screens (#393): the list, and one Role that holds a good part of the table.
import { type Schemas, me, unbroken, user } from '../fixtures.ts';

const roleId = (index: number) =>
  `0190f1d2-0000-7000-8000-0000a000${String(index).padStart(4, '0')}`;

const role = (index: number, name: string, users: number): Schemas['Role'] => ({
  id: roleId(index),
  name,
  is_system: false,
  user_count: users,
  version: 1,
  updated_at: '2026-04-01T02:00:00Z',
  updated_by: user,
});

const administrator: Schemas['Role'] = { ...role(1, 'ADMINISTRATOR', 1), is_system: true };

export const sales: Schemas['RoleDetail'] = {
  ...role(5, 'Staf Penjualan', 3),
  permissions: [
    'sales_invoice.read',
    'sales_invoice.create',
    'sales_invoice.submit',
    'credit_note.read',
    'credit_note.create',
    'customer.read',
    'customer.create',
    'customer.update',
    'item.read',
    'payment_term.read',
  ],
};

export const list: Schemas['RoleList'] = {
  items: [
    administrator,
    role(2, 'Akuntan', 2),
    role(3, 'Pimpinan', 0),
    role(4, 'Staf Kas & Bank', 1),
    sales,
  ],
};

export const worstList: Schemas['RoleList'] = {
  items: [administrator, role(2, unbroken, 9_999_999)],
};

export const worstRole: Schemas['RoleDetail'] = { ...sales, name: unbroken };

/** A User who may manage Roles. */
export const manager: Schemas['Me'] = {
  ...me,
  permissions: [...me.permissions, 'role.read', 'role.create', 'role.update'],
};
