import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http as anyRequest } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Customer, CustomerCredit, Me, PaymentTermRef } from '../lib/api/client';
import { formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { admin, customerReader, signedInAs, warehouseStaff } from '../test/auth';
import { idr, net30, net45, noListSummary } from '../test/fixtures';
import { findMainMenu, menuEntry } from '../test/menu';
import { deferred } from '../test/deferred';
import { findQuestion } from '../test/confirm';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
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
    vat_collector: 'NONE',
    is_active: true,
    version: 1,
    created_at: '2026-11-01T03:00:00Z',
    created_by: { id: admin.id, email: admin.email, name: 'Dewi Pembuat' },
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

function serveOne(items: Customer[]) {
  return http.get('/api/v1/customers/{customerId}', ({ params, response }) => {
    const found = items.find(({ id }) => id === params.customerId);
    return response(200).json(found ?? sinar);
  });
}

/** A queue of the Faktur of one party: its count and what is left of them, at the list's foot. */
function serveDebts(
  path: '/api/v1/sales-invoices',
  party: string,
  queues: Record<string, [number, string]>,
) {
  return anyRequest.get(`*${path}`, ({ request }) => {
    const query = new URL(request.url).searchParams;
    const [total, outstanding] = queues[query.get('queue') ?? ''] ?? [0, '0'];
    return query.get('customer_id') === party
      ? HttpResponse.json({
          items: [],
          total,
          summary: {
            ...noListSummary,
            posted: { count: total, total: outstanding, outstanding },
          },
        })
      : undefined;
  });
}

const serveCredit = (available: string) =>
  http.get('/api/v1/customers/{customerId}/credit', ({ response }) =>
    response(200).json({ currency: idr, available, sources: [], pending_refunds: [] }),
  );

const formOptions = http.get('/api/v1/customers/form-options', ({ response }) =>
  response(200).json({ payment_terms: [net30, net45] }),
);

async function openCustomersAs(me = admin, items = [sinar, cash], path = '/sales/customers') {
  const list = serveList(items);
  server.use(signedInAs(me), list.handler, formOptions, serveOne(items));
  const user = userEvent.setup();
  const app = renderApp(path);
  await screen.findByRole('heading', { name: text.title });
  // The title shows while the list loads; the records are in once it counts them.
  await screen.findByText(items.length === 0 ? text.empty : text.total(items.length));
  return { user, queries: list.queries, ...app };
}

// The record page asks what the Pelanggan owes; a test about the figures answers for itself.
beforeEach(() => {
  server.use(serveDebts('/api/v1/sales-invoices', sinar.id, {}), serveCredit('0'));
});

type User = ReturnType<typeof userEvent.setup>;

/** The page that adds a Pelanggan, reached by the list's Tambah. */
async function openNew(user: User) {
  await user.click(screen.getByRole('link', { name: text.add }));
  return screen.findByRole('form', { name: text.addTitle });
}

/**
 * The page of the Pelanggan with `code`, reached by its row. A list that reloads after a save shows
 * the old rows under its spinner, which takes no click until the answer is in.
 */
async function openRecord(user: User, code: string) {
  await waitFor(() => {
    expect(document.querySelector('.ant-spin-spinning')).toBeNull();
  });
  await user.click(editLink(code));
  return screen.findByRole('form', { name: text.editTitle(code) });
}

const editLink = (code: string) =>
  within(row(code)).getByRole('link', { name: messages.masterRecords.editRow(code) });

const save = (form: HTMLElement) => within(form).getByRole('button', { name: text.submit });

const statusTab = (name: string) =>
  within(screen.getByRole('radiogroup', { name: messages.statusFilter.label })).getByText(name);

function row(code: string): HTMLElement {
  const tr = screen.getByText(code, { selector: 'td span' }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

describe('Pelanggan', () => {
  it('menandai isian wajib di halaman Tambah', async () => {
    const { user } = await openCustomersAs();

    const form = await openNew(user);

    expectRequired(
      form,
      [text.codeLabel, text.nameLabel, text.billingAddressLabel, text.paymentTermLabel],
      [text.npwpLabel, text.nitkuLabel],
    );
  });

  it('tidak menandai isian kosong sebelum disimpan, tetapi menandai salah ketik dan yang dikosongkan', async () => {
    const { user } = await openCustomersAs();
    const form = await openNew(user);
    const code = within(form).getByLabelText(text.codeLabel);
    const name = within(form).getByLabelText(text.nameLabel);
    const address = within(form).getByLabelText(text.billingAddressLabel);
    const npwp = within(form).getByLabelText(text.npwpLabel);
    await waitFor(() => {
      expect(code).toHaveFocus();
    });

    // Every isian is left empty; the NPWP after them is typed wrong, which is what gets marked.
    await user.click(name);
    await user.click(address);
    await user.type(npwp, '123');
    await user.tab();
    await waitFor(() => {
      expect(npwp).toBeInvalid();
    });
    expect(code).toBeValid();
    expect(name).toBeValid();
    expect(address).toBeValid();

    // Typed, then emptied again.
    await user.type(name, 'PT Sinar Jaya');
    await user.clear(name);
    await user.tab();
    await waitFor(() => {
      expect(name).toHaveAccessibleDescription(text.nameRequired);
    });
    expect(code).toBeValid();

    await user.click(within(form).getByRole('button', { name: text.submit }));
    await waitFor(() => {
      expect(code).toHaveAccessibleDescription(text.codeRequired);
    });
    expect(address).toHaveAccessibleDescription(text.billingAddressRequired);
  });

  it('mengatakan di halaman Tambah bahwa Kode tidak dapat diubah nanti', async () => {
    const { user } = await openCustomersAs();

    const form = await openNew(user);

    expect(within(form).getByText(messages.masterRecords.codeLater)).toBeInTheDocument();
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

    await user.click(statusTab(messages.statusFilter.active));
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

  it('mencari hanya saat Enter ditekan, dan "/" memindahkan ke kotaknya', async () => {
    const { user, queries } = await openCustomersAs();
    const search = screen.getByRole('searchbox', { name: text.searchLabel });
    const asked = queries.length;

    await user.keyboard('/');
    expect(search).toHaveFocus();
    await user.type(search, 'sinar');
    // Longer than the pause after which a list of documents searches by itself.
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(queries).toHaveLength(asked);
  });

  it('menghapus pencarian dan filter status sekaligus saat tidak ada yang cocok', async () => {
    const { user, queries } = await openCustomersAs();
    const search = () => screen.getByRole('searchbox', { name: text.searchLabel });
    server.use(serveList([]).handler);
    await user.click(statusTab(messages.statusFilter.active));
    await user.type(search(), 'sinar{Enter}');
    expect(await screen.findByText(text.emptyFiltered)).toBeInTheDocument();

    server.use(serveList([sinar, cash]).handler);
    await user.click(screen.getByRole('button', { name: messages.documentForm.clearFilters }));

    expect(await screen.findByText(text.total(2))).toBeInTheDocument();
    expect(search()).toHaveValue('');
    expect(screen.getByRole('radio', { name: messages.statusFilter.all })).toBeChecked();
    expect(queries.length).toBeGreaterThan(0);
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
    expect(screen.queryByRole('link', { name: text.add })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Ubah / })).not.toBeInTheDocument();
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

    const form = await openNew(user);
    await user.type(within(form).getByLabelText(text.codeLabel), 'SJ-JKT');
    await user.type(within(form).getByLabelText(text.nameLabel), 'PT Sinar Jaya');
    await user.type(within(form).getByLabelText(text.npwpLabel), sinarNpwp);
    await user.type(within(form).getByLabelText(text.nitkuLabel), `${sinarNpwp}000000`);
    await user.type(within(form).getByLabelText(text.billingAddressLabel), 'Jakarta');
    await chooseOption(user, form, text.paymentTermLabel, 'Net 45');
    await user.click(within(form).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent).toEqual({
      code: 'SJ-JKT',
      name: 'PT Sinar Jaya',
      npwp: sinarNpwp,
      nitku: `${sinarNpwp}000000`,
      billing_address: 'Jakarta',
      payment_term_id: net45.id,
      withholds_pph23: false,
      vat_collector: 'NONE',
    });
  });

  it('menyimpan Pelanggan saat Enter ditekan di isian teks halamannya', async () => {
    let posts = 0;
    server.use(
      http.post('/api/v1/customers', ({ response }) => {
        posts += 1;
        return response(201).json(sinar);
      }),
    );
    const { user } = await openCustomersAs(admin, []);

    const form = await openNew(user);
    await user.type(within(form).getByLabelText(text.codeLabel), 'SJ-JKT');
    await user.type(within(form).getByLabelText(text.billingAddressLabel), 'Jakarta');
    await chooseOption(user, form, text.paymentTermLabel, 'Net 45');
    await user.type(within(form).getByLabelText(text.nameLabel), 'PT Sinar Jaya{Enter}');

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(posts).toBe(1);
  });

  it('mengirim sekali saja saat Ctrl S ditekan dua kali', async () => {
    let posts = 0;
    const answered = deferred();
    server.use(
      http.post('/api/v1/customers', async ({ response }) => {
        posts += 1;
        await answered.promise;
        return response(201).json(sinar);
      }),
    );
    const { user } = await openCustomersAs(admin, []);

    const form = await openNew(user);
    await user.type(within(form).getByLabelText(text.codeLabel), 'SJ-JKT');
    await user.type(within(form).getByLabelText(text.billingAddressLabel), 'Jakarta');
    await chooseOption(user, form, text.paymentTermLabel, 'Net 45');
    await user.type(within(form).getByLabelText(text.nameLabel), 'PT Sinar Jaya');
    await user.keyboard('{Control>}ss{/Control}');
    await waitFor(() => {
      expect(posts).toBe(1);
    });
    answered.resolve();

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

    let form = await openNew(user);
    expect(
      within(form).getByRole('checkbox', { name: text.withholdsPph23Label }),
    ).not.toBeChecked();
    await user.type(within(form).getByLabelText(text.codeLabel), 'BARU');
    await user.type(within(form).getByLabelText(text.nameLabel), 'PT Baru');
    await user.type(within(form).getByLabelText(text.billingAddressLabel), 'Jakarta');
    await chooseOption(user, form, text.paymentTermLabel, 'Net 30');
    await user.click(within(form).getByRole('checkbox', { name: text.withholdsPph23Label }));
    await user.click(within(form).getByRole('button', { name: text.submit }));
    expect(await screen.findByText(text.saved)).toBeInTheDocument();

    form = await openRecord(user, 'SJ-JKT');
    const mark = within(form).getByRole('checkbox', { name: text.withholdsPph23Label });
    expect(mark).toBeChecked();
    await user.click(mark);
    await user.click(within(form).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[0]).toMatchObject({ code: 'BARU', withholds_pph23: true });
    expect(sent[1]).toMatchObject({ withholds_pph23: false, version: 3 });
  });

  it('menyimpan siapa yang memungut PPN faktur Pelanggan, bawaannya Bukan pemungut', async () => {
    const sent: unknown[] = [];
    server.use(
      http.post('/api/v1/customers', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(sinar);
      }),
      http.put('/api/v1/customers/{customerId}', async ({ request, response }) => {
        sent.push(await request.json());
        return response(200).json({ ...sinar, version: 4 });
      }),
    );
    const { user } = await openCustomersAs(admin, [{ ...sinar, vat_collector: 'OTHER' }, cash]);

    let form = await openNew(user);
    expect(within(form).getByText(text.vatCollectorNone)).toBeInTheDocument();
    await user.type(within(form).getByLabelText(text.codeLabel), 'BARU');
    await user.type(within(form).getByLabelText(text.nameLabel), 'PT Baru');
    await user.type(within(form).getByLabelText(text.billingAddressLabel), 'Jakarta');
    await chooseOption(user, form, text.paymentTermLabel, 'Net 30');
    await chooseOption(user, form, text.vatCollectorLabel, text.vatCollectorGovernment);
    await user.click(within(form).getByRole('button', { name: text.submit }));
    expect(await screen.findByText(text.saved)).toBeInTheDocument();

    form = await openRecord(user, 'SJ-JKT');
    expect(within(form).getByText(text.vatCollectorOther)).toBeInTheDocument();
    await chooseOption(user, form, text.vatCollectorLabel, text.vatCollectorNone);
    await user.click(within(form).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[0]).toMatchObject({ code: 'BARU', vat_collector: 'GOVERNMENT' });
    expect(sent[1]).toMatchObject({ vat_collector: 'NONE', version: 3 });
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

    let form = await openNew(user);
    await user.type(within(form).getByLabelText(text.codeLabel), 'X');
    await user.type(within(form).getByLabelText(text.nameLabel), 'Salah');
    await user.type(within(form).getByLabelText(text.npwpLabel), '123');
    await user.type(within(form).getByLabelText(text.billingAddressLabel), 'Jakarta');
    await user.click(within(form).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(form).getByLabelText(text.npwpLabel)).toHaveAccessibleDescription(
        text.npwpInvalid,
      );
    });
    expect(
      within(form).getByRole('combobox', { name: text.paymentTermLabel }),
    ).toHaveAccessibleDescription(`${text.paymentTermPlaceholder} ${text.paymentTermRequired}`);

    await user.click(within(form).getByRole('link', { name: text.cancel }));
    await answer(user, 'discard');
    await screen.findByText(text.total(2));
    form = await openNew(user);
    await user.type(within(form).getByLabelText(text.codeLabel), 'X');
    await user.type(within(form).getByLabelText(text.nameLabel), 'Salah');
    await user.type(within(form).getByLabelText(text.nitkuLabel), `${sinarNpwp}000000`);
    await user.type(within(form).getByLabelText(text.billingAddressLabel), 'Jakarta');
    await chooseOption(user, form, text.paymentTermLabel, 'Net 30');
    await user.click(within(form).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(form).getByLabelText(text.nitkuLabel)).toHaveAccessibleDescription(
        text.nitkuWithoutNpwp,
      );
    });
    await user.type(within(form).getByLabelText(text.npwpLabel), '0099999999999000');
    await user.click(within(form).getByRole('button', { name: text.submit }));
    await waitFor(() => {
      expect(within(form).getByLabelText(text.nitkuLabel)).toHaveAccessibleDescription(
        text.nitkuOtherNpwp,
      );
    });
    expect(requests).toBe(0);
  });

  it('memfokuskan Termin pembayaran yang belum dipilih saat disimpan', async () => {
    const { user } = await openCustomersAs();

    const form = await openNew(user);
    await user.type(within(form).getByLabelText(text.codeLabel), 'SJ-JKT');
    await user.type(within(form).getByLabelText(text.nameLabel), 'PT Sinar Jaya');
    await user.type(within(form).getByLabelText(text.billingAddressLabel), 'Jakarta');
    await user.click(within(form).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(form).getByRole('combobox', { name: text.paymentTermLabel })).toHaveFocus();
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

    const form = await openNew(user);
    await user.type(within(form).getByLabelText(text.codeLabel), 'sj-jkt');
    await user.type(within(form).getByLabelText(text.nameLabel), 'PT Lain');
    await user.type(within(form).getByLabelText(text.billingAddressLabel), 'Bandung');
    await chooseOption(user, form, text.paymentTermLabel, 'Net 30');
    await user.click(within(form).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(form).getByLabelText(text.codeLabel)).toHaveAccessibleDescription(
        'Sudah dipakai Pelanggan lain',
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

    const form = await openRecord(user, 'SJ-JKT');
    expect(within(form).getByLabelText(text.codeLabel)).toBeDisabled();
    expect(within(form).getByTitle('Net 30')).toBeInTheDocument();
    await user.clear(within(form).getByLabelText(text.npwpLabel));
    await user.clear(within(form).getByLabelText(text.nitkuLabel));
    await chooseOption(user, form, text.paymentTermLabel, 'Net 45');
    await user.click(within(form).getByRole('checkbox', { name: text.activeLabel }));
    await user.click(within(form).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
    expect(sent).toEqual({
      name: 'PT Sinar Jaya',
      npwp: '',
      nitku: '',
      billing_address: 'Jl. Gatot Subroto 1, Jakarta',
      payment_term_id: net45.id,
      withholds_pph23: false,
      vat_collector: 'NONE',
      is_active: false,
      version: 3,
    });
  });

  it('menampilkan Kredit Pelanggan beserta asalnya (penerimaan atau Nota Kredit) dan pemakainya (penerimaan atau pengembalian dana), dan pesan kosong bila tidak ada', async () => {
    const credit: CustomerCredit = {
      currency: idr,
      available: '450000',
      pending_refunds: [],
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
          params.customerId === sinar.id
            ? credit
            : { currency: idr, available: '0', sources: [], pending_refunds: [] },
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
      // What is left stands before how it came about (#638).
      '0,00',
      '500.000,00',
      '500.000,00',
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

    // Its words: the close button at the top is named the same.
    await user.click(within(dialog).getByText(text.creditClose));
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
        response(200).json({ currency: idr, available: '0', sources: [], pending_refunds: [] }),
      ),
    );
    await user.click(within(dialog).getByRole('button', { name: messages.retry }));

    expect(await within(dialog).findByText(text.creditEmpty)).toBeInTheDocument();
    expect(within(dialog).queryByText(text.creditFailed)).not.toBeInTheDocument();
    const close = within(dialog).getByText(text.creditClose).closest('button');
    if (close === null) {
      throw new Error('no button to close the dialog');
    }
    // Coba lagi has left with the message: the focus stays in the dialog.
    expect(close).toHaveFocus();
    await user.click(close);
    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
  });

  it('menunjukkan Termin yang sudah dinonaktifkan tetapi masih dipegang Pelanggan', async () => {
    const { user } = await openCustomersAs();

    const form = await openRecord(user, 'TUNAI');

    expect(within(form).getByTitle('Tunai')).toBeInTheDocument();
    await user.click(within(form).getByRole('combobox', { name: text.paymentTermLabel }));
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

    const form = await openRecord(user, 'SJ-JKT');
    const name = within(form).getByLabelText(text.nameLabel);
    await user.clear(name);
    await user.paste('n'.repeat(101));
    await user.tab();
    await waitFor(() => {
      expect(name).toHaveAccessibleDescription('Paling banyak 100 karakter');
    });
    const address = within(form).getByLabelText(text.billingAddressLabel);
    await user.clear(address);
    await user.paste('a'.repeat(501));
    await user.tab();
    await waitFor(() => {
      expect(address).toHaveAccessibleDescription('Paling banyak 500 karakter');
    });
    await user.click(within(form).getByRole('button', { name: text.submit }));
    await user.clear(name);
    await user.paste('n'.repeat(100));
    await user.clear(address);
    await user.paste('a'.repeat(500));
    await user.click(within(form).getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    // Only the second save reached the server.
    expect(sent).toEqual([
      expect.objectContaining({ name: 'n'.repeat(100), billing_address: 'a'.repeat(500) }),
    ]);
  });
});

describe('Halaman Pelanggan', () => {
  const page = messages.masterPage;

  /** The list, narrowed to the active ones that match "sinar". */
  async function openNarrowed() {
    const opened = await openCustomersAs();
    await opened.user.click(statusTab(messages.statusFilter.active));
    await opened.user.type(
      screen.getByRole('searchbox', { name: text.searchLabel }),
      'sinar{Enter}',
    );
    await waitFor(() => {
      expect(window.location.search).toContain('q=sinar');
    });
    return opened;
  }

  const expectSameList = async () => {
    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    expect(window.location.search).toContain('status=active');
    expect(window.location.search).toContain('q=sinar');
  };

  it('kembali ke daftar dengan saringan yang sama lewat Batal', async () => {
    const { user } = await openNarrowed();
    const form = await openRecord(user, 'SJ-JKT');
    expect(window.location.pathname).toBe(`/sales/customers/${sinar.id}`);

    await user.click(within(form).getByRole('link', { name: text.cancel }));

    await expectSameList();
  });

  it('kembali ke daftar dengan saringan yang sama sesudah disimpan, dan mengatakannya', async () => {
    server.use(
      http.put('/api/v1/customers/{customerId}', ({ response }) =>
        response(200).json({ ...sinar, version: 4 }),
      ),
    );
    const { user } = await openNarrowed();
    const form = await openRecord(user, 'SJ-JKT');
    expect(within(form).getByText(page.unchanged)).toBeInTheDocument();
    await user.type(within(form).getByLabelText(text.nameLabel), ' Abadi');
    expect(within(form).getByText(page.changed)).toBeInTheDocument();

    await user.click(save(form));

    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    await expectSameList();
  });

  it('bertanya sebelum halaman yang sudah diubah ditinggalkan', async () => {
    const { user } = await openCustomersAs();
    const form = await openNew(user);
    await user.type(within(form).getByLabelText(text.nameLabel), 'PT Baru');

    await user.click(within(form).getByRole('link', { name: text.cancel }));
    await answer(user, 'stay');

    expect(window.location.pathname).toBe('/sales/customers/new');
    expect(within(form).getByLabelText(text.nameLabel)).toHaveValue('PT Baru');
  });

  it('menyebut pembuat dan pengubah terakhirnya beserta tanggalnya', async () => {
    const { user } = await openCustomersAs();

    await openRecord(user, 'SJ-JKT');

    const [updated, created] = within(
      screen.getByRole('heading', { name: page.history }).parentElement ?? document.body,
    ).getAllByRole('listitem');
    // The step, its time, then who: the newest first.
    expect(updated).toHaveTextContent(
      `${page.updated}${formatDateTime('2026-12-01T03:00:00Z')}${admin.name}`,
    );
    expect(created).toHaveTextContent(
      `${page.created}${formatDateTime('2026-11-01T03:00:00Z')}Dewi Pembuat`,
    );
  });

  it('memuat versi terbaru sesudah konflik, lalu mengirim versi itu', async () => {
    const sent: unknown[] = [];
    const changedElsewhere = { ...sinar, name: 'PT Sinar Baru', version: 4 };
    server.use(
      http.put('/api/v1/customers/{customerId}', async ({ request, response }) => {
        sent.push(await request.json());
        if (sent.length === 1) {
          server.use(serveOne([changedElsewhere]));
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
    const { user } = await openCustomersAs();
    let form = await openRecord(user, 'SJ-JKT');
    await user.type(within(form).getByLabelText(text.nameLabel), ' Abadi');
    await user.click(save(form));
    expect(
      await screen.findByText(messages.changedBy(text.conflict, sinar.updated_by.name)),
    ).toBeInTheDocument();
    // What was typed stays until the latest version is asked for.
    expect(within(form).getByLabelText(text.nameLabel)).toHaveValue('PT Sinar Jaya Abadi');

    // What was typed is about to be lost: asked first.
    await user.click(screen.getByRole('button', { name: messages.openLatest }));
    await user.click(
      within(await findQuestion(messages.openLatestQuestion)).getByRole('button', {
        name: messages.openLatest,
      }),
    );

    await waitFor(() => {
      expect(screen.getByLabelText(text.nameLabel)).toHaveValue('PT Sinar Baru');
    });
    form = screen.getByRole('form', { name: text.editTitle('SJ-JKT') });
    await user.click(save(form));
    expect(await screen.findByText(text.saved)).toBeInTheDocument();
    expect(sent[1]).toMatchObject({ name: 'PT Sinar Baru', version: 4 });
  });

  it('membuka Kredit Pelanggan dari Aksi lain', async () => {
    server.use(
      http.get('/api/v1/customers/{customerId}/credit', ({ response }) =>
        response(200).json({ currency: idr, available: '0', sources: [], pending_refunds: [] }),
      ),
    );
    const { user } = await openCustomersAs();
    await openRecord(user, 'SJ-JKT');

    await user.click(screen.getByRole('button', { name: page.moreActions }));
    await user.click(await screen.findByRole('menuitem', { name: text.creditAction }));

    expect(await screen.findByText(text.creditEmpty)).toBeInTheDocument();
  });

  it('mengatakan Pelanggan yang tidak ada, dengan jalan kembali ke daftar', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/customers/{customerId}', ({ response }) =>
        response(404).json({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          code: 'NOT_FOUND',
        }),
      ),
      formOptions,
    );
    renderApp(`/sales/customers/${sinar.id}`);

    expect(await screen.findByText(text.notFound)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: text.backToList })).toHaveAttribute(
      'href',
      '/sales/customers',
    );
  });

  it.each(['/sales/customers/new', `/sales/customers/${sinar.id}`])(
    'menolak %s bagi User yang hanya boleh membaca',
    async (path) => {
      server.use(signedInAs(customerReader));
      renderApp(path);

      expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    },
  );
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
    const form = await openRecord(user, 'SJ-JKT');
    await within(form).findByText(text.optionsFailed);
    expect(within(form).getByTitle(net30.name)).toBeInTheDocument();

    await user.click(within(form).getByRole('button', { name: text.submit }));

    const term = within(form).getByRole('combobox', { name: text.paymentTermLabel });
    await waitFor(() => {
      expect(term).toHaveAccessibleDescription(`${net30.name} Sudah dinonaktifkan`);
    });
    expect(term).toHaveFocus();
  });
});

describe('Halaman Pelanggan: Piutang', () => {
  const debts = messages.partyDebts;

  const card = () => screen.findByRole('region', { name: debts.receivable });
  /** The figure written under `label`. */
  const figure = (region: HTMLElement, label: string) =>
    within(region).getByText(label, { selector: 'dt' }).nextElementSibling;

  it('menulis Belum lunas, Lewat jatuh tempo, dan Kredit sama dengan daftar yang dibukanya', async () => {
    const { user } = await openCustomersAs();
    server.use(
      serveDebts('/api/v1/sales-invoices', sinar.id, {
        OPEN: [3, '12500000'],
        OVERDUE: [1, '2500000'],
      }),
      serveCredit('750000'),
    );
    await openRecord(user, 'SJ-JKT');

    const region = await card();
    await waitFor(() => {
      expect(figure(region, debts.unpaid)).toHaveTextContent('12.500.000,00');
    });
    expect(figure(region, debts.overdue)).toHaveTextContent('2.500.000,00');
    expect(figure(region, debts.credit)).toHaveTextContent('750.000,00');
    const open = within(region).getByRole('link', { name: debts.invoices(3) });
    expect(open.getAttribute('href')).toContain(`customer_id=${sinar.id}`);
    expect(open.getAttribute('href')).toContain('queue=OPEN');
    expect(
      within(region).getByRole('link', { name: '2.500.000,00' }).getAttribute('href'),
    ).toContain('queue=OVERDUE');
  });

  it('tidak ada bagi User yang tidak boleh membaca Faktur Penjualan', async () => {
    const editor: Me = { ...customerReader, permissions: ['customer.read', 'customer.update'] };
    const { user } = await openCustomersAs(editor);
    await openRecord(user, 'SJ-JKT');

    expect(screen.queryByRole('region', { name: debts.receivable })).not.toBeInTheDocument();
  });

  it('mengatakan bila tidak bisa dimuat, lalu memuatnya lagi', async () => {
    const { user } = await openCustomersAs();
    server.use(
      anyRequest.get('*/api/v1/sales-invoices', () => new HttpResponse(null, { status: 500 })),
    );
    await openRecord(user, 'SJ-JKT');
    const region = await card();
    expect(await within(region).findByText(debts.loadFailed)).toBeInTheDocument();

    server.use(serveDebts('/api/v1/sales-invoices', sinar.id, { OPEN: [1, '1000'] }));
    await user.click(within(region).getByRole('button', { name: messages.retry }));

    await waitFor(() => {
      expect(figure(region, debts.unpaid)).toHaveTextContent('1.000,00');
    });
  });
});
