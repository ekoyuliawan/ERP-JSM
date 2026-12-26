import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { Customer, CustomerCredit, PaymentTermRef } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, customerReader, signedInAs, warehouseStaff } from '../test/auth';
import { idr, net30, net45 } from '../test/fixtures';
import { findMainMenu, menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { chooseOption, chosenIn } from '../test/select';
import { expectRequired } from '../test/required';
import { http, server } from '../test/server';
import { answer } from '../test/unsavedChanges';

const text = messages.customers;

const sinarNpwp = '0012345678901000';

// Deactivated after Pembeli Tunai took it: still theirs, but no one else may take it.
const tunai: PaymentTermRef = {
  id: '0190f1d2-0000-7000-8000-0000000d0002',
  name: 'Tunai',
  net_days: 0,
};

function customer(fields: Partial<Customer> & Pick<Customer, 'id' | 'code' | 'name'>): Customer {
  return {
    billing_address: 'Jakarta',
    payment_term: net30,
    withholds_pph23: false,
    is_active: true,
    version: 1,
    updated_at: '2026-12-01T03:00:00Z',
    updated_by: { id: admin.id, email: admin.email, name: admin.name },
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
  payment_term: tunai,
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
  server.use(
    signedInAs(me),
    list.handler,
    http.get('/api/v1/customers/form-options', ({ response }) =>
      response(200).json({ payment_terms: [net30, net45] }),
    ),
  );
  const user = userEvent.setup();
  renderApp('/sales/customers');
  await screen.findByRole('heading', { name: text.title });
  // The title shows while the list loads; the records are in once it counts them.
  await screen.findByText(items.length === 0 ? text.empty : text.total(items.length));
  return { user, queries: list.queries };
}

function row(code: string): HTMLElement {
  const tr = screen.getByText(code, { selector: 'td > span' }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

describe('Pelanggan', () => {
  it('menandai isian wajib di dialog Tambah', async () => {
    const { user } = await openCustomersAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });

    expectRequired(
      dialog,
      [text.codeLabel, text.nameLabel, text.billingAddressLabel, text.paymentTermLabel],
      [text.npwpLabel, text.nitkuLabel],
    );
  });

  it('mengatakan di dialog Tambah bahwa Kode tidak dapat diubah nanti', async () => {
    const { user } = await openCustomersAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });

    expect(within(dialog).getByText(messages.masterRecords.codeLater)).toBeInTheDocument();
  });

  it('menampilkan NPWP dan termin pembayaran di menu Penjualan', async () => {
    const { queries } = await openCustomersAs();

    expect(await menuEntry(messages.nav.sales, messages.nav.customers)).toBeInTheDocument();
    expect(
      within(await findMainMenu()).getByRole('button', { name: messages.nav.sales }),
    ).toBeInTheDocument();
    const sj = within(row('SJ-JKT'));
    expect(sj.getByText(sinarNpwp)).toBeInTheDocument();
    expect(sj.getByText('Net 30')).toBeInTheDocument();
    expect(sj.getByText(text.active)).toBeInTheDocument();
    const cashRow = within(row('TUNAI'));
    expect(cashRow.getByText('Tunai')).toBeInTheDocument();
    expect(cashRow.getByText(text.noNpwp)).toBeInTheDocument();
    expect(cashRow.getByText(text.inactive)).toBeInTheDocument();
    expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({ page: '1', page_size: '50' });
  });

  it('mencari dan menyaring dari halaman pertama', async () => {
    const { user, queries } = await openCustomersAs();

    await chooseOption(
      user,
      document.body,
      messages.statusFilter.label,
      messages.statusFilter.active,
    );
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

  it('menghapus pencarian dan filter status sekaligus', async () => {
    const { user, queries } = await openCustomersAs();
    const search = () => screen.getByRole('searchbox', { name: text.searchLabel });
    await chooseOption(
      user,
      document.body,
      messages.statusFilter.label,
      messages.statusFilter.active,
    );
    await user.type(search(), 'sinar{Enter}');

    const clear = await screen.findByRole('button', { name: messages.documentForm.clearFilters });
    expect(screen.getByText(messages.documentForm.activeFilters(2))).toBeInTheDocument();
    await user.click(clear);

    await waitFor(() => {
      expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({ page: '1', page_size: '50' });
    });
    expect(search()).toHaveValue('');
    expect(chosenIn(messages.statusFilter.label)).toHaveTextContent(messages.statusFilter.all);
    expect(
      screen.queryByRole('button', { name: messages.documentForm.clearFilters }),
    ).not.toBeInTheDocument();
  });

  it('tidak tampil bagi User tanpa customer.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/sales/customers');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(await menuEntry(messages.nav.sales, messages.nav.customers)).not.toBeInTheDocument();
    expect(
      within(await findMainMenu()).queryByRole('button', { name: messages.nav.sales }),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol tambah dan ubah kepada pemegang Permission-nya', async () => {
    await openCustomersAs(customerReader);

    expect(within(row('SJ-JKT')).getByText(sinarNpwp)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Ubah / })).not.toBeInTheDocument();
  });

  it('menambah Pelanggan dengan Termin pembayaran yang dipilih dari yang aktif', async () => {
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
    await chooseOption(user, dialog, text.paymentTermLabel, 'Net 45');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({
      code: 'SJ-JKT',
      name: 'PT Sinar Jaya',
      npwp: sinarNpwp,
      nitku: `${sinarNpwp}000000`,
      billing_address: 'Jakarta',
      payment_term_id: net45.id,
      withholds_pph23: false,
    });
  });

  it('menyimpan Pelanggan saat Enter ditekan di isian teks dialognya', async () => {
    let posts = 0;
    server.use(
      http.post('/api/v1/customers', ({ response }) => {
        posts += 1;
        return response(201).json(sinar);
      }),
    );
    const { user } = await openCustomersAs(admin, []);

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'SJ-JKT');
    await user.type(within(dialog).getByLabelText(text.billingAddressLabel), 'Jakarta');
    await chooseOption(user, dialog, text.paymentTermLabel, 'Net 45');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'PT Sinar Jaya{Enter}');

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(posts).toBe(1);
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
    await chooseOption(user, dialog, text.paymentTermLabel, 'Net 30');
    await user.click(within(dialog).getByRole('checkbox', { name: text.withholdsPph23Label }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    expect(await screen.findByText(text.saved)).toBeInTheDocument();

    await user.click(within(row('SJ-JKT')).getByRole('button', { name: /^Ubah / }));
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

  it('menahan NPWP, NITKU, dan Termin yang belum dipilih tanpa mengirim request', async () => {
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
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.npwpLabel)).toHaveAccessibleDescription(
        text.npwpInvalid,
      );
    });
    expect(
      within(dialog).getByRole('combobox', { name: text.paymentTermLabel }),
    ).toHaveAccessibleDescription(`${text.paymentTermPlaceholder} ${text.paymentTermRequired}`);

    await user.click(within(dialog).getByRole('button', { name: text.cancel }));
    await answer(user, 'discard');
    await user.click(screen.getByRole('button', { name: text.add }));
    dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'X');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'Salah');
    await user.type(within(dialog).getByLabelText(text.nitkuLabel), `${sinarNpwp}000000`);
    await user.type(within(dialog).getByLabelText(text.billingAddressLabel), 'Jakarta');
    await chooseOption(user, dialog, text.paymentTermLabel, 'Net 30');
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

  it('memfokuskan Termin pembayaran yang belum dipilih saat disimpan', async () => {
    const { user } = await openCustomersAs();

    await user.click(screen.getByRole('button', { name: text.add }));
    const dialog = await screen.findByRole('dialog', { name: text.addTitle });
    await user.type(within(dialog).getByLabelText(text.codeLabel), 'SJ-JKT');
    await user.type(within(dialog).getByLabelText(text.nameLabel), 'PT Sinar Jaya');
    await user.type(within(dialog).getByLabelText(text.billingAddressLabel), 'Jakarta');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByRole('combobox', { name: text.paymentTermLabel })).toHaveFocus();
    });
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
    await chooseOption(user, dialog, text.paymentTermLabel, 'Net 30');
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

    await user.click(within(row('SJ-JKT')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('SJ-JKT') });
    expect(within(dialog).getByLabelText(text.codeLabel)).toBeDisabled();
    expect(within(dialog).getByTitle('Net 30')).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText(text.npwpLabel));
    await user.clear(within(dialog).getByLabelText(text.nitkuLabel));
    await chooseOption(user, dialog, text.paymentTermLabel, 'Net 45');
    await user.click(within(dialog).getByRole('checkbox', { name: text.activeLabel }));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await within(dialog).findByText(text.conflict)).toBeInTheDocument();
    expect(sent).toEqual({
      name: 'PT Sinar Jaya',
      npwp: '',
      nitku: '',
      billing_address: 'Jl. Gatot Subroto 1, Jakarta',
      payment_term_id: net45.id,
      withholds_pph23: false,
      is_active: false,
      version: 3,
    });
  });

  it('menampilkan Kredit Pelanggan beserta asalnya (penerimaan atau Nota Kredit) dan pemakainya (penerimaan atau pengembalian dana), dan pesan kosong bila tidak ada', async () => {
    const credit: CustomerCredit = {
      currency: idr,
      available: '450000',
      sources: [
        {
          kind: 'CUSTOMER_PAYMENT',
          document_id: '0190f1d2-0000-7000-8000-00000000f301',
          number: 'PP/BCA/2026/11/0003',
          document_date: '2026-11-28',
          amount: '500000',
          used: '500000',
          available: '0',
          uses: [
            {
              kind: 'CUSTOMER_PAYMENT',
              document_id: '0190f1d2-0000-7000-8000-00000000f302',
              number: 'PP/BCA/2026/12/0001',
              amount: '300000',
            },
            {
              kind: 'CUSTOMER_REFUND',
              document_id: '0190f1d2-0000-7000-8000-00000000f303',
              number: 'PDP/BCA/2026/12/0001',
              amount: '200000',
            },
          ],
        },
        {
          kind: 'CREDIT_NOTE',
          document_id: '0190f1d2-0000-7000-8000-00000000f304',
          number: 'NK/2026/12/0003',
          document_date: '2026-12-05',
          amount: '450000',
          used: '0',
          available: '450000',
          uses: [],
        },
      ],
    };
    server.use(
      http.get('/api/v1/customers/{customerId}/credit', ({ params, response }) =>
        response(200).json(
          params.customerId === sinar.id ? credit : { currency: idr, available: '0', sources: [] },
        ),
      ),
    );
    const { user } = await openCustomersAs(customerReader);

    await user.click(
      within(row('SJ-JKT')).getByRole('button', { name: text.creditTitle('PT Sinar Jaya') }),
    );
    const dialog = await screen.findByRole('dialog', { name: text.creditTitle('PT Sinar Jaya') });

    expect(await within(dialog).findByLabelText(text.creditAvailableLabel)).toHaveTextContent(
      '450.000,00',
    );
    const used = within(dialog).getByText('PP/BCA/2026/11/0003').closest('tr');
    if (used === null) {
      throw new Error('no row for the oldest source');
    }
    expect(
      within(used)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual([
      'PP/BCA/2026/11/0003',
      text.creditSourceKind.CUSTOMER_PAYMENT,
      '28 Nov 2026',
      '500.000,00',
      '500.000,00',
      '0,00',
      'PP/BCA/2026/12/0001 (300.000,00), PDP/BCA/2026/12/0001 (200.000,00)',
    ]);
    const open = within(dialog).getByText('NK/2026/12/0003').closest('tr');
    if (open === null) {
      throw new Error('no row for the Nota Kredit source');
    }
    expect(within(open).getAllByRole('cell').at(-1)).toHaveTextContent(text.creditNotUsed);
    expect(within(open).getAllByRole('cell')[1]).toHaveTextContent(
      text.creditSourceKind.CREDIT_NOTE,
    );
    expect(
      within(dialog).getByRole('columnheader', { name: text.creditAmountColumn }),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: text.creditClose }));
    await user.click(
      within(row('TUNAI')).getByRole('button', { name: text.creditTitle('Pembeli Tunai') }),
    );
    expect(await screen.findByText(text.creditEmpty)).toBeInTheDocument();
  });

  it('menawarkan Coba lagi saat Kredit Pelanggan gagal dimuat, lalu kembali ke tombol barisnya', async () => {
    const credit = '/api/v1/customers/{customerId}/credit';
    server.use(
      http.get(credit, ({ response }) => response.untyped(new Response(null, { status: 500 }))),
    );
    const { user } = await openCustomersAs(customerReader);
    const opener = within(row('SJ-JKT')).getByRole('button', {
      name: text.creditTitle('PT Sinar Jaya'),
    });
    expect(opener).toHaveTextContent(text.creditAction);
    await user.click(opener);
    const dialog = await screen.findByRole('dialog', { name: text.creditTitle('PT Sinar Jaya') });
    expect(await within(dialog).findByText(text.creditFailed)).toBeInTheDocument();

    server.use(
      http.get(credit, ({ response }) =>
        response(200).json({ currency: idr, available: '0', sources: [] }),
      ),
    );
    await user.click(within(dialog).getByRole('button', { name: messages.retry }));

    expect(await within(dialog).findByText(text.creditEmpty)).toBeInTheDocument();
    expect(within(dialog).queryByText(text.creditFailed)).not.toBeInTheDocument();
    const close = within(dialog).getByRole('button', { name: text.creditClose });
    // Coba lagi has left with the message: the focus stays in the dialog.
    expect(close).toHaveFocus();
    await user.click(close);
    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
  });

  it('menunjukkan Termin yang sudah dinonaktifkan tetapi masih dipegang Pelanggan', async () => {
    const { user } = await openCustomersAs();

    await user.click(within(row('TUNAI')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('TUNAI') });

    expect(within(dialog).getByTitle('Tunai')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('combobox', { name: text.paymentTermLabel }));
    expect(await screen.findAllByTitle('Net 45')).not.toHaveLength(0);
  });

  it('menyebut batas nama dan alamat penagihan di isiannya sebelum dikirim', async () => {
    const sent: unknown[] = [];
    server.use(
      http.put('/api/v1/customers/{customerId}', async ({ request, response }) => {
        sent.push(await request.json());
        return response(200).json(sinar);
      }),
    );
    const { user } = await openCustomersAs();

    await user.click(within(row('SJ-JKT')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('SJ-JKT') });
    const name = within(dialog).getByLabelText(text.nameLabel);
    await user.clear(name);
    await user.paste('n'.repeat(101));
    await user.tab();
    await waitFor(() => {
      expect(name).toHaveAccessibleDescription('Paling banyak 100 karakter');
    });
    const address = within(dialog).getByLabelText(text.billingAddressLabel);
    await user.clear(address);
    await user.paste('a'.repeat(501));
    await user.tab();
    await waitFor(() => {
      expect(address).toHaveAccessibleDescription('Paling banyak 500 karakter');
    });
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    await user.clear(name);
    await user.paste('n'.repeat(100));
    await user.clear(address);
    await user.paste('a'.repeat(500));
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    // Only the second save reached the server.
    expect(sent).toEqual([
      expect.objectContaining({ name: 'n'.repeat(100), billing_address: 'a'.repeat(500) }),
    ]);
  });
});

describe('Pelanggan saat pilihan Termin pembayaran gagal dimuat', () => {
  it('tetap menampilkan Terminnya, lalu memfokuskan penolakan server atasnya di isiannya', async () => {
    server.use(
      http.put('/api/v1/customers/{customerId}', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'payment_term_id', message: 'sudah dinonaktifkan' }],
        }),
      ),
    );
    const { user } = await openCustomersAs();
    server.use(
      http.get('/api/v1/customers/form-options', ({ response }) =>
        response.untyped(new Response(null, { status: 500 })),
      ),
    );
    await user.click(within(row('SJ-JKT')).getByRole('button', { name: /^Ubah / }));
    const dialog = await screen.findByRole('dialog', { name: text.editTitle('SJ-JKT') });
    await within(dialog).findByText(text.optionsFailed);
    expect(within(dialog).getByTitle(net30.name)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    const term = within(dialog).getByRole('combobox', { name: text.paymentTermLabel });
    await waitFor(() => {
      expect(term).toHaveAccessibleDescription(`${net30.name} sudah dinonaktifkan`);
    });
    expect(term).toHaveFocus();
  });
});
