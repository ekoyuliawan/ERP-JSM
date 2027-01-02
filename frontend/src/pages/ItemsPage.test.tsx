import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { Item, ItemFormOptions } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, itemReader, signedInAs, warehouseStaff } from '../test/auth';
import { account, ppn12, revenue } from '../test/fixtures';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { retryButton } from '../test/retryButton';
import { expectRequired } from '../test/required';
import { http, server } from '../test/server';

const text = messages.items;

const feeRevenue = account('4102', 'Pendapatan Fee');
const closedRevenue = account('4103', 'Pendapatan Lama');

const formOptions: ItemFormOptions = {
  revenue_accounts: [revenue, feeRevenue],
  tax_codes: [ppn12],
};

function item(fields: Partial<Item> & Pick<Item, 'id' | 'code' | 'name'>): Item {
  return {
    item_type: 'SERVICE',
    unit: 'Orang',
    is_active: true,
    version: 1,
    updated_at: '2026-12-01T03:00:00Z',
    updated_by: { id: admin.id, email: admin.email, name: admin.name },
    ...fields,
  };
}

const outsourcing = item({
  id: '0190f1d2-0000-7000-8000-0000000d0001',
  code: 'OS-01',
  name: 'Jasa Outsourcing Tenaga Kerja',
  revenue_account: revenue,
  default_tax_code: ppn12,
  version: 3,
});
// Its Account was deactivated after it was saved, so the form no longer offers it.
const fee = item({
  id: '0190f1d2-0000-7000-8000-0000000d0002',
  code: 'FEE',
  name: 'Management Fee',
  unit: 'Bulan',
  revenue_account: closedRevenue,
  is_active: false,
});

function serveList(items: Item[]) {
  const queries: URLSearchParams[] = [];
  const handler = http.get('/api/v1/items', ({ request, response }) => {
    queries.push(new URL(request.url).searchParams);
    return response(200).json({ items, total: items.length });
  });
  return { handler, queries };
}

async function openItemsAs(me = admin, items = [fee, outsourcing]) {
  const list = serveList(items);
  server.use(
    signedInAs(me),
    list.handler,
    http.get('/api/v1/items/form-options', ({ response }) => response(200).json(formOptions)),
  );
  const user = userEvent.setup();
  renderApp('/sales/items');
  await screen.findByRole('heading', { name: text.title });
  // The title shows while the list loads; the records are in once it counts them.
  await screen.findByText(items.length === 0 ? text.empty : text.total(items.length));
  return { user, queries: list.queries };
}

function row(code: string): HTMLElement {
  const tr = screen.getByText(code, { selector: 'td span' }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

async function choose(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  label: string,
  option: string,
) {
  await user.click(within(dialog).getByRole('combobox', { name: label }));
  const options = (await screen.findAllByTitle(option)).filter((element) =>
    element.classList.contains('ant-select-item-option'),
  );
  const target = options.at(-1);
  if (target === undefined) {
    throw new Error(`no option ${option}`);
  }
  await user.click(target);
}

describe('Barang & Jasa', () => {
  it('menandai isian wajib di dialog Tambah', async () => {
    const { user } = await openItemsAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });

    expectRequired(
      dialog,
      [text.codeLabel, text.nameLabel, text.unitLabel, text.revenueAccountLabel],
      [text.defaultTaxCodeLabel],
    );
  });

  it('menampilkan satuan, Akun Pendapatan, dan Kode Pajak default di menu Penjualan', async () => {
    const { queries } = await openItemsAs();

    expect(await menuEntry(messages.nav.sales, messages.nav.items)).toBeInTheDocument();
    const os = within(row('OS-01'));
    expect(os.getByText('Jasa')).toBeInTheDocument();
    expect(os.getByText('Orang')).toBeInTheDocument();
    expect(os.getByText('4101 — Pendapatan Jasa')).toBeInTheDocument();
    expect(os.getByText('PPN12')).toBeInTheDocument();
    expect(os.getByText(text.active)).toBeInTheDocument();
    const feeRow = within(row('FEE'));
    expect(feeRow.getByText(text.noTaxCode)).toBeInTheDocument();
    expect(feeRow.getByText(text.inactive)).toBeInTheDocument();
    expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({ page: '1', page_size: '50' });
  });

  it('mencari dari halaman pertama', async () => {
    const { user, queries } = await openItemsAs();

    await user.type(
      screen.getByRole('searchbox', { name: text.searchLabel }),
      ' outsourcing {Enter}',
    );

    await waitFor(() => {
      expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({
        page: '1',
        page_size: '50',
        search: 'outsourcing',
      });
    });
  });

  it('tidak tampil bagi User tanpa item.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/sales/items');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(await menuEntry(messages.nav.sales, messages.nav.items)).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol tambah dan ubah kepada pemegang Permission-nya', async () => {
    await openItemsAs(itemReader);

    expect(within(row('OS-01')).getByText('Orang')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Ubah / })).not.toBeInTheDocument();
  });

  it('menambah Barang/Jasa beserta Akun Pendapatan dan Kode Pajak default dalam satu form', async () => {
    let sent: unknown;
    server.use(
      http.post('/api/v1/items', async ({ request, response }) => {
        sent = await request.json();
        return response(201).json(outsourcing);
      }),
    );
    const { user } = await openItemsAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(await within(dialog).findByLabelText(text.codeLabel), 'OS-01');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Jasa Outsourcing Tenaga Kerja');
    await user.type(within(dialog).getByLabelText(text.unitLabel), 'Orang');
    await choose(user, dialog, text.revenueAccountLabel, '4101 — Pendapatan Jasa');
    await choose(user, dialog, text.defaultTaxCodeLabel, 'PPN12 — PPN 12%');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({
      code: 'OS-01',
      name: 'Jasa Outsourcing Tenaga Kerja',
      unit: 'Orang',
      revenue_account_id: revenue.id,
      default_tax_code_id: ppn12.id,
    });
  });

  it('mewajibkan satuan dan Akun Pendapatan tanpa mengirim request', async () => {
    let requests = 0;
    server.use(
      http.post('/api/v1/items', ({ response }) => {
        requests += 1;
        return response(201).json(outsourcing);
      }),
    );
    const { user } = await openItemsAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(await within(dialog).findByLabelText(text.codeLabel), 'X');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Jasa');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.unitLabel)).toHaveAccessibleDescription(
        text.unitRequired,
      );
    });
    expect(
      within(dialog).getByRole('combobox', { name: text.revenueAccountLabel }),
    ).toHaveAccessibleDescription(
      `${text.revenueAccountPlaceholder} ${text.revenueAccountRequired}`,
    );
    expect(requests).toBe(0);
  });

  it('menampilkan Akun yang ditolak server di pilihan Akun Pendapatan', async () => {
    server.use(
      http.post('/api/v1/items', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [
            { field: 'revenue_account_id', message: 'harus Akun Detail aktif bertipe Pendapatan' },
          ],
        }),
      ),
    );
    const { user } = await openItemsAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(await within(dialog).findByLabelText(text.codeLabel), 'BARU');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Jasa');
    await user.type(within(dialog).getByLabelText(text.unitLabel), 'Paket');
    await choose(user, dialog, text.revenueAccountLabel, '4102 — Pendapatan Fee');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(
        within(dialog).getByRole('combobox', { name: text.revenueAccountLabel }),
      ).toHaveAccessibleDescription(
        '4102 — Pendapatan Fee Harus Akun Detail aktif bertipe Pendapatan',
      );
    });
  });

  it('mengubah selain kode dengan version-nya, dan melepas Kode Pajak default', async () => {
    let sent: unknown;
    server.use(
      http.put('/api/v1/items/{itemId}', async ({ request, response }) => {
        sent = await request.json();
        return response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        });
      }),
    );
    const { user } = await openItemsAs();

    await user.click(within(row('OS-01')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('OS-01') });
    expect(await within(dialog).findByLabelText(text.codeLabel)).toBeDisabled();
    const unit = within(dialog).getByLabelText(text.unitLabel);
    await user.clear(unit);
    await user.type(unit, 'Paket');
    await choose(user, dialog, text.revenueAccountLabel, '4102 — Pendapatan Fee');
    await user.click(within(dialog).getByRole('checkbox', { name: text.activeLabel }));
    // The clear icon of the default Tax Code appears when hovering its select.
    const taxCode = within(dialog).getByRole('combobox', { name: text.defaultTaxCodeLabel });
    const taxCodeSelect = taxCode.closest('.ant-select');
    if (!(taxCodeSelect instanceof HTMLElement)) {
      throw new Error('no Tax Code select');
    }
    await user.hover(taxCodeSelect);
    const clear = taxCodeSelect.querySelector('.ant-select-clear');
    if (!(clear instanceof HTMLElement)) {
      throw new Error('no clear icon');
    }
    await user.click(clear);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    // The list reloaded as it was: nothing newer to take into the dialog.
    expect(
      await within(dialog).findByText(`${text.conflict} ${messages.reopenForLatest}`),
    ).toBeInTheDocument();
    expect(sent).toEqual({
      name: 'Jasa Outsourcing Tenaga Kerja',
      unit: 'Paket',
      revenue_account_id: feeRevenue.id,
      is_active: false,
      version: 3,
    });
  });

  it('tetap menampilkan Akun Pendapatan nonaktif yang sudah dipilih', async () => {
    const { user } = await openItemsAs();

    await user.click(within(row('FEE')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('FEE') });

    expect(await within(dialog).findByTitle('4103 — Pendapatan Lama')).toBeInTheDocument();
  });

  it('menyebut batas 100 karakter di isian nama sebelum dikirim', async () => {
    const sent: unknown[] = [];
    server.use(
      http.put('/api/v1/items/{itemId}', async ({ request, response }) => {
        sent.push(await request.json());
        return response(200).json(outsourcing);
      }),
    );
    const { user } = await openItemsAs();

    await user.click(within(row('OS-01')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('OS-01') });
    const name = within(dialog).getByLabelText(text.nameLabel);
    await user.clear(name);
    await user.paste('n'.repeat(101));
    await user.tab();
    await waitFor(() => {
      expect(name).toHaveAccessibleDescription('Paling banyak 100 karakter');
    });
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    await user.clear(name);
    await user.paste('n'.repeat(100));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    // Only the second save reached the server.
    expect(sent).toEqual([expect.objectContaining({ name: 'n'.repeat(100) })]);
  });
});

describe('Barang & Jasa saat pilihan Akun Pendapatan dan Kode Pajak gagal dimuat', () => {
  async function openEditDialog() {
    const page = await openItemsAs();
    server.use(
      http.get('/api/v1/items/form-options', ({ response }) =>
        response.untyped(new Response(null, { status: 500 })),
      ),
    );
    await page.user.click(within(row('OS-01')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('OS-01') });
    await within(dialog).findByText(text.optionsFailed);
    return { ...page, dialog };
  }

  it.each([
    {
      field: 'revenue_account_id',
      label: text.revenueAccountLabel,
      chosen: '4101 — Pendapatan Jasa',
    },
    { field: 'default_tax_code_id', label: text.defaultTaxCodeLabel, chosen: 'PPN12 — PPN 12%' },
  ])('menampilkan penolakan server atas $label di isiannya dan memfokuskannya', async (refusal) => {
    server.use(
      http.put('/api/v1/items/{itemId}', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: refusal.field, message: 'sudah dinonaktifkan' }],
        }),
      ),
    );
    const { user, dialog } = await openEditDialog();

    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    const input = within(dialog).getByRole('combobox', { name: refusal.label });
    await waitFor(() => {
      expect(input).toHaveAccessibleDescription(`${refusal.chosen} Sudah dinonaktifkan`);
    });
    expect(input).toHaveFocus();
  });

  it('menampilkan keduanya dengan satu pesan gagal, dan Coba lagi memuat keduanya', async () => {
    const { user, dialog } = await openEditDialog();
    expect(within(dialog).getByTitle('4101 — Pendapatan Jasa')).toBeInTheDocument();
    expect(within(dialog).getByTitle(`${ppn12.code} — ${ppn12.name}`)).toBeInTheDocument();
    server.use(
      http.get('/api/v1/items/form-options', ({ response }) => response(200).json(formOptions)),
    );

    await user.click(retryButton());

    await waitFor(() => {
      expect(within(dialog).queryByText(text.optionsFailed)).not.toBeInTheDocument();
    });
    // The focus stays beside where Coba lagi was: the choice just above it.
    expect(within(dialog).getByRole('combobox', { name: text.defaultTaxCodeLabel })).toHaveFocus();
    await choose(user, dialog, text.revenueAccountLabel, '4102 — Pendapatan Fee');
    expect(within(dialog).getByTitle('4102 — Pendapatan Fee')).toBeInTheDocument();
  });
});
