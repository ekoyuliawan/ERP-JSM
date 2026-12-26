import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http as anyRequest } from 'msw';
import { describe, expect, it } from 'vitest';

import type { CreateRoleRequest, Role, RoleDetail, UpdateRoleRequest } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, everyPermission, signedInAs, warehouseStaff } from '../test/auth';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { answer, unsavedQuestion } from '../test/unsavedChanges';

const text = messages.roles;
const changedBy = { id: admin.id, email: admin.email, name: admin.name };

function role(fields: Partial<Role> & Pick<Role, 'id' | 'name'>): Role {
  return {
    is_system: false,
    user_count: 0,
    version: 1,
    updated_at: '2026-12-01T03:00:00Z',
    updated_by: changedBy,
    ...fields,
  };
}

const administrator = role({
  id: '0190f1d2-0000-7000-8000-00000000a001',
  name: 'ADMINISTRATOR',
  is_system: true,
  user_count: 1,
});
const kasir = role({
  id: '0190f1d2-0000-7000-8000-00000000a002',
  name: 'Kasir',
  user_count: 2,
  version: 3,
});
const kasirDetail: RoleDetail = {
  ...kasir,
  permissions: ['cash_receipt.create', 'cash_receipt.read'],
};

const listHandler = http.get('/api/v1/roles', ({ response }) =>
  response(200).json({ items: [administrator, kasir] }),
);

function detailHandler(...details: RoleDetail[]) {
  return http.get('/api/v1/roles/{roleId}', ({ params, response }) => {
    const found = details.find(({ id }) => id === params.roleId);
    return response(200).json(found ?? kasirDetail);
  });
}

function open(path: string, me = admin) {
  server.use(signedInAs(me), listHandler, detailHandler(kasirDetail));
  const user = userEvent.setup();
  return { user, ...renderApp(path) };
}

const box = (row: string, action: keyof typeof text.actions) =>
  screen.getByRole('checkbox', { name: text.checkboxLabel(row, text.actions[action]) });

const invoices = messages.nav.salesInvoices;

async function openNewRole() {
  const opened = open('/settings/roles/new');
  await screen.findByRole('heading', { name: text.newTitle });
  return opened;
}

async function openKasir() {
  const opened = open(`/settings/roles/${kasir.id}`);
  await screen.findByRole('heading', { name: text.editTitle('Kasir') });
  return opened;
}

const problem = (status: number, code: string, errors?: { field: string; message: string }[]) =>
  HttpResponse.json(
    { type: 'about:blank', title: 'Refused', status, code, ...(errors && { errors }) },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );

describe('Role list', () => {
  it('shows each Role with its Users, and no way to change Administrator', async () => {
    open('/settings/roles');

    const own = await screen.findByRole('row', { name: /Kasir/ });
    expect(within(own).getByText('2')).toBeInTheDocument();
    expect(within(own).getByRole('link', { name: text.editRow('Kasir') })).toHaveAttribute(
      'href',
      `/settings/roles/${kasir.id}`,
    );
    const system = screen.getByRole('row', { name: new RegExp(text.allPermissions) });
    expect(within(system).getByText(text.allPermissions)).toBeInTheDocument();
    expect(within(system).queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: text.add })).toHaveAttribute(
      'href',
      '/settings/roles/new',
    );
  });

  it('is not offered to, nor opened by, a User without role.read', async () => {
    open('/settings/roles', warehouseStaff);

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(await menuEntry(messages.nav.settings, messages.nav.roles)).not.toBeInTheDocument();
  });
});

describe('Table of Permissions', () => {
  it('has a box for every Permission but those of Administrator alone', async () => {
    await openNewRole();

    const placed = everyPermission.filter((code) => !/^(user|role)\./.test(code));
    expect(screen.getAllByRole('checkbox')).toHaveLength(placed.length);
  });

  it('ticks the Lihat an action needs, and clears with Lihat what needs it', async () => {
    const { user } = await openNewRole();

    await user.click(box(invoices, 'post'));
    expect(box(invoices, 'read')).toBeChecked();
    await user.click(box(invoices, 'read'));
    expect(box(invoices, 'post')).not.toBeChecked();

    // A Faktur Pajak number is kept on its Faktur Penjualan.
    await user.click(box(text.taxInvoiceNumber, 'update'));
    expect(box(invoices, 'read')).toBeChecked();
    await user.click(box(invoices, 'read'));
    expect(box(text.taxInvoiceNumber, 'update')).not.toBeChecked();
  });

  it('is filled in with the keyboard', async () => {
    const { user } = await openNewRole();

    box(invoices, 'create').focus();
    await user.keyboard(' ');

    expect(box(invoices, 'create')).toBeChecked();
    expect(box(invoices, 'read')).toBeChecked();
  });
});

describe('Role form', () => {
  it('sends what is ticked and says on the list that it is saved', async () => {
    let sent: CreateRoleRequest | undefined;
    server.use(
      http.post('/api/v1/roles', async ({ request, response }) => {
        sent = await request.json();
        return response(201).json({ ...kasirDetail, name: 'Gudang' });
      }),
    );
    const { user } = await openNewRole();

    await user.type(screen.getByLabelText(text.nameFieldLabel), '  Gudang ');
    await user.click(box(invoices, 'submit'));
    await user.click(box(messages.nav.customers, 'update'));
    expect(screen.getByText(text.selectedCount(4))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: text.save }));

    expect(await screen.findByText(text.saved('Gudang'))).toBeInTheDocument();
    expect(sent).toEqual({
      name: 'Gudang',
      permissions: [
        'customer.read',
        'customer.update',
        'sales_invoice.read',
        'sales_invoice.submit',
      ],
    });
  });

  it('asks for a name before sending anything', async () => {
    const { user } = await openNewRole();

    await user.click(screen.getByRole('button', { name: text.save }));

    const name = screen.getByLabelText(text.nameFieldLabel);
    await waitFor(() => {
      expect(name).toHaveAccessibleDescription(text.nameRequired);
    });
    expect(name).toHaveFocus();
  });

  it('shows why the server refused the Permissions, and keeps what was filled in', async () => {
    const refusal = 'role.read hanya untuk Role Administrator';
    server.use(
      anyRequest.post('*/api/v1/roles', () =>
        problem(422, 'VALIDATION_FAILED', [{ field: 'permissions', message: refusal }]),
      ),
    );
    const { user } = await openNewRole();

    await user.type(screen.getByLabelText(text.nameFieldLabel), 'Gudang');
    await user.click(box(invoices, 'read'));
    await user.click(screen.getByRole('button', { name: text.save }));

    const alert = await screen.findByText(refusal);
    expect(alert.closest('[tabindex="-1"]')).toHaveFocus();
    expect(box(invoices, 'read')).toBeChecked();
  });

  it('sends the version the edit started from', async () => {
    let sent: UpdateRoleRequest | undefined;
    server.use(
      http.put('/api/v1/roles/{roleId}', async ({ request, response }) => {
        sent = await request.json();
        return response(200).json({ ...kasirDetail, version: 4 });
      }),
    );
    const { user } = await openKasir();
    expect(box(messages.nav.cashReceipts, 'create')).toBeChecked();

    await user.click(box(messages.nav.cashReceipts, 'create'));
    await user.click(screen.getByRole('button', { name: text.save }));

    expect(await screen.findByText(text.saved('Kasir'))).toBeInTheDocument();
    expect(sent).toEqual({ name: 'Kasir', permissions: ['cash_receipt.read'], version: 3 });
  });

  it('offers to load what someone else saved first', async () => {
    server.use(anyRequest.put('*/api/v1/roles/*', () => problem(409, 'VERSION_CONFLICT')));
    const { user } = await openKasir();
    const name = screen.getByLabelText(text.nameFieldLabel);
    await user.type(name, ' Utama');
    server.use(detailHandler({ ...kasirDetail, name: 'Kasir Pusat', version: 4 }));

    await user.click(screen.getByRole('button', { name: text.save }));
    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
    expect(name).toHaveValue('Kasir Utama');
    await user.click(screen.getByRole('button', { name: messages.reload }));

    await waitFor(() => {
      expect(screen.getByLabelText(text.nameFieldLabel)).toHaveValue('Kasir Pusat');
    });
    expect(screen.queryByText(text.conflict)).not.toBeInTheDocument();
  });

  it('asks before unsaved Permissions are left, and not when they are as before', async () => {
    const { user, router } = await openKasir();

    await user.click(box(messages.nav.cashReceipts, 'submit'));
    await user.click(screen.getByRole('link', { name: text.cancel }));
    await unsavedQuestion();
    await answer(user, 'stay');
    await user.click(box(messages.nav.cashReceipts, 'submit'));
    await user.click(screen.getByRole('link', { name: text.cancel }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/settings/roles');
    });
  });

  it('has nothing to change on Administrator', async () => {
    server.use(
      signedInAs(admin),
      detailHandler({ ...administrator, permissions: everyPermission }),
    );
    renderApp(`/settings/roles/${administrator.id}`);

    await screen.findByRole('heading', { name: text.administratorTitle });
    expect(screen.getByText(text.allPermissions)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.save })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.moreActions })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});

describe('Hapus Role', () => {
  async function askToDelete() {
    const opened = await openKasir();
    await opened.user.click(screen.getByRole('button', { name: text.moreActions }));
    await opened.user.click(await screen.findByRole('menuitem', { name: text.delete }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: text.cancel })).toHaveFocus();
    });
    return { ...opened, dialog };
  }

  it('asks first, then removes the version on screen and says so on the list', async () => {
    let version: string | null | undefined;
    server.use(
      http.delete('/api/v1/roles/{roleId}', ({ request, response }) => {
        version = new URL(request.url).searchParams.get('version');
        return response(204).empty();
      }),
    );
    const { user, dialog } = await askToDelete();
    expect(version).toBeUndefined();

    await user.click(within(dialog).getByRole('button', { name: text.delete }));

    expect(await screen.findByText(text.deleted('Kasir'))).toBeInTheDocument();
    expect(version).toBe('3');
  });

  it('says how many Users still hold the Role', async () => {
    const refusal = 'Role ini tidak bisa dihapus karena masih dipakai 2 User.';
    server.use(
      anyRequest.delete('*/api/v1/roles/*', () =>
        problem(422, 'VALIDATION_FAILED', [{ field: 'role', message: refusal }]),
      ),
    );
    const { user, dialog } = await askToDelete();

    await user.click(within(dialog).getByRole('button', { name: text.delete }));

    expect(await within(dialog).findByText(refusal)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: text.editTitle('Kasir') })).toBeInTheDocument();
  });
});
