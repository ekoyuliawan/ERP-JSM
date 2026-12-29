import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { HttpResponse, type RequestHandler } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SearchResults } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, salesInvoiceReader, warehouseStaff } from '../test/auth';
import { deferred } from '../test/deferred';
import { idr, mitra, net30, sinar } from '../test/fixtures';
import { openModule } from '../test/menu';
import { http, server } from '../test/server';
import { asMac, openShell } from '../test/shell';
import { answer, expectNoQuestion } from '../test/unsavedChanges';

const nav = messages.nav;
const text = messages.search;
const journal = messages.manualJournals;

/** The Jurnal Umum form, ready, with the focus on its Deskripsi. */
async function openJournalForm() {
  const app = await openShell('/finance/manual-journals/new');
  // The title shows while the form loads; it is in once it can be saved.
  await screen.findByRole('button', { name: messages.documentForm.save });
  const description = screen.getByLabelText(journal.descriptionLabel);
  await app.user.click(description);
  return { ...app, description };
}

const pressSearch = (user: UserEvent) => user.keyboard('{Control>}k{/Control}');

function searchField() {
  return screen.getByRole('combobox', { name: text.title });
}

/** What the search offers, in the order it offers it, and the one Enter would open. */
function offered() {
  return within(screen.getByRole('listbox')).queryAllByRole('option');
}

/** Each as it is read: its name, then its module. */
function offeredNames() {
  return offered().map((option) => option.textContent);
}

const inSales = (name: string) => `${name} ${nav.sales}`;

function chosen() {
  return within(screen.getByRole('listbox')).getByRole('option', { selected: true });
}

describe('pencarian Ctrl K', () => {
  it('terbuka juga saat fokus di isian, dan Escape mengembalikan fokus ke isian itu', async () => {
    const { user, description } = await openJournalForm();

    await pressSearch(user);
    await waitFor(() => {
      expect(searchField()).toHaveFocus();
    });
    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(description).toHaveFocus();
    });
  });

  it('mengembalikan fokus ke isi bila yang memegangnya tertutup bersama panel menunya', async () => {
    const { user } = await openShell('/settings/company');
    const panel = await openModule(user, nav.sales);
    within(panel).getByRole('link', { name: nav.salesInvoices }).focus();

    await pressSearch(user);
    await waitFor(() => {
      expect(searchField()).toHaveFocus();
    });
    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveFocus();
    });
  });

  it('memuat Beranda dan halaman serta Buat yang boleh dipakai saja', async () => {
    const reader = await openShell('/', salesInvoiceReader);
    await pressSearch(reader.user);
    // Every name holds an "a": one letter lists them all, and is too short to ask the server.
    await reader.user.type(searchField(), 'a');
    const health = `${nav.health} ${nav.settings}`;
    expect(offeredNames()).toEqual([nav.home, inSales(nav.salesInvoices), health]);
    reader.unmount();

    const staff = await openShell('/', warehouseStaff);
    await pressSearch(staff.user);
    await staff.user.type(searchField(), 'a');
    expect(offeredNames()).toEqual([nav.home, health]);
    staff.unmount();

    const all = await openShell('/');
    await pressSearch(all.user);
    await all.user.type(searchField(), 'a');
    expect(offeredNames()).toEqual(
      expect.arrayContaining([
        `${nav.companySettings} ${nav.settings}`,
        `${nav.profitAndLoss} ${nav.reports}`,
        inSales(messages.salesInvoices.create),
        `${messages.manualJournals.create} ${nav.finance}`,
      ]),
    );
  });

  it('menyaring menurut ketikan, dengan nama yang persis paling atas', async () => {
    const { user } = await openShell('/');
    await pressSearch(user);

    await user.type(searchField(), 'pelanggan');

    expect(offeredNames().slice(0, 1)).toEqual([inSales(nav.customers)]);
    expect(offeredNames()).toContain(inSales(nav.customerPayments));
    expect(offeredNames()).not.toContain(inSales(nav.salesInvoices));
    expect(chosen()).toBe(offered()[0]);
  });

  it('dipilih dengan panah lalu Enter, dengan fokus di isi halaman yang dibuka', async () => {
    const { user, router } = await openShell('/');
    await pressSearch(user);
    await user.type(searchField(), 'faktur');
    expect(offeredNames()).toEqual([
      inSales(nav.salesInvoices),
      inSales(nav.invoiceHandovers),
      inSales(messages.salesInvoices.create),
    ]);

    await user.keyboard('{ArrowUp}');
    expect(chosen()).toBe(offered()[2]);
    // Past the last comes the first again.
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(chosen()).toBe(offered()[2]);
    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sales/invoices/new');
    });
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveFocus();
    });
  });

  it('menyebut kata yang dicari bila tidak ada hasil, dengan jalan ke daftar', async () => {
    const { user, router } = await openShell('/');
    await pressSearch(user);

    await user.type(searchField(), 'gudang{Enter}');

    // Enter came before the answer: there was nothing to open yet.
    expect(router.state.location.pathname).toBe('/');
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(text.none('gudang'));
    });
    expect(offeredNames()).toEqual([
      text.openList(messages.salesInvoices.title),
      text.openList(messages.apBills.title),
      text.openList(text.customers),
    ]);
  });

  it('tidak membuka halaman selagi Enter masih menyusun huruf, dan Ctrl Shift K dibiarkan', async () => {
    const { user, router } = await openShell('/');
    await user.keyboard('{Control>}{Shift>}k{/Shift}{/Control}');
    expect(screen.queryByRole('combobox', { name: text.title })).not.toBeInTheDocument();

    await pressSearch(user);
    fireEvent.keyDown(searchField(), { key: 'Enter', isComposing: true });

    expect(searchField()).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });

  it('menutup daftar pintasan yang ada di bawahnya saat halaman dibuka', async () => {
    const { user } = await openShell('/settings/company');
    await user.keyboard('?');
    // The list takes the focus a moment after it opens, and would take it out of the search midword.
    const list = await screen.findByRole('dialog', { name: messages.shortcuts.title });
    await waitFor(() => {
      expect(list).toContainElement(document.querySelector(':focus'));
    });
    await pressSearch(user);
    await waitFor(() => {
      expect(searchField()).toHaveFocus();
    });
    await user.type(searchField(), 'pelanggan{Enter}');

    await waitFor(() => {
      expect(
        screen.queryByRole('region', { name: messages.shortcuts.anywhere }),
      ).not.toBeInTheDocument();
    });
  });

  it('tidak merebut fokus kemudian bila pengguna memilih tetap di halaman', async () => {
    server.use(
      http.get('/api/v1/customers', ({ response }) => response(200).json({ items: [], total: 0 })),
      http.get('/api/v1/customers/form-options', ({ response }) =>
        response(200).json({ payment_terms: [] }),
      ),
    );
    const { user, router } = await openShell('/sales/customers');
    await user.click(await screen.findByRole('link', { name: messages.customers.add }));
    await user.type(await screen.findByLabelText(messages.customers.nameLabel), 'PT Baru');
    await pressSearch(user);
    await user.type(searchField(), 'faktur penjualan{Enter}');
    await answer(user, 'stay');
    await user.click(screen.getByRole('link', { name: messages.customers.cancel }));
    await answer(user, 'discard');

    // The next navigation on the same page: a filter.
    // By its label: the radio itself takes no pointer.
    const statuses = await screen.findByRole('radiogroup', { name: messages.statusFilter.label });
    await user.click(within(statuses).getByText(messages.statusFilter.inactive));

    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ status: 'inactive' });
    });
    const status = within(statuses).getByRole('radio', { name: messages.statusFilter.inactive });
    await new Promise((done) => setTimeout(done, 100));
    expect(status).toHaveFocus();
  });

  it('bertanya dulu sebelum meninggalkan form yang sudah diubah', async () => {
    const { user, router, description } = await openJournalForm();
    await user.type(description, 'Gaji Desember');

    await pressSearch(user);
    await user.type(searchField(), 'pelanggan{Enter}');
    await answer(user, 'stay');

    expect(router.state.location.pathname).toBe('/finance/manual-journals/new');
    expect(description).toHaveValue('Gaji Desember');
    expectNoQuestion();

    await pressSearch(user);
    await user.type(searchField(), 'pelanggan{Enter}');
    await answer(user, 'discard');

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sales/customers');
    });
  });
});

const invoiceId = '0198f0a2-0000-7000-8000-000000000013';
const paymentId = '0198f0a2-0000-7000-8000-000000000003';

const found: SearchResults = {
  parties: [{ kind: 'CUSTOMER', id: sinar.id, code: 'SINAR', name: sinar.name, is_active: true }],
  documents: [
    {
      kind: 'SALES_INVOICE',
      id: invoiceId,
      code: 'INV/2026/04/0013',
      subject: sinar.name,
      date: '2026-04-12',
      total: '87412500',
      currency: idr,
      voided: false,
    },
    {
      kind: 'CUSTOMER_PAYMENT',
      id: paymentId,
      code: 'DRAFT-0003',
      subject: sinar.name,
      date: '2026-04-10',
      total: '1000',
      currency: idr,
      voided: true,
    },
  ],
  counts: [
    { kind: 'CUSTOMER', count: 1 },
    { kind: 'SALES_INVOICE', count: 14 },
    { kind: 'CUSTOMER_PAYMENT', count: 1 },
  ],
};

const nothing: SearchResults = { parties: [], documents: [], counts: [] };

/** Answers every search with `results` once `wait` is over, and records what was asked. */
function serveSearch(results: SearchResults, wait: Promise<void> = Promise.resolve()) {
  const asked: string[] = [];
  const handler = http.get('/api/v1/search', async ({ request, response }) => {
    asked.push(new URL(request.url).searchParams.get('q') ?? '');
    await wait;
    return response(200).json(results);
  });
  return { asked, handler };
}

const invoiceOption = `INV/2026/04/0013 ${messages.salesInvoices.title}, ${sinar.name}, 12 Apr 2026 87.412.500,00`;
const paymentOption = `DRAFT-0003 ${text.voided}, ${messages.customerPayments.title}, ${sinar.name}, 10 Apr 2026 1.000,00`;

/** What the form of a new Faktur Penjualan asks for. */
const invoiceForm = () => [
  http.get('/api/v1/sales-invoices/form-options', ({ response }) =>
    response(200).json({
      currency: idr,
      customers: [
        {
          ...sinar,
          billing_address: 'Jl. Sinar 1, Jakarta',
          payment_term: net30,
          withholds_pph23: false,
          vat_collector: 'NONE',
        },
      ],
      items: [],
      tax_codes: [],
      cost_centers: [],
    }),
  ),
  http.get('/api/v1/sales-invoices/open-deposits', ({ response }) =>
    response(200).json({ items: [] }),
  ),
];

/** Types word in the search of a shell whose server answers with `handlers`. */
async function searchFor(word: string, handlers: RequestHandler[], me = admin) {
  const app = await openShell('/', me);
  // After openShell, so that they stand in for its search that finds nothing.
  server.use(...handlers);
  await pressSearch(app.user);
  await app.user.type(searchField(), word);
  return app;
}

/** Waits for what the server found to be offered. */
const documentsOffered = () =>
  within(screen.getByRole('listbox')).findByRole('option', { name: /INV\/2026/ });

describe('pencarian dokumen Ctrl K', () => {
  it('menawarkan pihak, dokumen, semua yang cocok, dan Buat untuk Pelanggan itu', async () => {
    const { asked, handler } = serveSearch(found);
    await searchFor('  sinar ', [handler]);

    await documentsOffered();

    expect(asked).toEqual(['sinar']);
    expect(offeredNames()).toEqual([
      `${sinar.name} SINAR`,
      invoiceOption,
      paymentOption,
      text.all(14, messages.salesInvoices.title),
      messages.salesInvoices.title,
      messages.customerPayments.title,
    ]);
    expect(
      within(screen.getByRole('group', { name: text.createForCustomer })).getAllByRole('option'),
    ).toHaveLength(2);
    expect(chosen()).toBe(offered()[0]);
  });

  it('tidak bertanya untuk satu huruf, dan tidak bagi yang tidak boleh membaca apa pun', async () => {
    const { asked, handler } = serveSearch(found);
    const all = await searchFor('s', [handler]);
    await new Promise((done) => setTimeout(done, 300));
    expect(asked).toEqual([]);
    all.unmount();

    await searchFor('sinar', [handler], warehouseStaff);
    await new Promise((done) => setTimeout(done, 300));
    expect(asked).toEqual([]);
  });

  it('menampilkan halaman seketika, dan dokumen menyusul tanpa memindahkan sorotan', async () => {
    const answer = deferred();
    await searchFor('penerimaan', [serveSearch(found, answer.promise).handler]);
    const page = inSales(nav.customerPayments);
    expect(offeredNames()[0]).toBe(page);
    expect(screen.getByRole('status')).toHaveTextContent(text.searching);
    const highlighted = chosen();

    answer.resolve();
    await documentsOffered();

    expect(chosen()).toBe(highlighted);
    expect(offeredNames()[0]).toBe(page);
  });

  it('tidak menampilkan jawaban kata lama atas kata yang baru', async () => {
    const slow = deferred();
    const answers = http.get('/api/v1/search', async ({ request, response }) => {
      if (new URL(request.url).searchParams.get('q') === 'sinar') {
        await slow.promise;
        return response(200).json(found);
      }
      return response(200).json(nothing);
    });
    const { user } = await searchFor('sinar', [answers]);
    await new Promise((done) => setTimeout(done, 300));

    await user.type(searchField(), ' x');
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(text.none('sinar x'));
    });
    slow.resolve();
    await new Promise((done) => setTimeout(done, 100));

    expect(offeredNames()).not.toContain(invoiceOption);
    expect(screen.getByRole('status')).toHaveTextContent(text.none('sinar x'));
  });

  it('tidak menyisakan dokumen kata sebelumnya selagi kata yang baru belum ditanyakan', async () => {
    const { user } = await searchFor('sinar', [serveSearch(found).handler]);
    await documentsOffered();

    await user.type(searchField(), ' x');

    expect(offeredNames()).not.toContain(invoiceOption);
  });

  it('tetap menawarkan halaman bila pencarian gagal, dan bisa dicoba lagi', async () => {
    let calls = 0;
    const failsOnce = http.get('/api/v1/search', ({ response }) => {
      calls += 1;
      return calls === 1 ? HttpResponse.error() : response(200).json(found);
    });
    const { user } = await searchFor('penerimaan', [failsOnce]);

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(text.failed);
    });
    expect(offeredNames()[0]).toBe(inSales(nav.customerPayments));
    await user.click(screen.getByRole('option', { name: text.retry }));

    await documentsOffered();
    expect(searchField()).toBeInTheDocument();
  });

  it('membuka dokumen yang dipilih', async () => {
    const { user, router } = await searchFor('sinar', [serveSearch(found).handler]);
    await documentsOffered();

    await user.keyboard('{ArrowDown}{Enter}');

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sales/invoices/${invoiceId}`);
    });
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveFocus();
    });
  });

  it('membuka daftar dengan kata yang sama dari Lihat semua', async () => {
    const { user, router } = await searchFor('sinar', [serveSearch(found).handler]);
    await documentsOffered();

    await user.click(
      screen.getByRole('option', { name: text.all(14, messages.salesInvoices.title) }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sales/invoices');
    });
    expect(router.state.location.search).toMatchObject({ search: 'sinar' });
  });

  it('membuka form baru dengan Pelanggan terisi dari Buat untuk Pelanggan ini', async () => {
    const { user, router } = await searchFor('sinar', [
      serveSearch(found).handler,
      ...invoiceForm(),
    ]);
    await documentsOffered();

    await user.click(
      within(screen.getByRole('group', { name: text.createForCustomer })).getByRole('option', {
        name: messages.salesInvoices.title,
      }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sales/invoices/new');
    });
    expect(router.state.location.search).toMatchObject({ customer_id: sinar.id });
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveTextContent(sinar.name);
    });
  });

  it('memulai ulang form baru yang sudah terbuka untuk Pelanggan yang dipilih', async () => {
    const { user, router } = await openShell('/');
    server.use(serveSearch(found).handler, ...invoiceForm());
    // The empty form first, as from "Buat Faktur Penjualan".
    await pressSearch(user);
    await user.click(screen.getByRole('option', { name: messages.salesInvoices.title }));
    await screen.findByRole('combobox', { name: messages.salesInvoices.customerLabel });
    expect(screen.getByRole('main')).not.toHaveTextContent(sinar.name);

    await pressSearch(user);
    await user.type(searchField(), 'sinar');
    await documentsOffered();
    await user.click(
      within(screen.getByRole('group', { name: text.createForCustomer })).getByRole('option', {
        name: messages.salesInvoices.title,
      }),
    );

    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ customer_id: sinar.id });
    });
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveTextContent(sinar.name);
    });
  });

  it('membuka daftarnya, bukan halaman ubahnya, bagi yang hanya boleh melihat Pelanggan', async () => {
    const viewer = { ...admin, permissions: ['customer.read' as const] };
    const { user, router } = await searchFor('sinar', [serveSearch(found).handler], viewer);

    await user.click(
      await within(screen.getByRole('listbox')).findByRole('option', { name: /SINAR/ }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sales/customers');
    });
    expect(router.state.location.search).toMatchObject({ q: 'SINAR' });
  });

  it('hanya menyebut yang dicari untuk User itu, dengan daftar yang boleh dibukanya', async () => {
    const cashier = { ...admin, permissions: ['cash_receipt.read' as const] };
    await searchFor('zzz', [serveSearch(nothing).handler], cashier);

    expect(
      await screen.findByRole('option', { name: text.openList(messages.cashReceipts.title) }),
    ).toBeVisible();
    expect(screen.getByText('Nomor, nama, dan jumlah dokumen juga sudah dicari.')).toBeVisible();
  });
});

describe('Terakhir dibuka di Ctrl K', () => {
  const report = () =>
    http.get('/api/v1/reports/profit-and-loss', () => new HttpResponse(null, { status: 500 }));

  it('menyebut yang dibuka tanpa nominal, lalu Buat dokumen, dan dihapus saat keluar', async () => {
    server.use(
      report(),
      http.post('/api/v1/auth/logout', ({ response }) => response(204).empty()),
    );
    const { user, router } = await openShell('/finance/profit-and-loss');
    await pressSearch(user);

    const recent = screen.getByRole('group', { name: text.recent });
    expect(
      within(recent)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual([`${nav.profitAndLoss} ${text.report}`]);
    const create = screen.getByRole('group', { name: text.createDocument });
    expect(
      within(create)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual([nav.salesInvoices, nav.customerPayments, nav.apBills]);
    expect(Object.keys(window.localStorage)).toContain(`erp-jsm.recent.${admin.id}`);

    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: admin.name }));
    await user.click(await screen.findByRole('menuitem', { name: messages.auth.logout }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
    expect(Object.keys(window.localStorage)).not.toContain(`erp-jsm.recent.${admin.id}`);
  });

  it('dihapus saat keluar walau Session-nya sudah berakhir', async () => {
    server.use(
      report(),
      http.post('/api/v1/auth/logout', () => new HttpResponse(null, { status: 401 })),
    );
    const { user } = await openShell('/finance/profit-and-loss');
    await waitFor(() => {
      expect(Object.keys(window.localStorage)).toContain(`erp-jsm.recent.${admin.id}`);
    });

    await user.click(screen.getByRole('button', { name: admin.name }));
    await user.click(await screen.findByRole('menuitem', { name: messages.auth.logout }));

    await waitFor(() => {
      expect(Object.keys(window.localStorage)).not.toContain(`erp-jsm.recent.${admin.id}`);
    });
  });

  it('tidak menawarkan yang tidak boleh lagi dibuka User', async () => {
    window.localStorage.setItem(
      `erp-jsm.recent.${salesInvoiceReader.id}`,
      JSON.stringify([
        { path: `/purchasing/vendors/${mitra.id}`, name: mitra.name },
        { path: `/sales/invoices/${invoiceId}`, name: 'INV/2026/04/0013' },
      ]),
    );
    const { user } = await openShell('/', salesInvoiceReader);
    await pressSearch(user);

    expect(offeredNames()).toEqual([`INV/2026/04/0013 ${nav.salesInvoices}`]);
  });
});

describe('pencarian di Mac', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('dibuka dengan Cmd K, bukan Ctrl K', async () => {
    asMac();
    const { user } = await openShell('/');

    await pressSearch(user);
    expect(screen.queryByRole('combobox', { name: text.title })).not.toBeInTheDocument();
    await user.keyboard('{Meta>}k{/Meta}');

    expect(searchField()).toBeInTheDocument();
  });
});

describe('pencarian di layar yang sempit, di bawah 1024px', () => {
  // jsdom lays nothing out: the query of that width answers for the window.
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tinggal ikon yang tetap bernama, dan tetap membuka pencarian', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 1023.98px)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const { user } = await openShell('/settings/company');

    const button = await screen.findByRole('button', {
      name: text.button,
    });
    expect(button).toHaveTextContent('');
    await user.click(button);

    await waitFor(() => {
      expect(searchField()).toHaveFocus();
    });
  });
});
