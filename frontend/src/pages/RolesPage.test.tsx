import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http as anyRequest, delay } from 'msw';
import { describe, expect, it } from 'vitest';

import type { CreateRoleRequest, Role, RoleDetail, UpdateRoleRequest } from '../lib/api/client';
import { messages } from '../lib/messages';
import { asSentence } from '../lib/serverErrors';
import { takeLatest } from '../test/confirm';
import { admin, everyPermission, signedInAs, warehouseStaff } from '../test/auth';
import { menuEntry } from '../test/menu';
import { deferred } from '../test/deferred';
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
const modules = [
  messages.nav.sales,
  messages.nav.purchasing,
  messages.nav.cashAndBank,
  messages.nav.finance,
  messages.nav.reports,
  messages.nav.settings,
];

type User = ReturnType<typeof userEvent.setup>;

/** The tab of `module` in the list beside the table, named with how many Permissions it holds. */
const moduleTab = (module: string) => screen.getByRole('tab', { name: new RegExp(`^${module}`) });

const showModule = (user: User, module: string) => user.click(moduleTab(module));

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
    const { user } = await openNewRole();

    let boxes = 0;
    for (const module of modules) {
      await showModule(user, module);
      boxes += screen.getAllByRole('checkbox').length;
    }

    const placed = everyPermission.filter((code) => !/^(user|role|approval_settings)\./.test(code));
    expect(boxes).toBe(placed.length);
  });

  it('puts Termin pembayaran under Keuangan, as the menu does', async () => {
    const { user } = await openNewRole();

    await showModule(user, messages.nav.finance);

    const rows = within(screen.getByRole('tabpanel'))
      .getAllByRole('row')
      .map((each) => each.textContent);
    const at = (label: string) => rows.findIndex((each) => each.startsWith(label));
    expect(at(messages.nav.paymentTerms)).toBeGreaterThan(at(text.sectionMasters));
    expect(at(messages.nav.manualJournals)).toBeGreaterThan(at(text.sectionDocuments));
    expect(at(messages.nav.manualJournals)).toBeLessThan(at(text.sectionMasters));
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

    // A Vendor's is kept on its Tagihan Vendor.
    await showModule(user, messages.nav.purchasing);
    await user.click(box(text.vendorTaxInvoiceNumber, 'update'));
    expect(box(messages.nav.apBills, 'read')).toBeChecked();
    await user.click(box(messages.nav.apBills, 'read'));
    expect(box(text.vendorTaxInvoiceNumber, 'update')).not.toBeChecked();
  });

  it('has Setujui between Ajukan and Posting, which needs Lihat too', async () => {
    const { user } = await openNewRole();

    const heads = screen.getAllByRole('columnheader').map((each) => each.textContent);
    const { submit, approve, post } = text.actions;
    expect(heads.slice(heads.indexOf(submit), heads.indexOf(post) + 1)).toEqual([
      submit,
      approve,
      post,
    ]);
    await user.click(box(invoices, 'approve'));
    expect(box(invoices, 'read')).toBeChecked();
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
    expect(moduleTab(messages.nav.sales)).toHaveTextContent(text.moduleCount(4));
    expect(moduleTab(messages.nav.purchasing)).toHaveTextContent(text.moduleEmpty);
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

    const alert = await screen.findByText(asSentence(refusal));
    expect(alert.closest('[tabindex="-1"]')).toHaveFocus();
    expect(box(invoices, 'read')).toBeChecked();
  });

  it('names the rows that lack Lihat on a Role written without the screen', async () => {
    let sent = false;
    server.use(
      anyRequest.put('*/api/v1/roles/*', () => {
        sent = true;
        return problem(500, 'INTERNAL');
      }),
    );
    server.use(
      signedInAs(admin),
      detailHandler({
        ...kasirDetail,
        permissions: ['cash_receipt.create', 'faktur_pajak.update'],
      }),
    );
    const user = userEvent.setup();
    renderApp(`/settings/roles/${kasir.id}`);
    await screen.findByRole('heading', { name: text.editTitle('Kasir') });

    await user.click(screen.getByRole('button', { name: text.save }));

    const rows = `${invoices}, ${messages.nav.cashReceipts}`;
    expect(await screen.findByText(text.missingRead(rows))).toBeInTheDocument();
    expect(screen.getByRole('group', { name: text.permissionsTitle })).toHaveFocus();
    expect(sent).toBe(false);
    await user.click(box(invoices, 'read'));
    await showModule(user, messages.nav.cashAndBank);
    await user.click(box(messages.nav.cashReceipts, 'read'));
    await waitFor(() => {
      expect(screen.queryByText(text.missingRead(rows))).not.toBeInTheDocument();
    });
  });

  it('says a Role removed by someone else is gone when it is saved', async () => {
    server.use(anyRequest.put('*/api/v1/roles/*', () => problem(404, 'NOT_FOUND')));
    const { user } = await openKasir();
    await user.type(screen.getByLabelText(text.nameFieldLabel), ' Utama');
    server.use(anyRequest.get('*/api/v1/roles/:roleId', () => problem(404, 'NOT_FOUND')));

    await user.click(screen.getByRole('button', { name: text.save }));

    expect(await screen.findByText(text.notFound)).toBeInTheDocument();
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
    await showModule(user, messages.nav.cashAndBank);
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
    const said = messages.changedBy(text.conflict, kasirDetail.updated_by?.name);
    expect(await screen.findByText(said)).toBeInTheDocument();
    expect(name).toHaveValue('Kasir Utama');
    await takeLatest(user);

    await waitFor(() => {
      expect(screen.getByLabelText(text.nameFieldLabel)).toHaveValue('Kasir Pusat');
    });
    expect(screen.queryByText(said)).not.toBeInTheDocument();
  });

  it('asks before unsaved Permissions are left, and not when they are as before', async () => {
    const { user, router } = await openKasir();
    await showModule(user, messages.nav.cashAndBank);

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

describe('Modules of a Role', () => {
  it('keeps what was ticked in the modules left behind, and saves them all at once', async () => {
    const sent: unknown[] = [];
    server.use(
      http.put('/api/v1/roles/{roleId}', async ({ request, response }) => {
        sent.push(await request.json());
        return response(200).json({ ...kasirDetail, version: 4 });
      }),
    );
    const { user } = await openKasir();
    expect(screen.getByText(text.usedBy(2))).toBeInTheDocument();
    expect(screen.getByText(messages.masterPage.unchanged)).toBeInTheDocument();

    await user.click(box(invoices, 'read'));
    await showModule(user, messages.nav.finance);
    await user.click(box(messages.nav.costCenters, 'read'));
    await showModule(user, messages.nav.sales);

    expect(box(invoices, 'read')).toBeChecked();
    expect(screen.getByText(text.changedCount(2))).toBeInTheDocument();
    expect(screen.getByText(text.appliesLater)).toBeInTheDocument();
    expect(screen.getByText(text.separationNote)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: text.save }));

    await screen.findByText(text.saved('Kasir'));
    expect(sent).toEqual([
      {
        name: 'Kasir',
        version: 3,
        permissions: [
          'cash_receipt.create',
          'cash_receipt.read',
          'cost_center.read',
          'sales_invoice.read',
        ],
      },
    ]);
  });
});

describe('Salin Role', () => {
  it('opens a new Role with the same Permissions and no name', async () => {
    let sent: CreateRoleRequest | undefined;
    server.use(
      http.post('/api/v1/roles', async ({ request, response }) => {
        sent = await request.json();
        return response(201).json({ ...kasirDetail, name: 'Kasir 2' });
      }),
    );
    const { user, router } = await openKasir();

    await user.click(screen.getByRole('link', { name: text.copy }));

    await screen.findByRole('heading', { name: text.newTitle });
    expect(router.state.location.search).toEqual({ from: kasir.id });
    const name = screen.getByLabelText(text.nameFieldLabel);
    expect(name).toHaveValue('');
    await waitFor(() => {
      expect(name).toHaveFocus();
    });
    await user.type(name, 'Kasir 2');
    await user.click(screen.getByRole('button', { name: text.save }));

    await screen.findByText(text.saved('Kasir 2'));
    expect(sent).toEqual({ name: 'Kasir 2', permissions: kasirDetail.permissions });
  });

  it('keeps what was typed and ticked when the Role copied from changes afterwards', async () => {
    const { user, queryClient } = await openKasir();
    await user.click(screen.getByRole('link', { name: text.copy }));
    await screen.findByRole('heading', { name: text.newTitle });
    await user.type(screen.getByLabelText(text.nameFieldLabel), 'Kasir 2');
    await showModule(user, messages.nav.cashAndBank);
    const ticked = screen.getAllByRole('checkbox', { checked: true }).length;

    server.use(detailHandler({ ...kasirDetail, version: 4, permissions: [] }));
    await queryClient.invalidateQueries();

    expect(screen.getByLabelText(text.nameFieldLabel)).toHaveValue('Kasir 2');
    expect(screen.queryAllByRole('checkbox', { checked: true })).toHaveLength(ticked);
  });

  it('copies nothing from Administrator, which holds what no other Role may', async () => {
    server.use(
      signedInAs(admin),
      listHandler,
      detailHandler({ ...administrator, permissions: ['user.create', 'cash_receipt.read'] }),
    );
    renderApp(`/settings/roles/new?from=${administrator.id}`);

    expect(await screen.findByText(text.selectedCount(0))).toBeInTheDocument();
  });

  it('sends one save for Ctrl S pressed twice', async () => {
    let posts = 0;
    const answered = deferred();
    server.use(
      http.post('/api/v1/roles', async ({ response }) => {
        posts += 1;
        await answered.promise;
        return response(201).json({ ...kasirDetail, name: 'Kasir 2' });
      }),
    );
    const { user } = await openNewRole();

    await user.type(screen.getByLabelText(text.nameFieldLabel), 'Kasir 2');
    await user.keyboard('{Control>}ss{/Control}');
    await waitFor(() => {
      expect(posts).toBe(1);
    });
    answered.resolve();

    expect(await screen.findByText(text.saved('Kasir 2'))).toBeInTheDocument();
    expect(posts).toBe(1);
  });
});

describe('Hapus Role', () => {
  /** Through the menu to the dialog, as a person goes. */
  async function openDeleteDialog(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: text.moreActions }));
    const item = await screen.findByRole('menuitem', { name: text.delete });
    // The menu takes the focus a frame after it opens; a click before that would let it take the
    // focus back from the dialog, faster than a person can.
    await waitFor(() => {
      expect(item).toHaveFocus();
    });
    await user.click(item);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: text.cancel })).toHaveFocus();
    });
    return dialog;
  }

  async function askToDelete() {
    const opened = await openKasir();
    return { ...opened, dialog: await openDeleteDialog(opened.user) };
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

  it('removes nothing after someone else saved, until theirs has been loaded', async () => {
    const versions: (string | null)[] = [];
    server.use(
      anyRequest.delete('*/api/v1/roles/*', ({ request }) => {
        versions.push(new URL(request.url).searchParams.get('version'));
        return problem(409, 'VERSION_CONFLICT');
      }),
    );
    const { user, dialog } = await askToDelete();
    server.use(detailHandler({ ...kasirDetail, name: 'Kasir Pusat', version: 4 }));

    await user.click(within(dialog).getByRole('button', { name: text.delete }));

    expect(await within(dialog).findByText(text.conflict)).toBeInTheDocument();
    // The name may still carry the spinner leaving, which jsdom never finishes.
    expect(within(dialog).getByRole('button', { name: new RegExp(text.delete) })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: messages.openLatest }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText(text.nameFieldLabel)).toHaveValue('Kasir Pusat');
    expect(versions).toEqual(['3']);
  });

  it('asks before loading theirs drops what was typed behind the dialog', async () => {
    server.use(anyRequest.delete('*/api/v1/roles/*', () => problem(409, 'VERSION_CONFLICT')));
    const { user } = await openKasir();
    await user.type(screen.getByLabelText(text.nameFieldLabel), ' Utama');
    const dialog = await openDeleteDialog(user);
    server.use(detailHandler({ ...kasirDetail, name: 'Kasir Pusat', version: 4 }));
    await user.click(within(dialog).getByRole('button', { name: text.delete }));
    await within(dialog).findByText(text.conflict);

    await takeLatest(user);

    await waitFor(() => {
      expect(screen.getByLabelText(text.nameFieldLabel)).toHaveValue('Kasir Pusat');
    });
  });

  it('removes the version the form shows, not a newer one it has not taken', async () => {
    let version: string | null | undefined;
    server.use(
      anyRequest.delete('*/api/v1/roles/*', ({ request }) => {
        version = new URL(request.url).searchParams.get('version');
        return problem(409, 'VERSION_CONFLICT');
      }),
    );
    const { user, queryClient } = await openKasir();
    await user.type(screen.getByLabelText(text.nameFieldLabel), ' Utama');
    server.use(detailHandler({ ...kasirDetail, version: 4 }));
    await queryClient.refetchQueries();
    const dialog = await openDeleteDialog(user);

    await user.click(within(dialog).getByRole('button', { name: text.delete }));

    await waitFor(() => {
      expect(version).toBe('3');
    });
  });

  it('does not show a removed Role again on the way back', async () => {
    server.use(http.delete('/api/v1/roles/{roleId}', ({ response }) => response(204).empty()));
    const { user, dialog, router } = await askToDelete();
    await user.click(within(dialog).getByRole('button', { name: text.delete }));
    await screen.findByText(text.deleted('Kasir'));
    // Held back, so what shows meanwhile can only come from what was kept of the Role.
    server.use(anyRequest.get('*/api/v1/roles/:roleId', () => delay('infinite')));

    router.history.back();

    expect(await screen.findByRole('heading', { name: text.editPageTitle })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.save })).not.toBeInTheDocument();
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
