import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import type { CreateUserRequest, Role, UpdateUserRequest, User } from '../lib/api/client';
import { formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { admin, signedInAs, warehouseStaff } from '../test/auth';
import { approveByKeyboard } from '../test/confirm';
import { deferred } from '../test/deferred';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { answer, leave, unsavedQuestion } from '../test/unsavedChanges';

const text = messages.users;
const secret = messages.temporaryPassword;

const changedBy = { id: admin.id, email: admin.email, name: admin.name };

const administratorRole = {
  id: '0190f1d2-0000-7000-8000-00000000a001',
  name: 'ADMINISTRATOR',
  is_system: true,
};
const salesRole = {
  id: '0190f1d2-0000-7000-8000-00000000a002',
  name: 'Staf Penjualan',
  is_system: false,
};

const roles: Role[] = [administratorRole, salesRole].map((role) => ({
  ...role,
  user_count: 1,
  version: 1,
  updated_at: '2026-12-01T03:00:00Z',
}));

const rina: User = {
  id: '0190f1d2-0000-7000-8000-00000000b001',
  name: 'Rina Wati',
  email: 'rina@jsm.co.id',
  roles: [administratorRole, salesRole],
  is_active: true,
  last_login_at: '2026-12-20T02:15:00Z',
  version: 2,
  updated_at: '2026-12-02T03:00:00Z',
  updated_by: changedBy,
};
const joko: User = {
  id: '0190f1d2-0000-7000-8000-00000000b002',
  name: 'Joko',
  email: 'joko@jsm.co.id',
  roles: [salesRole],
  is_active: false,
  version: 1,
  updated_at: '2026-12-01T03:00:00Z',
};

const temporaryPassword = 'k7mq-x2fd-9aaz-hb4n';
const budi: User = {
  id: '0190f1d2-0000-7000-8000-00000000b003',
  name: 'Budi Santoso',
  email: 'budi@jsm.co.id',
  roles: [salesRole],
  is_active: true,
  version: 1,
  updated_at: '2026-12-26T03:00:00Z',
  updated_by: changedBy,
};

function serveUsers(items: User[] = [rina, joko], asked: string[] = []) {
  return http.get('/api/v1/users', ({ request, response }) => {
    asked.push(new URL(request.url).search);
    return response(200).json({ items, total: items.length });
  });
}

const serveRoles = http.get('/api/v1/roles', ({ response }) =>
  response(200).json({ items: roles }),
);

function created(sent: CreateUserRequest[] = []) {
  return http.post('/api/v1/users', async ({ request, response }) => {
    sent.push(await request.json());
    server.use(serveUsers([rina, joko, budi]));
    return response(201).json(
      { ...budi, temporary_password: temporaryPassword },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  });
}

async function open(...handlers: Parameters<typeof server.use>) {
  server.use(...handlers, signedInAs(admin), serveUsers(), serveRoles);
  const user = userEvent.setup();
  const app = renderApp('/settings/users');
  await screen.findByText(rina.email);
  return { user, ...app };
}

const addButton = () => screen.getByRole('button', { name: text.add });

async function openAdd(...handlers: Parameters<typeof server.use>) {
  const opened = await open(...handlers);
  await opened.user.click(addButton());
  const dialog = await screen.findByRole('dialog', { name: text.addTitle });
  await within(dialog).findByRole('checkbox', { name: salesRole.name });
  return { ...opened, dialog };
}

async function fillBudi(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  await user.type(within(dialog).getByLabelText(text.nameLabel), budi.name);
  await user.type(within(dialog).getByLabelText(text.emailLabel), budi.email);
  await user.click(within(dialog).getByRole('checkbox', { name: salesRole.name }));
}

/** The dialog that says the Temporary Password, once it has arrived. */
async function passwordDialog() {
  const password = await screen.findByText(temporaryPassword);
  const dialog = password.closest<HTMLElement>('[role="dialog"]');
  if (dialog === null) {
    throw new Error('the Temporary Password is not in a dialog');
  }
  return dialog;
}

function shownDialog(): HTMLElement | null {
  const dialog = screen.queryByText(temporaryPassword)?.closest<HTMLElement>('[role="dialog"]');
  return dialog === undefined || dialog?.classList.contains('ant-zoom-leave') === true
    ? null
    : dialog;
}

async function addBudi(...handlers: Parameters<typeof server.use>) {
  const opened = await openAdd(...handlers, created());
  await fillBudi(opened.user, opened.dialog);
  await opened.user.click(within(opened.dialog).getByRole('button', { name: text.submit }));
  return { ...opened, secretDialog: await passwordDialog() };
}

const row = (email: string) => {
  const found = screen.getByText(email).closest('tr');
  if (found === null) {
    throw new Error(`no row for ${email}`);
  }
  return found;
};

describe('Daftar User', () => {
  it('menampilkan nama, email, Role, status, login terakhir, dan pengubah', async () => {
    await open();

    const active = row(rina.email);
    expect(within(active).getByText(rina.name)).toBeInTheDocument();
    expect(within(active).getByText('Administrator, Staf Penjualan')).toBeInTheDocument();
    expect(within(active).getByText(text.active)).toBeInTheDocument();
    expect(within(active).getByText(formatDateTime('2026-12-20T02:15:00Z'))).toBeInTheDocument();
    expect(active).toHaveTextContent(`oleh ${admin.name}`);
    const inactive = row(joko.email);
    expect(within(inactive).getByText(text.inactive)).toBeInTheDocument();
    expect(within(inactive).getByText(text.neverLoggedIn)).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Kode' })).not.toBeInTheDocument();
  });

  it('tidak menawarkan Ubah maupun Reset password tanpa user.update', async () => {
    server.use(signedInAs({ ...admin, permissions: ['user.read'] }), serveUsers(), serveRoles);
    renderApp('/settings/users');
    await screen.findByText(rina.email);

    expect(
      screen.queryByRole('button', { name: /^(Ubah|Reset password)/ }),
    ).not.toBeInTheDocument();
  });

  it('mencari atas nama dan email dan menyaring status', async () => {
    const asked: string[] = [];
    const { user } = await open(serveUsers([rina, joko], asked));

    await user.type(screen.getByRole('searchbox', { name: text.searchLabel }), 'jok{Enter}');
    await waitFor(() => {
      expect(asked.at(-1)).toBe('?page=1&page_size=50&q=jok');
    });
    await user.click(screen.getByRole('combobox', { name: messages.statusFilter.label }));
    await user.click(await screen.findByTitle(messages.statusFilter.inactive));
    await waitFor(() => {
      expect(asked.at(-1)).toBe('?page=1&page_size=50&is_active=false&q=jok');
    });
  });

  it('tidak membuka halaman maupun menunya tanpa user.read', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/settings/users');

    expect(await screen.findByText(messages.forbidden.title)).toBeInTheDocument();
    expect(await menuEntry(messages.nav.settings, messages.nav.users)).toBeNull();
  });

  it('menawarkan User di menu Pengaturan bagi yang boleh melihatnya', async () => {
    await open();

    expect(await menuEntry(messages.nav.settings, messages.nav.users)).not.toBeNull();
  });
});

describe('Tambah User', () => {
  it('meminta nama, email, dan minimal satu Role, mulai dari isian Nama', async () => {
    const { user, dialog } = await openAdd();
    const name = within(dialog).getByLabelText(text.nameLabel);
    await waitFor(() => {
      expect(name).toHaveFocus();
    });
    expect(within(dialog).getByRole('checkbox', { name: 'Administrator' })).not.toBeChecked();

    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await within(dialog).findByText(text.nameRequired)).toBeInTheDocument();
    expect(within(dialog).getByText(text.emailRequired)).toBeInTheDocument();
    expect(within(dialog).getByText(text.rolesRequired)).toBeInTheDocument();
    await waitFor(() => {
      expect(name).toHaveFocus();
    });
  });

  it('menaruh penolakan server di isiannya dan memindahkan fokus ke sana', async () => {
    const { user, dialog } = await openAdd(
      http.post('/api/v1/users', ({ response }) =>
        response.untyped(
          HttpResponse.json(
            {
              type: 'about:blank',
              title: 'Unprocessable Entity',
              status: 422,
              code: 'VALIDATION_FAILED',
              errors: [{ field: 'email', message: 'sudah dipakai User lain' }],
            },
            { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
          ),
        ),
      ),
    );
    await fillBudi(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await within(dialog).findByText('sudah dipakai User lain')).toBeInTheDocument();
    const email = within(dialog).getByLabelText(text.emailLabel);
    await waitFor(() => {
      expect(email).toHaveFocus();
    });
    expect(email).toHaveValue(budi.email);
    expect(screen.queryByText(secret.onlyOnce)).not.toBeInTheDocument();
  });

  it('tidak bisa ditutup selama disimpan, agar passwordnya tidak hilang', async () => {
    const gate = deferred();
    const { user, dialog } = await openAdd(
      http.post('/api/v1/users', async ({ response }) => {
        await gate.promise;
        return response(201).json(
          { ...budi, temporary_password: temporaryPassword },
          { headers: { 'Cache-Control': 'no-store' } },
        );
      }),
    );
    await fillBudi(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: text.cancel })).toBeDisabled();
    });
    await user.keyboard('{Escape}');
    expect(screen.queryByText(messages.unsavedChanges.title)).not.toBeInTheDocument();
    gate.resolve();

    expect(await passwordDialog()).toBeInTheDocument();
  });

  it('tidak ditinggalkan selama disimpan, dengan isian tidak bisa dibuang', async () => {
    const gate = deferred();
    const { user, dialog, router } = await openAdd(
      http.post('/api/v1/users', async ({ response }) => {
        await gate.promise;
        return response(201).json(
          { ...budi, temporary_password: temporaryPassword },
          { headers: { 'Cache-Control': 'no-store' } },
        );
      }),
    );
    await fillBudi(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: text.cancel })).toBeDisabled();
    });

    leave(router, '/settings/roles');
    gate.resolve();

    expect(await passwordDialog()).toBeInTheDocument();
    expect(screen.queryByText(messages.unsavedChanges.title)).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/settings/users');
  });

  it('melupakan Role pilihan yang sudah dihapus', async () => {
    const sent: CreateUserRequest[] = [];
    const { user, dialog } = await openAdd(
      http.post('/api/v1/users', async ({ request, response }) => {
        sent.push(await request.json());
        server.use(
          http.get('/api/v1/roles', ({ response: ok }) =>
            ok(200).json({ items: roles.slice(0, 1) }),
          ),
        );
        return response.untyped(
          HttpResponse.json(
            {
              type: 'about:blank',
              title: 'Unprocessable Entity',
              status: 422,
              code: 'VALIDATION_FAILED',
              errors: [{ field: 'role_ids', message: 'ada Role yang tidak ada' }],
            },
            { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
          ),
        );
      }),
    );
    await fillBudi(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    await waitFor(() => {
      expect(
        within(dialog).queryByRole('checkbox', { name: salesRole.name }),
      ).not.toBeInTheDocument();
    });

    await user.click(within(dialog).getByRole('checkbox', { name: 'Administrator' }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(sent.at(-1)?.role_ids).toEqual([administratorRole.id]);
    });
  });

  it('menandai Role yang sedang dimuat', async () => {
    const gate = deferred();
    const { user } = await open(
      http.get('/api/v1/roles', async ({ response }) => {
        await gate.promise;
        return response(200).json({ items: roles });
      }),
    );
    await user.click(addButton());
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    expect(dialog.querySelector('.ant-spin')).not.toBeNull();

    gate.resolve();

    await within(dialog).findByRole('checkbox', { name: salesRole.name });
    expect(dialog.querySelector('.ant-spin')).toBeNull();
  });

  it('bertanya sebelum membuang isian yang sudah diketik', async () => {
    const { user, dialog } = await openAdd();
    await fillBudi(user, dialog);

    await user.click(within(dialog).getByRole('button', { name: text.cancel }));

    await unsavedQuestion();
    await answer(user, 'stay');
    expect(within(dialog).getByLabelText(text.nameLabel)).toHaveValue(budi.name);
  });
});

describe('Dialog Password sementara', () => {
  it('menyebut User dan passwordnya, sekali, dengan fokus di Salin', async () => {
    const sent: CreateUserRequest[] = [];
    const { user, dialog } = await openAdd(created(sent));
    await fillBudi(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    const secretDialog = await passwordDialog();

    expect(sent).toEqual([{ name: budi.name, email: budi.email, role_ids: [salesRole.id] }]);
    expect(within(secretDialog).getByLabelText(secret.passwordLabel)).toHaveTextContent(
      temporaryPassword,
    );
    expect(within(secretDialog).getByText(budi.name)).toBeInTheDocument();
    expect(within(secretDialog).getByText(budi.email)).toBeInTheDocument();
    expect(within(secretDialog).getByText(secret.onlyOnce)).toBeInTheDocument();
    await waitFor(() => {
      expect(within(secretDialog).getByRole('button', { name: secret.copy })).toHaveFocus();
    });
  });

  it('menampilkan passwordnya tanpa menunggu daftar dimuat ulang', async () => {
    const reload = deferred();
    const { user, dialog } = await openAdd(
      http.post('/api/v1/users', ({ response }) => {
        server.use(
          http.get('/api/v1/users', async ({ response: ok }) => {
            await reload.promise;
            return ok(200).json({ items: [rina, joko, budi], total: 3 });
          }),
        );
        return response(201).json(
          { ...budi, temporary_password: temporaryPassword },
          { headers: { 'Cache-Control': 'no-store' } },
        );
      }),
    );
    await fillBudi(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await passwordDialog()).toBeInTheDocument();
    reload.resolve();
  });

  it('menyalin passwordnya, dan mengatakannya bila gagal', async () => {
    const { user, secretDialog } = await addBudi();

    await user.click(within(secretDialog).getByRole('button', { name: secret.copy }));
    expect(await within(secretDialog).findByText(secret.copied)).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(temporaryPassword);

    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'));
    await user.click(within(secretDialog).getByRole('button', { name: secret.copy }));
    expect(await within(secretDialog).findByText(secret.copyFailed)).toBeInTheDocument();
  });

  it('hanya tertutup lewat Selesai', async () => {
    const app = await addBudi();
    const { user, secretDialog } = app;
    expect(within(secretDialog).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();

    await user.keyboard('{Escape}');
    const mask = secretDialog.closest('.ant-modal-root')?.querySelector('.ant-modal-wrap');
    if (!(mask instanceof HTMLElement)) {
      throw new Error('no mask');
    }
    await user.click(mask);
    leave(app.router, '/settings/roles');
    await waitFor(() => {
      expect(shownDialog()).not.toBeNull();
    });
    expect(app.router.state.location.pathname).toBe('/settings/users');

    await user.click(within(secretDialog).getByRole('button', { name: secret.done }));

    await waitFor(() => {
      expect(shownDialog()).toBeNull();
    });
    expect(addButton()).toHaveFocus();
    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(await screen.findByText(budi.email)).toBeInTheDocument();
  });

  it('tidak menyisakan passwordnya di cache sesudah ditutup', async () => {
    const { user, secretDialog, queryClient } = await addBudi();

    await user.click(within(secretDialog).getByRole('button', { name: secret.done }));

    await waitFor(() => {
      const kept = JSON.stringify([
        queryClient
          .getMutationCache()
          .getAll()
          .map((mutation) => mutation.state),
        queryClient
          .getQueryCache()
          .getAll()
          .map((query) => query.state.data),
      ]);
      expect(kept).not.toContain(temporaryPassword);
    });
  });
});

const owner: User = {
  id: admin.id,
  name: admin.name,
  email: admin.email,
  roles: [administratorRole],
  is_active: true,
  version: 4,
  updated_at: '2026-12-01T03:00:00Z',
};

/** Answers a change with the User as sent, and a Temporary Password if `reactivated`. */
function changed(user: User, sent: UpdateUserRequest[], reactivated = false) {
  return http.put('/api/v1/users/{userId}', async ({ request, response }) => {
    const body = await request.json();
    sent.push(body);
    return response(200).json(
      {
        ...user,
        name: body.name,
        is_active: body.is_active,
        version: user.version + 1,
        ...(reactivated ? { temporary_password: temporaryPassword } : {}),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  });
}

function refused(status: 409 | 422, code: string, errors?: { field: string; message: string }[]) {
  return HttpResponse.json(
    { type: 'about:blank', title: 'Refused', status, code, errors },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );
}

const editButton = (user: User) =>
  screen.getByRole('button', { name: messages.masterRecords.editRow(user.name) });
const resetButton = (user: User) => screen.getByRole('button', { name: text.resetRow(user.name) });
const queryResetButton = (user: User) =>
  screen.queryByRole('button', { name: text.resetRow(user.name) });

async function openEdit(target: User, ...handlers: Parameters<typeof server.use>) {
  const opened = await open(...handlers);
  await opened.user.click(editButton(target));
  const dialog = await screen.findByRole('dialog', { name: text.editTitle(target.name) });
  await within(dialog).findByRole('checkbox', { name: salesRole.name });
  return { ...opened, dialog };
}

const activeBox = (dialog: HTMLElement) =>
  within(dialog).getByRole('checkbox', { name: text.activeLabel });
const save = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: text.submit });

/** The open question of a confirmation. */
async function question(title: string) {
  const found = (await screen.findByText(title)).closest<HTMLElement>('[role="tooltip"]');
  if (found === null) {
    throw new Error(`no question ${title}`);
  }
  return found;
}

function cached(queryClient: QueryClient) {
  return JSON.stringify([
    queryClient
      .getMutationCache()
      .getAll()
      .map((mutation) => mutation.state),
    queryClient
      .getQueryCache()
      .getAll()
      .map((query) => query.state.data),
  ]);
}

describe('Ubah User', () => {
  it('mengirim nama, email, Role, dan status dengan versi yang dibuka', async () => {
    const sent: UpdateUserRequest[] = [];
    const { user, dialog } = await openEdit(rina, changed(rina, sent));
    expect(within(dialog).getByLabelText(text.updatedLabel)).toHaveTextContent(
      `oleh ${admin.name}`,
    );
    expect(within(dialog).getByLabelText(text.emailLabel)).toHaveValue(rina.email);
    expect(within(dialog).getByRole('checkbox', { name: 'Administrator' })).toBeChecked();
    expect(activeBox(dialog)).toBeChecked();
    const name = within(dialog).getByLabelText(text.nameLabel);
    await waitFor(() => {
      expect(name).toHaveFocus();
    });

    await user.clear(name);
    await user.type(name, 'Rina W.');
    await user.click(save(dialog));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual([
      {
        name: 'Rina W.',
        email: rina.email,
        role_ids: [administratorRole.id, salesRole.id],
        is_active: true,
        version: 2,
      },
    ]);
    expect(editButton(rina)).toHaveFocus();
    expect(screen.queryByText(secret.onlyOnce)).not.toBeInTheDocument();
  });

  it('tidak membuang Role yang dipegang tetapi belum ada di daftar pilihan', async () => {
    const sent: UpdateUserRequest[] = [];
    // The list of Roles read before another Administrator made the one Rina now holds.
    const { user } = await open(changed(rina, sent));
    server.use(
      http.get('/api/v1/roles', ({ response }) => response(200).json({ items: roles.slice(0, 1) })),
    );
    await user.click(editButton(rina));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle(rina.name) });
    expect(await within(dialog).findByRole('checkbox', { name: salesRole.name })).toBeChecked();

    await user.click(save(dialog));

    await screen.findByText(text.saved);
    expect(sent.at(-1)?.role_ids).toEqual([administratorRole.id, salesRole.id]);
  });

  it('bertanya dulu sebelum menonaktifkan, dan menyebut bahwa User langsung keluar', async () => {
    const sent: UpdateUserRequest[] = [];
    const { user, dialog } = await openEdit(rina, changed(rina, sent));
    await user.click(activeBox(dialog));

    // Enter in a field does not go around the question.
    await user.type(within(dialog).getByLabelText(text.nameLabel), '{Enter}');
    expect(screen.queryByText(text.deactivateTitle(rina.name))).not.toBeInTheDocument();
    await user.click(save(dialog));
    const asked = await question(text.deactivateTitle(rina.name));
    expect(within(asked).getByText(text.deactivateHelp)).toBeInTheDocument();
    await waitFor(() => {
      expect(within(asked).getByRole('button', { name: text.cancel })).toHaveFocus();
    });
    expect(sent).toEqual([]);

    await approveByKeyboard(user);

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent.map((body) => body.is_active)).toEqual([false]);
  });

  it('mengaktifkan kembali lalu menampilkan Password sementara, sekali', async () => {
    const sent: UpdateUserRequest[] = [];
    const { user, dialog, queryClient } = await openEdit(joko, changed(joko, sent, true));
    expect(activeBox(dialog)).toHaveAccessibleDescription(text.reactivateHelp);

    await user.click(activeBox(dialog));
    await user.click(save(dialog));
    const secretDialog = await passwordDialog();

    expect(within(secretDialog).getByText(joko.email)).toBeInTheDocument();
    expect(sent.map((body) => body.is_active)).toEqual([true]);
    await user.click(within(secretDialog).getByRole('button', { name: secret.done }));
    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(editButton(joko)).toHaveFocus();
    await waitFor(() => {
      expect(cached(queryClient)).not.toContain(temporaryPassword);
    });
  });

  it('menaruh penolakan server atas status di kotak Aktif', async () => {
    const { user, dialog } = await openEdit(
      rina,
      http.put('/api/v1/users/{userId}', ({ response }) =>
        response.untyped(
          refused(422, 'VALIDATION_FAILED', [
            { field: 'is_active', message: 'Harus ada minimal satu Administrator aktif.' },
          ]),
        ),
      ),
    );
    await user.click(activeBox(dialog));
    await user.click(save(dialog));
    await question(text.deactivateTitle(rina.name));
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: text.cancel })).toContain(
        document.activeElement,
      );
    });
    await approveByKeyboard(user);

    expect(
      await within(dialog).findByText('Harus ada minimal satu Administrator aktif.'),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(activeBox(dialog)).toHaveFocus();
    });
  });

  it('mematikan menonaktifkan dan Role Administrator pada akun sendiri, dengan sebabnya', async () => {
    const { user } = await open(serveUsers([owner, rina]));
    await user.click(editButton(owner));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle(owner.name) });
    const administrator = await within(dialog).findByRole('checkbox', { name: 'Administrator' });

    expect(activeBox(dialog)).toBeDisabled();
    expect(activeBox(dialog)).toHaveAccessibleDescription(text.activeSelf);
    expect(administrator).toBeDisabled();
    expect(administrator).toBeChecked();
    expect(administrator).toHaveAccessibleDescription(text.adminRoleSelf);
    expect(within(dialog).getByText(text.ownPasswordHint)).toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: salesRole.name })).toBeEnabled();
  });

  it('tidak mematikan apa pun pada akun orang lain', async () => {
    const { dialog } = await openEdit(rina);

    expect(activeBox(dialog)).toBeEnabled();
    expect(within(dialog).getByRole('checkbox', { name: 'Administrator' })).toBeEnabled();
    expect(within(dialog).queryByText(text.ownPasswordHint)).not.toBeInTheDocument();
  });

  it('membaca ulang akun yang sedang login sesudah akunnya sendiri diubah', async () => {
    const sent: UpdateUserRequest[] = [];
    const { user } = await open(serveUsers([owner, rina]), changed(owner, sent));
    await user.click(editButton(owner));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle(owner.name) });
    await within(dialog).findByRole('checkbox', { name: salesRole.name });
    server.use(signedInAs({ ...admin, name: 'Pemilik' }));

    const name = within(dialog).getByLabelText(text.nameLabel);
    await user.clear(name);
    await user.type(name, 'Pemilik');
    await user.click(save(dialog));

    expect(await screen.findByRole('button', { name: /Pemilik/ })).toBeInTheDocument();
  });
});

describe('Reset password', () => {
  function reset(sent: { version: number }[] = []) {
    return http.post('/api/v1/users/{userId}/reset-password', async ({ request, response }) => {
      sent.push(await request.json());
      return response(200).json(
        { ...rina, version: 3, temporary_password: temporaryPassword },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    });
  }

  it('ditawarkan hanya untuk User aktif selain diri sendiri', async () => {
    await open(serveUsers([owner, rina, joko]));

    expect(resetButton(rina)).toBeInTheDocument();
    expect(queryResetButton(joko)).not.toBeInTheDocument();
    expect(queryResetButton(owner)).not.toBeInTheDocument();
  });

  it('bertanya dulu, lalu menampilkan Password sementara sekali', async () => {
    const sent: { version: number }[] = [];
    const { user, queryClient } = await open(reset(sent));

    await user.click(resetButton(rina));
    const asked = await question(text.resetTitle(rina.name));
    expect(within(asked).getByText(text.resetHelp)).toBeInTheDocument();
    await waitFor(() => {
      expect(within(asked).getByRole('button', { name: text.cancel })).toHaveFocus();
    });
    expect(sent).toEqual([]);
    await approveByKeyboard(user);
    const secretDialog = await passwordDialog();

    expect(sent).toEqual([{ version: 2 }]);
    expect(within(secretDialog).getByText(rina.email)).toBeInTheDocument();
    await user.click(within(secretDialog).getByRole('button', { name: secret.done }));
    expect(await screen.findByText(text.resetDone(rina.name))).toBeInTheDocument();
    expect(resetButton(rina)).toHaveFocus();
    await waitFor(() => {
      expect(cached(queryClient)).not.toContain(temporaryPassword);
    });
  });

  it('tidak ditinggalkan selama berjalan, agar passwordnya tidak hilang', async () => {
    const gate = deferred();
    const { user, router } = await open(
      http.post('/api/v1/users/{userId}/reset-password', async ({ response }) => {
        await gate.promise;
        return response(200).json(
          { ...rina, temporary_password: temporaryPassword },
          { headers: { 'Cache-Control': 'no-store' } },
        );
      }),
    );
    await user.click(resetButton(rina));
    const asked = await question(text.resetTitle(rina.name));
    await user.click(within(asked).getByRole('button', { name: text.resetConfirm }));

    leave(router, '/settings/roles');
    gate.resolve();

    expect(await passwordDialog()).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/settings/users');
  });

  it('masih bisa mencari selama reset berjalan, dan tidak merebut fokus bila ditolak', async () => {
    const gate = deferred();
    const { user, router } = await open(
      http.post('/api/v1/users/{userId}/reset-password', async ({ response }) => {
        await gate.promise;
        return response.untyped(refused(409, 'VERSION_CONFLICT'));
      }),
    );
    await user.click(resetButton(rina));
    const asked = await question(text.resetTitle(rina.name));
    await user.click(within(asked).getByRole('button', { name: text.resetConfirm }));

    const search = screen.getByRole('searchbox', { name: text.searchLabel });
    await user.type(search, 'rin{Enter}');
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ q: 'rin' });
    });
    const status = screen.getByRole('combobox', { name: messages.statusFilter.label });
    status.focus();
    gate.resolve();

    expect(await screen.findByText(text.resetConflict)).toBeInTheDocument();
    expect(status).toHaveFocus();
  });

  it('menyebut sebab penolakan di halaman dan memindahkan fokus ke sana', async () => {
    const { user } = await open(
      http.post('/api/v1/users/{userId}/reset-password', ({ response }) =>
        response.untyped(refused(409, 'VERSION_CONFLICT')),
      ),
    );
    await user.click(resetButton(rina));
    const asked = await question(text.resetTitle(rina.name));
    await user.click(within(asked).getByRole('button', { name: text.resetConfirm }));

    const message = await screen.findByText(text.resetConflict);
    await waitFor(() => {
      expect(message.closest('[tabindex="-1"]')).toHaveFocus();
    });
    expect(screen.queryByText(secret.onlyOnce)).not.toBeInTheDocument();
  });
});
