import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http as anyRequest } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Me, PaymentTermRef, Vendor } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, signedInAs, vendorReader, warehouseStaff } from '../test/auth';
import { deferred } from '../test/deferred';
import { idr, net30, net45, noListSummary } from '../test/fixtures';
import { findMainMenu, menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { expectRequired } from '../test/required';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';

const text = messages.vendors;

const mitraNpwp = '0012345678901000';

// Deactivated after Budi took it: still theirs, but no one else may take it.
const tunai: PaymentTermRef = {
  id: '0190f1d2-0000-7000-8000-0000000d0002',
  name: 'Tunai',
  net_days: 0,
};

function vendor(fields: Partial<Vendor> & Pick<Vendor, 'id' | 'code' | 'name'>): Vendor {
  return {
    vendor_type: 'COMPANY',
    is_pkp: false,
    payment_term: net30,
    is_active: true,
    version: 1,
    created_at: '2026-11-01T03:00:00Z',
    created_by: { id: admin.id, email: admin.email, name: admin.name },
    updated_at: '2026-12-01T03:00:00Z',
    updated_by: { id: admin.id, email: admin.email, name: admin.name },
    ...fields,
  };
}

const mitra = vendor({
  id: '0190f1d2-0000-7000-8000-0000000f0001',
  code: 'MT-01',
  name: 'PT Mitra Teknik',
  npwp: mitraNpwp,
  nitku: `${mitraNpwp}000000`,
  is_pkp: true,
  address: 'Jl. Raya Bekasi 5',
  bank_name: 'BCA',
  bank_account_number: '1234567890',
  bank_account_holder: 'PT Mitra Teknik',
  version: 3,
});
const budi = vendor({
  id: '0190f1d2-0000-7000-8000-0000000f0002',
  code: 'BUDI',
  name: 'Budi Santoso',
  vendor_type: 'INDIVIDUAL',
  payment_term: tunai,
  is_active: false,
});

function serveList(items: Vendor[]) {
  const queries: URLSearchParams[] = [];
  const handler = http.get('/api/v1/vendors', ({ request, response }) => {
    queries.push(new URL(request.url).searchParams);
    return response(200).json({ items, total: items.length });
  });
  return { handler, queries };
}

async function openVendorsAs(me = admin, items = [mitra, budi]) {
  const list = serveList(items);
  server.use(
    signedInAs(me),
    list.handler,
    http.get('/api/v1/vendors/form-options', ({ response }) =>
      response(200).json({ payment_terms: [net30, net45] }),
    ),
    http.get('/api/v1/vendors/{vendorId}', ({ params, response }) => {
      const found = items.find(({ id }) => id === params.vendorId);
      return response(200).json(found ?? mitra);
    }),
  );
  const user = userEvent.setup();
  renderApp('/purchasing/vendors');
  await screen.findByRole('heading', { name: text.title });
  // The title shows while the list loads; the records are in once it counts them.
  await screen.findByText(items.length === 0 ? text.empty : text.total(items.length));
  return { user, queries: list.queries };
}

/** A queue of the Tagihan of one Vendor: its count and what is left of them, at the list's foot. */
function serveDebts(party: string, queues: Record<string, [number, string]>) {
  return anyRequest.get('*/api/v1/ap-bills', ({ request }) => {
    const query = new URL(request.url).searchParams;
    const [total, outstanding] = queues[query.get('queue') ?? ''] ?? [0, '0'];
    return query.get('vendor_id') === party
      ? HttpResponse.json({
          items: total > 0 ? [{ currency: idr }] : [],
          total,
          summary: {
            ...noListSummary,
            posted: { count: total, total: outstanding, outstanding },
          },
        })
      : undefined;
  });
}

// The record page asks what is still owed; a test about the figures answers for itself.
beforeEach(() => {
  server.use(serveDebts(mitra.id, {}));
});

function row(code: string): HTMLElement {
  const tr = screen.getByText(code, { selector: 'td span' }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

async function openAdd(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('link', { name: text.add }));
  return screen.findByRole('form', { name: text.addTitle });
}

async function openEdit(user: ReturnType<typeof userEvent.setup>, v: Vendor) {
  await user.click(
    within(row(v.code)).getByRole('link', { name: messages.masterRecords.editRow(v.code) }),
  );
  return screen.findByRole('form', { name: text.editTitle(v.code) });
}

describe('Vendor', () => {
  it('tampil di menu Pembelian beserta jenis, NPWP, PKP, dan termin pembayaran', async () => {
    const { queries } = await openVendorsAs();

    expect(await menuEntry(messages.nav.purchasing, messages.nav.vendors)).toBeInTheDocument();
    const mt = within(row('MT-01'));
    expect(mt.getByText(text.types.COMPANY)).toBeInTheDocument();
    expect(mt.getByText(mitraNpwp)).toBeInTheDocument();
    expect(mt.getByText(text.pkpYes)).toBeInTheDocument();
    expect(mt.getByText('Net 30')).toBeInTheDocument();
    const personal = within(row('BUDI'));
    expect(personal.getByText(text.types.INDIVIDUAL)).toBeInTheDocument();
    expect(personal.getByText(text.noNpwp)).toBeInTheDocument();
    expect(personal.getByText(text.pkpNo)).toBeInTheDocument();
    expect(personal.getByText(text.inactive)).toBeInTheDocument();
    expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({ page: '1', page_size: '50' });
  });

  it('mencari dan menyaring dari halaman pertama', async () => {
    const { user, queries } = await openVendorsAs();

    await user.click(
      within(screen.getByRole('radiogroup', { name: messages.statusFilter.label })).getByText(
        messages.statusFilter.active,
      ),
    );
    await user.type(screen.getByRole('searchbox', { name: text.searchLabel }), ' mitra {Enter}');

    await waitFor(() => {
      expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({
        page: '1',
        page_size: '50',
        is_active: 'true',
        search: 'mitra',
      });
    });
  });

  it('tidak tampil bagi User tanpa vendor.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/purchasing/vendors');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      within(await findMainMenu()).queryByRole('button', { name: messages.nav.purchasing }),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol tambah dan ubah kepada pemegang Permission-nya', async () => {
    await openVendorsAs(vendorReader);

    expect(within(row('MT-01')).getByText(mitraNpwp)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: text.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Ubah / })).not.toBeInTheDocument();
  });

  it('menandai isian wajib di halaman Tambah', async () => {
    const { user } = await openVendorsAs();

    const form = await openAdd(user);

    expectRequired(
      form,
      [text.codeLabel, text.nameLabel, text.typeLabel, text.paymentTermLabel],
      [
        text.npwpLabel,
        text.nitkuLabel,
        text.addressLabel,
        text.bankNameLabel,
        text.accountNumberLabel,
        text.accountHolderLabel,
      ],
    );
  });

  it('menambah Vendor PKP dengan rekening bank dan Termin yang dipilih dari yang aktif', async () => {
    let sent: unknown;
    server.use(
      http.post('/api/v1/vendors', async ({ request, response }) => {
        sent = await request.json();
        return response(201).json(mitra);
      }),
    );
    const { user } = await openVendorsAs(admin, []);

    const form = await openAdd(user);
    await user.type(within(form).getByLabelText(text.codeLabel), 'MT-01');
    await user.type(within(form).getByLabelText(text.nameLabel), 'PT Mitra Teknik');
    await chooseOption(user, form, text.typeLabel, text.types.COMPANY);
    await user.type(within(form).getByLabelText(text.npwpLabel), mitraNpwp);
    await user.type(within(form).getByLabelText(text.nitkuLabel), `${mitraNpwp}000000`);
    await user.click(within(form).getByRole('checkbox', { name: text.pkpLabel }));
    await user.type(within(form).getByLabelText(text.addressLabel), 'Jl. Raya Bekasi 5');
    await chooseOption(user, form, text.paymentTermLabel, 'Net 45');
    await user.type(within(form).getByLabelText(text.bankNameLabel), 'BCA');
    await user.type(within(form).getByLabelText(text.accountNumberLabel), '1234567890');
    await user.type(within(form).getByLabelText(text.accountHolderLabel), 'PT Mitra Teknik');
    await user.click(within(form).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({
      code: 'MT-01',
      name: 'PT Mitra Teknik',
      vendor_type: 'COMPANY',
      npwp: mitraNpwp,
      nitku: `${mitraNpwp}000000`,
      is_pkp: true,
      address: 'Jl. Raya Bekasi 5',
      payment_term_id: net45.id,
      bank_name: 'BCA',
      bank_account_number: '1234567890',
      bank_account_holder: 'PT Mitra Teknik',
    });
  });

  it('mengubah Vendor tanpa Kodenya, dengan version yang dibuka, sambil mempertahankan Termin nonaktifnya', async () => {
    let sent: unknown;
    server.use(
      http.put('/api/v1/vendors/{vendorId}', async ({ request, response }) => {
        sent = await request.json();
        return response(200).json(budi);
      }),
    );
    const { user } = await openVendorsAs();

    const form = await openEdit(user, budi);
    expect(within(form).getByLabelText(text.codeLabel)).toBeDisabled();
    await user.click(within(form).getByRole('checkbox', { name: text.activeLabel }));
    await user.click(within(form).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({
      name: 'Budi Santoso',
      vendor_type: 'INDIVIDUAL',
      npwp: '',
      nitku: '',
      is_pkp: false,
      address: '',
      payment_term_id: tunai.id,
      bank_name: '',
      bank_account_number: '',
      bank_account_holder: '',
      is_active: true,
      version: 1,
    });
  });

  it('menahan PKP tanpa NPWP, dan PKP serta NPWP dapat dilepas lagi', async () => {
    let sent: unknown;
    server.use(
      http.put('/api/v1/vendors/{vendorId}', async ({ request, response }) => {
        sent = await request.json();
        return response(200).json({ ...mitra, version: 4 });
      }),
    );
    const { user } = await openVendorsAs();

    const form = await openEdit(user, mitra);
    await user.clear(within(form).getByLabelText(text.npwpLabel));
    await user.clear(within(form).getByLabelText(text.nitkuLabel));
    await user.click(within(form).getByRole('button', { name: text.submit }));

    const pkp = within(form).getByRole('checkbox', { name: text.pkpLabel });
    await waitFor(() => {
      expect(pkp).toHaveAccessibleDescription(`${text.pkpHelp} ${text.pkpWithoutNpwp}`);
    });
    expect(pkp).toHaveFocus();
    expect(sent).toBeUndefined();

    await user.click(pkp);
    await user.click(within(form).getByRole('button', { name: text.submit }));
    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toMatchObject({ npwp: '', is_pkp: false, version: 3 });
  });

  it('menahan rekening bank yang hanya sebagian diisi, Jenis yang kosong, dan NITKU yang tidak sesuai', async () => {
    let posts = 0;
    server.use(
      http.post('/api/v1/vendors', ({ response }) => {
        posts += 1;
        return response(201).json(mitra);
      }),
    );
    const { user } = await openVendorsAs(admin, []);

    const form = await openAdd(user);
    await user.type(within(form).getByLabelText(text.codeLabel), 'X');
    await user.type(within(form).getByLabelText(text.nameLabel), 'Salah');
    await user.type(within(form).getByLabelText(text.nitkuLabel), `${mitraNpwp}000000`);
    await user.type(within(form).getByLabelText(text.accountNumberLabel), '12-3');
    await user.click(within(form).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(form).getByLabelText(text.bankNameLabel)).toHaveAccessibleDescription(
        text.bankIncomplete,
      );
    });
    expect(within(form).getByLabelText(text.accountNumberLabel)).toHaveAccessibleDescription(
      text.accountNumberDigits,
    );
    expect(within(form).getByLabelText(text.accountHolderLabel)).toHaveAccessibleDescription(
      text.bankIncomplete,
    );
    expect(within(form).getByLabelText(text.nitkuLabel)).toHaveAccessibleDescription(
      text.nitkuWithoutNpwp,
    );
    expect(
      within(form).getByRole('combobox', { name: text.typeLabel }),
    ).toHaveAccessibleDescription(`${text.typePlaceholder} ${text.typeRequired}`);
    expect(posts).toBe(0);
  });

  it('mencabut pesan PKP dan rekening bank begitu isiannya diperbaiki, tanpa menekan Simpan lagi', async () => {
    const { user } = await openVendorsAs(admin, []);

    const form = await openAdd(user);
    await user.click(within(form).getByRole('checkbox', { name: text.pkpLabel }));
    await user.type(within(form).getByLabelText(text.bankNameLabel), 'BCA');
    await user.click(within(form).getByRole('button', { name: text.submit }));
    const pkp = within(form).getByRole('checkbox', { name: text.pkpLabel });
    const number = within(form).getByLabelText(text.accountNumberLabel);
    await waitFor(() => {
      expect(pkp).toHaveAccessibleDescription(`${text.pkpHelp} ${text.pkpWithoutNpwp}`);
    });
    expect(number).toHaveAccessibleDescription(text.bankIncomplete);

    await user.type(within(form).getByLabelText(text.npwpLabel), mitraNpwp);
    await user.clear(within(form).getByLabelText(text.bankNameLabel));

    await waitFor(() => {
      expect(pkp).toHaveAccessibleDescription(text.pkpHelp);
    });
    expect(number).toHaveAccessibleDescription('');
    expect(within(form).getByLabelText(text.accountHolderLabel)).toHaveAccessibleDescription('');
  });
});

describe('Halaman Vendor', () => {
  it('memfokuskan Kode saat Tambah dibuka, dan isian salah pertama saat simpan ditahan', async () => {
    const { user } = await openVendorsAs();
    const form = await openAdd(user);
    const code = within(form).getByLabelText(text.codeLabel);
    await waitFor(() => {
      expect(code).toHaveFocus();
    });

    await user.type(code, 'MT-02');
    await user.click(within(form).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(form).getByLabelText(text.nameLabel)).toHaveFocus();
    });
  });

  it('memfokuskan Nama saat halaman Vendor yang ada dibuka, bukan Kode yang terkunci', async () => {
    const { user } = await openVendorsAs();

    const form = await openEdit(user, mitra);

    await waitFor(() => {
      expect(within(form).getByLabelText(text.nameLabel)).toHaveFocus();
    });
  });

  it('menyimpan dengan Ctrl S lalu kembali ke daftar', async () => {
    let posts = 0;
    server.use(
      http.put('/api/v1/vendors/{vendorId}', ({ response }) => {
        posts += 1;
        return response(200).json({ ...mitra, version: 4 });
      }),
    );
    const { user } = await openVendorsAs();
    await openEdit(user, mitra);

    await user.keyboard('{Control>}s{/Control}');

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(window.location.pathname).toBe('/purchasing/vendors');
    expect(posts).toBe(1);
  });
});

describe('Halaman Vendor: Utang', () => {
  const debts = messages.partyDebts;

  const card = () => screen.findByRole('region', { name: debts.payable });
  /** The figure written under `label`. */
  const figure = (region: HTMLElement, label: string) =>
    within(region).getByText(label, { selector: 'dt' }).nextElementSibling;

  it('menulis Belum lunas dan Lewat jatuh tempo sama dengan daftar yang dibukanya', async () => {
    const { user } = await openVendorsAs();
    server.use(serveDebts(mitra.id, { OPEN: [2, '8000000'], OVERDUE: [0, '0'] }));
    await openEdit(user, mitra);

    const region = await card();
    await waitFor(() => {
      expect(figure(region, debts.unpaid)).toHaveTextContent('8.000.000,00');
    });
    expect(figure(region, debts.overdue)).toHaveTextContent('0,00');
    const open = within(region).getByRole('link', { name: debts.bills(2) });
    expect(open.getAttribute('href')).toContain(`vendor_id=${mitra.id}`);
    expect(open.getAttribute('href')).toContain('queue=OPEN');
    // Nothing is overdue, so there is no list to open.
    expect(within(region).getAllByRole('link')).toHaveLength(1);
  });

  it('menulis 0,00, bukan 0, bagi Vendor yang belum punya Tagihan', async () => {
    const { user } = await openVendorsAs();
    // Nothing of this Vendor says the Currency, so any Tagihan does.
    server.use(
      anyRequest.get('*/api/v1/ap-bills', ({ request }) => {
        const own = new URL(request.url).searchParams.has('vendor_id');
        return HttpResponse.json({
          items: own ? [] : [{ currency: idr }],
          total: own ? 0 : 1,
          summary: { ...noListSummary, posted: { count: 0, total: '0', outstanding: '0' } },
        });
      }),
    );
    await openEdit(user, mitra);

    const region = await card();
    await waitFor(() => {
      expect(figure(region, debts.unpaid)).toHaveTextContent('0,00');
    });
    expect(figure(region, debts.overdue)).toHaveTextContent('0,00');
  });

  it('tidak ada bagi User yang tidak boleh membaca Tagihan Vendor', async () => {
    const editor: Me = { ...vendorReader, permissions: ['vendor.read', 'vendor.update'] };
    const { user } = await openVendorsAs(editor);
    await openEdit(user, mitra);

    expect(screen.queryByRole('region', { name: debts.payable })).not.toBeInTheDocument();
  });

  it('tetap menawarkan Coba lagi selama dimuat ulang', async () => {
    const { user } = await openVendorsAs();
    server.use(anyRequest.get('*/api/v1/ap-bills', () => new HttpResponse(null, { status: 500 })));
    await openEdit(user, mitra);
    const region = await card();
    await within(region).findByText(debts.loadFailed);

    const reload = deferred();
    server.use(
      anyRequest.get('*/api/v1/ap-bills', async () => {
        await reload.promise;
        return new HttpResponse(null, { status: 500 });
      }),
    );
    const retry = within(region).getByRole('button', { name: messages.retry });
    await user.click(retry);

    await waitFor(() => {
      expect(retry).toHaveClass('ant-btn-loading');
    });
    expect(within(region).getByText(debts.loadFailed)).toBeInTheDocument();
    reload.resolve();
  });
});
