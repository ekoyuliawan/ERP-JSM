import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { Customer } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, customerReader, signedInAs, warehouseStaff } from '../test/auth';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.customers;

const sinarNpwp = '0012345678901000';

function customer(fields: Partial<Customer> & Pick<Customer, 'id' | 'code' | 'name'>): Customer {
  return {
    billing_address: 'Jakarta',
    payment_term_days: 30,
    withholds_pph23: false,
    is_active: true,
    version: 1,
    updated_at: '2026-12-01T03:00:00Z',
    updated_by: { id: admin.id, email: admin.email },
    ...fields,
  };
}

const sinar = customer({
  id: '0190f1d2-0000-7000-8000-0000000c0001',
  code: 'SJ-JKT',
  name: 'PT Sinar Jaya',
  npwp: sinarNpwp,
  nitku: `${sinarNpwp}000000`,
  billing_address: 'Jl. Gatot Subroto 1, Jakarta',
  version: 3,
});
const cash = customer({
  id: '0190f1d2-0000-7000-8000-0000000c0002',
  code: 'TUNAI',
  name: 'Pembeli Tunai',
  payment_term_days: 0,
  is_active: false,
});

function serveList(items: Customer[]) {
  const queries: URLSearchParams[] = [];
  const handler = http.get('/api/v1/customers', ({ request, response }) => {
    queries.push(new URL(request.url).searchParams);
    return response(200).json({ items, total: items.length });
  });
  return { handler, queries };
}

async function openCustomersAs(me = admin, items = [sinar, cash]) {
  const list = serveList(items);
  server.use(signedInAs(me), list.handler);
  const user = userEvent.setup();
  renderApp('/sales/customers');
  await screen.findByRole('heading', { name: text.title });
  return { user, queries: list.queries };
}

// The filter is a button-style radio: Users click its label, the input itself is hidden.
function filterButton(name: string): HTMLElement {
  const label = screen.getByRole('radio', { name }).closest('label');
  if (label === null) {
    throw new Error(`no filter button ${name}`);
  }
  return label;
}

function row(code: string): HTMLElement {
  const tr = screen.getByText(code, { selector: 'td' }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

describe('Pelanggan', () => {
  it('menampilkan NPWP dan termin pembayaran di menu Penjualan', async () => {
    const { queries } = await openCustomersAs();

    expect(screen.getByRole('link', { name: messages.nav.customers })).toBeInTheDocument();
    expect(screen.getByText(messages.nav.sales)).toBeInTheDocument();
    const sj = within(row('SJ-JKT'));
    expect(sj.getByText(sinarNpwp)).toBeInTheDocument();
    expect(sj.getByText('30 hari')).toBeInTheDocument();
    expect(sj.getByText(text.active)).toBeInTheDocument();
    const tunai = within(row('TUNAI'));
    expect(tunai.getByText('Tunai')).toBeInTheDocument();
    expect(tunai.getByText(text.noNpwp)).toBeInTheDocument();
    expect(tunai.getByText(text.inactive)).toBeInTheDocument();
    expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({ page: '1', page_size: '50' });
  });

  it('mencari dan menyaring dari halaman pertama', async () => {
    const { user, queries } = await openCustomersAs();

    await user.click(filterButton(messages.statusFilter.active));
    await user.type(screen.getByRole('searchbox', { name: text.searchLabel }), ' sinar {Enter}');

    await waitFor(() => {
      expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({
        page: '1',
        page_size: '50',
        is_active: 'true',
        search: 'sinar',
      });
    });
  });

  it('tidak tampil bagi User tanpa customer.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/sales/customers');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: messages.nav.customers })).not.toBeInTheDocument();
    expect(screen.queryByText(messages.nav.sales)).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol tambah dan ubah kepada pemegang Permission-nya', async () => {
    await openCustomersAs(customerReader);

    expect(within(row('SJ-JKT')).getByText(sinarNpwp)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.edit })).not.toBeInTheDocument();
  });

  it('menambah Pelanggan dengan termin pembayaran sebagai angka', async () => {
    let sent: unknown;
    server.use(
      http.post('/api/v1/customers', async ({ request, response }) => {
        sent = await request.json();
        return response(201).json(sinar);
      }),
    );
    const { user } = await openCustomersAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'SJ-JKT');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'PT Sinar Jaya');
    await user.type(within(dialog).getByLabelText(text.npwpLabel), sinarNpwp);
    await user.type(within(dialog).getByLabelText(text.nitkuLabel), `${sinarNpwp}000000`);
    await user.type(within(dialog).getByLabelText(text.billingAddressLabel), 'Jakarta');
    const term = within(dialog).getByLabelText(text.paymentTermLabel);
    await user.clear(term);
    await user.type(term, '45');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({
      code: 'SJ-JKT',
      name: 'PT Sinar Jaya',
      npwp: sinarNpwp,
      nitku: `${sinarNpwp}000000`,
      billing_address: 'Jakarta',
      payment_term_days: 45,
      withholds_pph23: false,
    });
  });

  it('menandai Pelanggan sebagai Pemotong PPh 23, dan mengubah tandanya dari Pelanggan yang tersimpan', async () => {
    const sent: unknown[] = [];
    server.use(
      http.post('/api/v1/customers', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(sinar);
      }),
      http.put('/api/v1/customers/{customerId}', async ({ request, response }) => {
        sent.push(await request.json());
        return response(200).json({ ...sinar, withholds_pph23: false, version: 4 });
      }),
    );
    const { user } = await openCustomersAs(admin, [{ ...sinar, withholds_pph23: true }, cash]);
    expect(within(row('SJ-JKT')).getByText(text.withholdsPph23Yes)).toBeInTheDocument();
    expect(within(row('TUNAI')).getByText(text.withholdsPph23No)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: text.add }));
    let dialog = await screen.findByRole('dialog', { name: text.addTitle });
    expect(
      within(dialog).getByRole('checkbox', { name: text.withholdsPph23Label }),
    ).not.toBeChecked();
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'BARU');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'PT Baru');
    await user.type(within(dialog).getByLabelText(text.billingAddressLabel), 'Jakarta');
    await user.click(within(dialog).getByRole('checkbox', { name: text.withholdsPph23Label }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    expect(await screen.findByText(text.saved)).toBeInTheDocument();

    await user.click(within(row('SJ-JKT')).getByRole('button', { name: text.edit }));
    dialog = await screen.findByRole('dialog', { name: text.editTitle('SJ-JKT') });
    const mark = within(dialog).getByRole('checkbox', { name: text.withholdsPph23Label });
    expect(mark).toBeChecked();
    await user.click(mark);
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[0]).toMatchObject({ code: 'BARU', withholds_pph23: true });
    expect(sent[1]).toMatchObject({ withholds_pph23: false, version: 3 });
  });

  it('menahan NPWP, NITKU, dan termin yang tidak sah tanpa mengirim request', async () => {
    let requests = 0;
    server.use(
      http.post('/api/v1/customers', ({ response }) => {
        requests += 1;
        return response(201).json(sinar);
      }),
    );
    const { user } = await openCustomersAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    let dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'X');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Salah');
    await user.type(within(dialog).getByLabelText(text.npwpLabel), '123');
    await user.type(within(dialog).getByLabelText(text.billingAddressLabel), 'Jakarta');
    const term = within(dialog).getByLabelText(text.paymentTermLabel);
    await user.clear(term);
    await user.type(term, '366');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.npwpLabel)).toHaveAccessibleDescription(
        text.npwpInvalid,
      );
    });
    expect(within(dialog).getByLabelText(text.paymentTermLabel)).toHaveAccessibleDescription(
      text.paymentTermInvalid,
    );

    await user.click(within(dialog).getByRole('button', { name: text.cancel }));
    await user.click(screen.getByRole('button', { name: text.add }));
    dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'X');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Salah');
    await user.type(within(dialog).getByLabelText(text.nitkuLabel), `${sinarNpwp}000000`);
    await user.type(within(dialog).getByLabelText(text.billingAddressLabel), 'Jakarta');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.nitkuLabel)).toHaveAccessibleDescription(
        text.nitkuWithoutNpwp,
      );
    });
    await user.type(within(dialog).getByLabelText(text.npwpLabel), '0099999999999000');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.nitkuLabel)).toHaveAccessibleDescription(
        text.nitkuOtherNpwp,
      );
    });
    expect(requests).toBe(0);
  });

  it('menampilkan kode yang sudah dipakai di field kode', async () => {
    server.use(
      http.post('/api/v1/customers', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'code', message: 'sudah dipakai Pelanggan lain' }],
        }),
      ),
    );
    const { user } = await openCustomersAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'sj-jkt');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'PT Lain');
    await user.type(within(dialog).getByLabelText(text.billingAddressLabel), 'Bandung');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.codeLabel)).toHaveAccessibleDescription(
        'sudah dipakai Pelanggan lain',
      );
    });
  });

  it('mengubah data selain kode dengan version-nya, dan mengosongkan NPWP', async () => {
    let sent: unknown;
    server.use(
      http.put('/api/v1/customers/{customerId}', async ({ request, response }) => {
        sent = await request.json();
        return response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        });
      }),
    );
    const { user } = await openCustomersAs();

    await user.click(within(row('SJ-JKT')).getByRole('button', { name: text.edit }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('SJ-JKT') });
    expect(within(dialog).getByLabelText(text.codeLabel)).toBeDisabled();
    expect(within(dialog).getByLabelText(text.paymentTermLabel)).toHaveValue('30');
    await user.clear(within(dialog).getByLabelText(text.npwpLabel));
    await user.clear(within(dialog).getByLabelText(text.nitkuLabel));
    const term = within(dialog).getByLabelText(text.paymentTermLabel);
    await user.clear(term);
    await user.type(term, '0');
    await user.click(within(dialog).getByRole('checkbox', { name: text.activeLabel }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await within(dialog).findByText(text.conflict)).toBeInTheDocument();
    expect(sent).toEqual({
      name: 'PT Sinar Jaya',
      npwp: '',
      nitku: '',
      billing_address: 'Jl. Gatot Subroto 1, Jakarta',
      payment_term_days: 0,
      withholds_pph23: false,
      is_active: false,
      version: 3,
    });
  });
});
