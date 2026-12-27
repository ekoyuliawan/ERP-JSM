import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { TaxCode } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, permissionDenied, revocablePermissions, signedInAs, without } from '../test/auth';
import { deferred } from '../test/deferred';
import { resultAnnouncement } from '../test/resultCount';
import { openModule, visit } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { answer, expectNoQuestion, unsavedQuestion } from '../test/unsavedChanges';

// The master record module, driven through Kode Pajak: every master page declares its columns,
// fields and Permissions, and the module holds the list, dialogs, versions, and conflicts.
const text = messages.taxCodes;

const ppn12: TaxCode = {
  id: '0190f1d2-0000-7000-8000-0000000071c1',
  code: 'PPN12',
  name: 'PPN 12% DPP 11/12',
  dpp_numerator: 11,
  dpp_denominator: 12,
  ppn_rate: '0.120000',
  pph23_rate: '0.000000',
  is_active: true,
  version: 3,
  updated_at: '2026-12-01T03:00:00Z',
  updated_by: { id: admin.id, email: admin.email, name: admin.name },
};

function serveList(items: TaxCode[]) {
  return http.get('/api/v1/tax-codes', ({ response }) =>
    response(200).json({ items, total: items.length }),
  );
}

function row(code: string): HTMLElement {
  const tr = screen.getByText(code, { selector: 'td > span' }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

describe('Master record', () => {
  it('setelah konflik versi, membuka ulang dialog memakai data dan version terbaru', async () => {
    const sent: unknown[] = [];
    const changedElsewhere = { ...ppn12, name: 'PPN 12% baru', is_active: false, version: 4 };
    server.use(
      signedInAs(admin),
      serveList([ppn12]),
      http.put('/api/v1/tax-codes/{taxCodeId}', async ({ request, response }) => {
        sent.push(await request.json());
        if (sent.length === 1) {
          server.use(serveList([changedElsewhere]));
          return response(409).json({
            type: 'about:blank',
            title: 'Conflict',
            status: 409,
            code: 'VERSION_CONFLICT',
          });
        }
        return response(200).json({ ...changedElsewhere, version: 5 });
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/tax-codes');
    await screen.findByText('PPN12', { selector: 'td > span' });

    await user.click(
      within(row('PPN12')).getByRole('button', {
        name: messages.masterRecords.editRow(ppn12.name),
      }),
    );
    let dialog = await screen.findByRole('dialog', { name: text.editTitle('PPN12') });
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    expect(await within(dialog).findByText(text.conflict)).toBeInTheDocument();
    expect(sent[0]).toEqual({ name: 'PPN 12% DPP 11/12', is_active: true, version: 3 });
    await user.click(within(dialog).getByRole('button', { name: text.cancel }));

    await waitFor(() => {
      expect(within(row('PPN12')).getByText('PPN 12% baru')).toBeInTheDocument();
    });
    await user.click(
      within(row('PPN12')).getByRole('button', {
        name: messages.masterRecords.editRow(changedElsewhere.name),
      }),
    );
    dialog = await screen.findByRole('dialog', { name: text.editTitle('PPN12') });
    expect(within(dialog).getByLabelText(text.nameLabel)).toHaveValue('PPN 12% baru');
    expect(within(dialog).getByRole('checkbox', { name: 'Aktif' })).not.toBeChecked();
    expect(within(dialog).queryByText(text.conflict)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent[1]).toEqual({ name: 'PPN 12% baru', is_active: false, version: 4 });
  });
});

describe('Fokus dialog master', () => {
  const add = () => screen.getByRole('button', { name: text.add });
  const edit = () =>
    within(row('PPN12')).getByRole('button', { name: messages.masterRecords.editRow(ppn12.name) });

  async function openList(...handlers: Parameters<typeof server.use>) {
    // The first handler wins, so a test's own comes before the list of one.
    server.use(...handlers, signedInAs(admin), serveList([ppn12]));
    const user = userEvent.setup();
    renderApp('/finance/tax-codes');
    await screen.findByText('PPN12', { selector: 'td > span' });
    return user;
  }

  it('menulis Ubah di tombol baris yang namanya menyebut barisnya', async () => {
    await openList();

    expect(edit()).toHaveTextContent(text.edit);
  });

  it('memfokuskan isian pertama saat Tambah dibuka', async () => {
    const user = await openList();

    await user.click(add());

    await waitFor(() => {
      expect(screen.getByLabelText(text.codeLabel)).toHaveFocus();
    });
  });

  it('memfokuskan isian pertama yang bisa diisi saat Ubah dibuka, bukan Kode yang terkunci', async () => {
    const user = await openList();

    await user.click(edit());

    await waitFor(() => {
      expect(screen.getByLabelText(text.nameLabel)).toHaveFocus();
    });
  });

  const closings = [
    {
      way: 'Escape',
      close: (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}'),
    },
    {
      way: 'Batal',
      close: (user: ReturnType<typeof userEvent.setup>) =>
        user.click(screen.getByRole('button', { name: text.cancel })),
    },
  ];

  it.each(closings)(
    'mengembalikan fokus ke tombol Tambah saat ditutup dengan $way',
    async ({ close }) => {
      const user = await openList();
      await user.click(add());
      await screen.findByLabelText(text.codeLabel);

      await close(user);

      await waitFor(() => {
        expect(add()).toHaveFocus();
      });
    },
  );

  it('membacakan pesan berhasil sesudah disimpan, dan fokus kembali ke tombol Ubah barisnya', async () => {
    const user = await openList(
      http.put('/api/v1/tax-codes/{taxCodeId}', ({ response }) =>
        response(200).json({ ...ppn12, version: 4 }),
      ),
    );
    // On the page before the save: a region that arrives with its words is not read out.
    const announcement = screen
      .getAllByRole('status')
      .find((region) => region !== resultAnnouncement());
    expect(announcement).toBeEmptyDOMElement();
    await user.click(edit());
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('PPN12') });

    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(announcement).toHaveTextContent(text.saved);
    });
    await waitFor(() => {
      expect(edit()).toHaveFocus();
    });
  });

  it('mengembalikan fokus ke tombol Tambah sesudah perubahan dibuang', async () => {
    const user = await openList();
    await user.click(add());
    await user.type(await screen.findByLabelText(text.nameLabel), 'PPN baru');
    await user.keyboard('{Escape}');

    await answer(user, 'discard');

    await waitFor(() => {
      expect(add()).toHaveFocus();
    });
  });

  it('memindahkan fokus ke isi halaman bila baris yang diubah keluar dari daftar', async () => {
    let listed = [ppn12];
    const user = await openList(
      http.get('/api/v1/tax-codes', ({ response }) =>
        response(200).json({ items: listed, total: listed.length }),
      ),
      http.put('/api/v1/tax-codes/{taxCodeId}', ({ response }) => {
        listed = [];
        return response(200).json({ ...ppn12, is_active: false, version: 4 });
      }),
    );
    await user.click(edit());
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('PPN12') });

    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.empty)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveFocus();
    });
  });
});

describe('Halaman master yang sedang atau gagal dimuat', () => {
  const broken = http.get('/api/v1/tax-codes', ({ response }) =>
    response.untyped(new HttpResponse(null, { status: 500 })),
  );

  function expectHeader() {
    expect(screen.getByRole('heading', { name: text.title })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: text.add })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: messages.statusFilter.label })).toBeInTheDocument();
  }

  it('tetap berjudul dan tidak mengaku kosong selama muat pertama', async () => {
    const held = deferred();
    server.use(
      signedInAs(admin),
      http.get('/api/v1/tax-codes', async ({ response }) => {
        await held.promise;
        return response(200).json({ items: [], total: 0 });
      }),
    );
    renderApp('/finance/tax-codes');

    expect(await screen.findByRole('heading', { name: text.title })).toBeInTheDocument();
    expectHeader();
    expect(screen.queryByText(text.empty)).not.toBeInTheDocument();
    held.resolve();
    expect(await screen.findByText(text.empty)).toBeInTheDocument();
  });

  it('mengumumkan jumlah hasil sesudah dimuat, dan tidak selama memuat atau saat gagal', async () => {
    const held = deferred();
    server.use(
      signedInAs(admin),
      http.get('/api/v1/tax-codes', async ({ response }) => {
        await held.promise;
        return response(200).json({ items: [ppn12], total: 1 });
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/tax-codes');
    await screen.findByRole('heading', { name: text.title });
    const region = resultAnnouncement();
    expect(region).toBeEmptyDOMElement();

    held.resolve();
    await waitFor(() => {
      expect(region).toHaveTextContent(text.total(1));
    });

    server.use(broken);
    await user.click(screen.getByRole('combobox', { name: messages.statusFilter.label }));
    await user.click(await screen.findByTitle(messages.statusFilter.active));
    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(region).toBeEmptyDOMElement();
  });

  it('tidak mengaku kosong selama peramban offline', async () => {
    server.use(signedInAs(admin), serveList([]));
    const user = userEvent.setup();
    renderApp('/');
    const panel = await openModule(user, messages.nav.finance);
    const link = within(panel).getByRole('link', { name: messages.nav.taxCodes });

    window.dispatchEvent(new Event('offline'));
    try {
      await user.click(link);

      expect(await screen.findByRole('heading', { name: text.title })).toBeInTheDocument();
      expect(screen.queryByText(text.empty)).not.toBeInTheDocument();
      expect(resultAnnouncement()).toBeEmptyDOMElement();
    } finally {
      window.dispatchEvent(new Event('online'));
    }
    expect(await screen.findByText(text.empty)).toBeInTheDocument();
  });

  it('tidak mengaku kosong saat gagal, dan Coba lagi menampilkan barisnya', async () => {
    server.use(signedInAs(admin), broken);
    const user = userEvent.setup();
    renderApp('/finance/tax-codes');

    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expectHeader();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText(text.empty)).not.toBeInTheDocument();

    server.use(serveList([ppn12]));
    await user.click(screen.getByRole('button', { name: messages.retry }));

    expect(await screen.findByText('PPN12', { selector: 'td > span' })).toBeInTheDocument();
    expect(screen.queryByText(text.loadFailed)).not.toBeInTheDocument();
  });

  it('sesudah simpan berhasil lalu muat ulang gagal, tetap menampilkan baris dan hasil simpannya', async () => {
    server.use(
      signedInAs(admin),
      serveList([ppn12]),
      http.put('/api/v1/tax-codes/{taxCodeId}', ({ response }) => {
        server.use(broken);
        return response(200).json({ ...ppn12, version: 4 });
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/tax-codes');
    await screen.findByText('PPN12', { selector: 'td > span' });

    await user.click(
      within(row('PPN12')).getByRole('button', {
        name: messages.masterRecords.editRow(ppn12.name),
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('PPN12') });
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: messages.retry })).toBeInTheDocument();
    expect(within(row('PPN12')).getByText(ppn12.name)).toBeInTheDocument();
    // The rows left on screen are the old ones: their number is not said as this load's.
    expect(resultAnnouncement()).toBeEmptyDOMElement();
  });

  it('menahan dialog yang terbuka bila muat ulang di latarnya gagal', async () => {
    server.use(
      signedInAs(admin),
      serveList([ppn12]),
      http.put('/api/v1/tax-codes/{taxCodeId}', ({ response }) => {
        server.use(broken);
        return response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        });
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/tax-codes');
    await screen.findByText('PPN12', { selector: 'td > span' });

    await user.click(
      within(row('PPN12')).getByRole('button', {
        name: messages.masterRecords.editRow(ppn12.name),
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('PPN12') });
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText(text.conflict)).toBeInTheDocument();
  });
});

describe('Dialog master yang sudah diubah', () => {
  type User = ReturnType<typeof userEvent.setup>;

  const name = () => screen.getByLabelText(text.nameLabel);
  const dialogGone = () => {
    expect(screen.queryByLabelText(text.nameLabel)).not.toBeInTheDocument();
  };

  async function openAdd() {
    server.use(signedInAs(admin), serveList([ppn12]));
    const user = userEvent.setup();
    renderApp('/finance/tax-codes');
    await screen.findByText('PPN12', { selector: 'td > span' });
    await user.click(screen.getByRole('button', { name: text.add }));
    await screen.findByLabelText(text.nameLabel);
    return user;
  }

  const closings = [
    { way: 'Escape', close: (user: User) => user.keyboard('{Escape}') },
    {
      way: 'klik di luar dialog',
      close: async (user: User) => {
        const outside = name().closest('.ant-modal-wrap');
        if (outside === null) {
          throw new Error('the dialog has nothing around it');
        }
        await user.click(outside);
      },
    },
    {
      way: 'tombol tutup',
      close: (user: User) => user.click(screen.getByRole('button', { name: 'Tutup' })),
    },
    {
      way: 'Batal',
      close: (user: User) => user.click(screen.getByRole('button', { name: text.cancel })),
    },
  ];

  it.each(closings)('bertanya pada $way sebelum isiannya hilang', async ({ close }) => {
    const user = await openAdd();
    await user.type(name(), 'PPN baru');

    await close(user);
    expect(await unsavedQuestion()).toHaveTextContent(messages.unsavedChanges.body);
    await answer(user, 'stay');

    await waitFor(expectNoQuestion);
    expect(name()).toHaveValue('PPN baru');

    await close(user);
    await answer(user, 'discard');

    await waitFor(dialogGone);
  });

  it.each(closings)('langsung menutup pada $way bila belum diubah', async ({ close }) => {
    const user = await openAdd();
    await user.type(name(), 'x{Backspace}');

    await close(user);

    await waitFor(dialogGone);
    expectNoQuestion();
  });

  it('langsung menutup Ubah yang isiannya hanya dimasuki lalu ditinggalkan', async () => {
    server.use(signedInAs(admin), serveList([ppn12]));
    const user = userEvent.setup();
    renderApp('/finance/tax-codes');
    await screen.findByText('PPN12', { selector: 'td > span' });
    await user.click(
      within(row('PPN12')).getByRole('button', {
        name: messages.masterRecords.editRow(ppn12.name),
      }),
    );
    await screen.findByLabelText(text.nameLabel);
    await user.click(name());
    await user.tab();
    await user.tab();
    await user.tab();

    await user.keyboard('{Escape}');

    await waitFor(dialogGone);
    expectNoQuestion();
  });

  /** Ubah PPN12 with its name changed, sent to a server that has yet to answer. */
  async function saveHeld(from = '/finance/tax-codes') {
    const held = deferred();
    server.use(
      signedInAs(admin),
      serveList([ppn12]),
      http.get('/api/v1/cost-centers', ({ response }) =>
        response(200).json({ items: [], total: 0 }),
      ),
      http.put('/api/v1/tax-codes/{taxCodeId}', async ({ response }) => {
        await held.promise;
        return response(200).json({ ...ppn12, version: 4 });
      }),
    );
    const user = userEvent.setup();
    const { queryClient } = renderApp(from);
    if (from !== '/finance/tax-codes') {
      await visit(user, messages.nav.finance, messages.nav.taxCodes);
    }
    await screen.findByText('PPN12', { selector: 'td > span' });
    await user.click(
      within(row('PPN12')).getByRole('button', {
        name: messages.masterRecords.editRow(ppn12.name),
      }),
    );
    await user.type(await screen.findByLabelText(text.nameLabel), ' baru');
    await user.click(screen.getByRole('button', { name: text.submit }));
    const finish = async () => {
      held.resolve();
      await waitFor(() => {
        expect(queryClient.isMutating()).toBe(0);
      });
    };
    return { user, finish };
  }

  it('meneruskan tombol kembali yang ditanyakan bila simpanannya lalu berhasil', async () => {
    const { finish } = await saveHeld('/finance/cost-centers');
    window.history.back();
    await unsavedQuestion();

    await finish();

    expect(
      await screen.findByRole('heading', { name: messages.costCenters.title }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/finance/cost-centers');
    expectNoQuestion();
  });

  it('tidak ditutup oleh simpanan dialog sebelumnya yang isiannya sudah dibuang', async () => {
    const { user, finish } = await saveHeld();
    await user.click(screen.getByRole('button', { name: text.cancel }));
    await answer(user, 'discard');
    await user.click(screen.getByRole('button', { name: text.add }));
    await user.type(await screen.findByLabelText(text.nameLabel), 'PPN lain');

    await finish();

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(name()).toHaveValue('PPN lain');
  });

  it('bertanya pada tombol kembali peramban', async () => {
    server.use(
      signedInAs(admin),
      serveList([ppn12]),
      http.get('/api/v1/cost-centers', ({ response }) =>
        response(200).json({ items: [], total: 0 }),
      ),
    );
    const user = userEvent.setup();
    renderApp('/finance/cost-centers');
    await visit(user, messages.nav.finance, messages.nav.taxCodes);
    await user.click(await screen.findByRole('button', { name: text.add }));
    await user.type(await screen.findByLabelText(text.nameLabel), 'PPN baru');

    window.history.back();
    await answer(user, 'stay');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/finance/tax-codes');
    });
    expect(name()).toHaveValue('PPN baru');

    window.history.back();
    await answer(user, 'discard');

    await waitFor(dialogGone);
    expect(window.location.pathname).toBe('/finance/cost-centers');
  });
});

describe('Izin yang dicabut selagi halaman terbuka', () => {
  const refused = () => HttpResponse.json(permissionDenied, { status: 403 });

  async function saveRefused(after: Parameters<typeof revocablePermissions>[1]) {
    const me = revocablePermissions(admin, after);
    server.use(
      me.handler,
      serveList([ppn12]),
      http.put('/api/v1/tax-codes/{taxCodeId}', ({ response }) => {
        me.revoke();
        return response.untyped(refused());
      }),
    );
    const user = userEvent.setup();
    // Fresh for good, so only what a refusal invalidates is read again.
    const { queryClient } = renderApp('/finance/tax-codes', { staleTime: Infinity });
    await screen.findByText('PPN12', { selector: 'td > span' });
    await user.click(
      within(row('PPN12')).getByRole('button', {
        name: messages.masterRecords.editRow(ppn12.name),
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('PPN12') });
    await user.type(within(dialog).getByLabelText(text.nameLabel), ' baru');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    return { me, queryClient, dialog };
  }

  it('menjelaskan simpan yang ditolak dan membaca /me tepat sekali lagi', async () => {
    const { me, queryClient, dialog } = await saveRefused(() => without(admin, 'tax_code.update'));

    expect(await within(dialog).findByText(messages.noPermission)).toBeInTheDocument();
    expect(within(dialog).queryByText(text.saveFailed)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    expect(me.reads()).toBe(2);
    expect(
      screen.queryByRole('button', { name: messages.masterRecords.editRow(ppn12.name) }),
    ).not.toBeInTheDocument();
  });

  it('tidak membaca /me berulang bila /me ikut ditolak', async () => {
    // The refusals stop at the fifth read: a loop would otherwise never let the test end.
    let refusals = 0;
    const { me, queryClient, dialog } = await saveRefused(() =>
      (refusals += 1) < 5 ? refused() : admin,
    );

    expect(await within(dialog).findByText(messages.noPermission)).toBeInTheDocument();
    await waitFor(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    expect(me.reads()).toBe(2);
  });

  it('mengganti halaman yang Izin bacanya juga hilang, tanpa bertanya soal isiannya', async () => {
    await saveRefused(() => without(admin, 'tax_code.read', 'tax_code.update'));

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('membaca /me lagi juga bila query yang ditolak', async () => {
    const me = revocablePermissions(admin, () => without(admin, 'tax_code.read'));
    server.use(
      me.handler,
      http.get('/api/v1/tax-codes', ({ response }) => {
        me.revoke();
        return response.untyped(refused());
      }),
    );
    renderApp('/finance/tax-codes', { staleTime: Infinity });

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    await waitFor(() => {
      expect(me.reads()).toBe(2);
    });
  });

  // Of the queries that are retried at all, /me is the one the server can refuse.
  it('tidak mengulang permintaan yang ditolak', async () => {
    const me = revocablePermissions(admin, refused);
    me.revoke();
    server.use(me.handler);
    renderApp('/finance/tax-codes', { retry: 1 });

    // Longer than the wait before a retry.
    expect(
      await screen.findByText(messages.noPermission, undefined, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(me.reads()).toBe(1);
  });
});

describe('Dialog Vendor', () => {
  const vendorText = messages.vendors;

  async function openAddVendor() {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/vendors', ({ response }) => response(200).json({ items: [], total: 0 })),
      http.get('/api/v1/vendors/form-options', ({ response }) =>
        response(200).json({ payment_terms: [] }),
      ),
    );
    const user = userEvent.setup();
    renderApp('/purchasing/vendors');
    await user.click(await screen.findByRole('button', { name: vendorText.add }));
    const dialog = await screen.findByRole('dialog', { name: vendorText.addTitle });
    return { user, dialog };
  }

  it('memfokuskan Kode saat Tambah dibuka, dan isian salah pertama saat simpan ditahan', async () => {
    const { user, dialog } = await openAddVendor();
    const code = within(dialog).getByLabelText(vendorText.codeLabel);
    await waitFor(() => {
      expect(code).toHaveFocus();
    });

    await user.type(code, 'MT-01');
    await user.click(within(dialog).getByRole('button', { name: vendorText.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(vendorText.nameLabel)).toHaveFocus();
    });
  });
});
