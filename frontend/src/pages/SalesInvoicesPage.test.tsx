import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { SalesInvoiceSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { typeDate } from '../test/date';
import { deferred } from '../test/deferred';
import { chooseQueue, openDates, openFilters } from '../test/filters';
import { resultAnnouncement } from '../test/resultCount';
import { admin, salesInvoiceReader, signedInAs, warehouseStaff } from '../test/auth';
import { budi, idr, sinar, noListSummary } from '../test/fixtures';
import { menuEntry } from '../test/menu';
import { chooseOption, chosenIn } from '../test/select';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';

const text = messages.salesInvoices;
const cycle = cycleText(salesInvoices);

function summary(
  fields: Partial<SalesInvoiceSummary> & Pick<SalesInvoiceSummary, 'id' | 'draft_code'>,
): SalesInvoiceSummary {
  return {
    returned: false,
    provisional: false,
    status: 'DRAFT',
    customer: sinar,
    invoice_date: '2026-03-10',
    due_date: '2026-04-09',
    currency: idr,
    total: '13320000',
    awaiting_tax_invoice: false,
    ...fields,
  };
}

const march = summary({ id: '0190f1d2-0000-7000-8000-00000000f001', draft_code: 'DRAFT-0002' });
const early = summary({
  id: '0190f1d2-0000-7000-8000-00000000f002',
  draft_code: 'DRAFT-0001',
  customer: budi,
  invoice_date: '2026-03-01',
  due_date: '2026-03-31',
  total: '100000.5',
});

function serveList(items: SalesInvoiceSummary[], total = items.length) {
  const queries: URLSearchParams[] = [];
  const handler = http.get('/api/v1/sales-invoices', ({ request, response }) => {
    queries.push(new URL(request.url).searchParams);
    return response(200).json({ items, total, summary: noListSummary });
  });
  return { handler, queries };
}

const filterOptions = http.get('/api/v1/sales-invoices/filter-options', ({ response }) =>
  response(200).json({ customers: [budi, sinar] }),
);

async function openListAs(
  me = admin,
  path = '/sales/invoices',
  items = [march, early],
  total?: number,
) {
  const list = serveList(items, total);
  server.use(signedInAs(me), filterOptions, list.handler);
  const user = userEvent.setup();
  renderApp(path);
  await screen.findByRole('heading', { name: text.title });
  const first = items[0];
  if (first !== undefined) {
    await screen.findByText(first.draft_code);
  }
  return { user, queries: list.queries };
}

function row(code: string): HTMLElement {
  const tr = screen.getByText(code).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

function lastQuery(queries: URLSearchParams[]): Record<string, string> {
  const last = queries.at(-1);
  if (last === undefined) {
    throw new Error('no list request');
  }
  return Object.fromEntries(last.entries());
}

describe('Daftar Faktur Penjualan', () => {
  it('menandai Draf yang dikembalikan dan belum diajukan lagi', async () => {
    await openListAs(admin, '/sales/invoices', [march, { ...early, returned: true }]);

    const row = (code: string) => within(screen.getByRole('row', { name: new RegExp(code) }));
    expect(
      await row('DRAFT-0001').findByText(cycleText(salesInvoices).returnedLabel),
    ).toBeInTheDocument();
    expect(row('DRAFT-0001').queryByText(messages.documentStatus.DRAFT)).not.toBeInTheDocument();
    expect(row('DRAFT-0002').getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
  });

  it('menandai Draf yang belum lengkap', async () => {
    await openListAs(admin, '/sales/invoices', [{ ...march, provisional: true }, early]);

    const [incomplete, complete] = [march, early].map((invoice) =>
      screen.getByRole('row', { name: new RegExp(invoice.draft_code) }),
    );
    expect(incomplete).toHaveTextContent(messages.documentForm.incompleteLabel);
    expect(complete).not.toHaveTextContent(messages.documentForm.incompleteLabel);
  });

  it('menampilkan Faktur Penjualan dengan Pelanggan, tanggal, jatuh tempo, status, dan total di menu Penjualan', async () => {
    const { queries } = await openListAs();

    expect(await menuEntry(messages.nav.sales, messages.nav.salesInvoices)).toBeInTheDocument();
    const draft = within(row('DRAFT-0002'));
    expect(draft.getByText('PT Sinar Jaya')).toBeInTheDocument();
    expect(draft.getByText('10 Mar 2026')).toBeInTheDocument();
    expect(draft.getByText('9 Apr 2026')).toBeInTheDocument();
    expect(draft.getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
    expect(draft.getByRole('cell', { name: '13.320.000,00' })).toBeInTheDocument();
    expect(within(row('DRAFT-0001')).getByRole('cell', { name: '100.000,50' })).toBeInTheDocument();
    // Nothing is posted among them, so the foot only counts (#711).
    expect(screen.getByText(text.total(2), { selector: 'span' })).toBeInTheDocument();
    expect(lastQuery(queries)).toEqual({ page: '1', page_size: '50' });
  });

  it('tidak tampil bagi User tanpa sales_invoice.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/sales/invoices');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(await menuEntry(messages.nav.sales, messages.nav.salesInvoices)).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol buat kepada pemegang sales_invoice.create', async () => {
    await openListAs(salesInvoiceReader);

    expect(within(row('DRAFT-0002')).getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: text.create })).not.toBeInTheDocument();
  });

  it('menyimpan halaman, Pelanggan, status, dan rentang tanggal faktur serta jatuh tempo di URL', async () => {
    const { user, queries } = await openListAs(admin, '/sales/invoices', [march], 120);

    await user.click(within(screen.getByTitle('2')).getByRole('button'));
    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({ page: '2', page_size: '50' });
    });

    // A different filter has different pages, so it starts from the first.
    await openFilters(user);
    await user.click(screen.getByRole('combobox', { name: text.customerLabel }));
    await user.click(await screen.findByTitle('SINAR — PT Sinar Jaya'));
    await user.click(screen.getByRole('combobox', { name: cycle.statusLabel }));
    await user.click(await screen.findByTitle(messages.documentStatus.DRAFT));
    await typeDate(user, screen.getByLabelText(text.dueDateFromLabel), '1/4/2026');
    await typeDate(user, screen.getByLabelText(text.dueDateToLabel), '30/4/2026');
    await openDates(user, text.invoiceDateLabel);
    await typeDate(user, screen.getByLabelText(text.invoiceDateFromLabel), '1/3/2026');
    await typeDate(user, screen.getByLabelText(text.invoiceDateToLabel), '31/3/2026');
    const filters = {
      customer_id: sinar.id,
      status: 'DRAFT',
      invoice_date_from: '2026-03-01',
      invoice_date_to: '2026-03-31',
      due_date_from: '2026-04-01',
      due_date_to: '2026-04-30',
    };
    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({ page: '1', page_size: '50', ...filters });
    });
    expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual(filters);
  });

  it('menyebut nilai filter yang berlaku sebagai keterangan isiannya', async () => {
    const { user } = await openListAs();
    await openFilters(user);
    const combobox = (name: string) => screen.getByRole('combobox', { name });
    expect(combobox(cycle.statusLabel)).toHaveAccessibleDescription(
      messages.documentForm.allStatuses,
    );
    expect(combobox(text.customerLabel)).toHaveAccessibleDescription(text.allCustomers);

    await user.click(combobox(cycle.statusLabel));
    await user.click(await screen.findByTitle(messages.documentStatus.SUBMITTED));

    await waitFor(() => {
      expect(combobox(cycle.statusLabel)).toHaveAccessibleDescription(
        messages.documentStatus.SUBMITTED,
      );
    });
  });

  it('mengumumkan jumlah hasil sesudah filter berubah, juga bila jumlahnya sama atau nol', async () => {
    const held = deferred();
    const again = deferred();
    let unfiltered = 0;
    server.use(
      signedInAs(admin),
      filterOptions,
      http.get('/api/v1/sales-invoices', async ({ request, response }) => {
        const status = new URL(request.url).searchParams.get('status');
        if (status === 'DRAFT') {
          await held.promise;
        }
        if (status === null) {
          unfiltered += 1;
          if (unfiltered > 1) {
            await again.promise;
          }
        }
        const items = status === 'POSTED' ? [] : [march, early];
        return response(200).json({ items, total: items.length, summary: noListSummary });
      }),
    );
    const user = userEvent.setup();
    renderApp('/sales/invoices');
    const choose = async (status: string) => {
      await openFilters(user);
      await user.click(screen.getByRole('combobox', { name: cycle.statusLabel }));
      // The option, not a filter that already shows the same words.
      const options = await screen.findAllByTitle(status);
      const option = options.find((each) => each.classList.contains('ant-select-item-option'));
      await user.click(option ?? document.body);
    };
    await screen.findByText(march.draft_code);
    const region = resultAnnouncement();
    await waitFor(() => {
      expect(region).toHaveTextContent(text.total(2));
    });

    await choose(messages.documentStatus.DRAFT);
    // Emptied while the list loads, so the same number is heard again.
    await waitFor(() => {
      expect(region).toBeEmptyDOMElement();
    });
    held.resolve();
    // The count of Draf is said with its status, as the foot says it.
    await waitFor(() => {
      expect(region).toHaveTextContent('2 faktur Draf');
    });

    await choose(messages.documentStatus.POSTED);
    await waitFor(() => {
      expect(region).toHaveTextContent(text.emptyFiltered);
    });
    expect(resultAnnouncement()).toBe(region);

    // A list already loaded once shows its rows at once, but its number waits for the reload.
    await choose(messages.documentForm.allStatuses);
    await screen.findByText(march.draft_code);
    expect(region).toBeEmptyDOMElement();
    again.resolve();
    await waitFor(() => {
      expect(region).toHaveTextContent(text.total(2));
    });
  });

  it('tidak mengumumkan jumlah hasil saat daftar gagal dimuat', async () => {
    server.use(
      signedInAs(admin),
      filterOptions,
      http.get('/api/v1/sales-invoices', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
    );
    renderApp('/sales/invoices');

    expect(await screen.findByText(cycle.loadFailed)).toBeInTheDocument();
    expect(resultAnnouncement()).toBeEmptyDOMElement();
  });

  // An empty place for a count would say it is still on its way (#711).
  it('tidak memberi tempat angka pada tab bila daftar gagal dimuat', async () => {
    server.use(
      signedInAs(admin),
      filterOptions,
      http.get('/api/v1/sales-invoices', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
    );
    renderApp('/sales/invoices');

    await screen.findByText(cycle.loadFailed);
    const tab = screen
      .getByRole('radio', { name: messages.documentList.allQueue })
      .closest('label');
    expect(tab).toHaveTextContent(messages.documentList.allQueue);
    expect(tab?.querySelector('[aria-hidden]')).toBeNull();
  });

  it('membuka filter yang tersimpan di URL dan mengabaikan nilai yang tidak sah', async () => {
    const { queries } = await openListAs(
      admin,
      `/sales/invoices?page=2&customer_id=${budi.id}&status=BATAL&due_date_from=2026-04-01&invoice_date_to=kemarin`,
      [],
    );

    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({
        page: '2',
        page_size: '50',
        customer_id: budi.id,
        due_date_from: '2026-04-01',
      });
    });
    expect(screen.getByText(text.emptyFiltered)).toBeInTheDocument();
  });

  it('menolak rentang tanggal yang terbalik tanpa memanggil server', async () => {
    const list = serveList([march]);
    server.use(signedInAs(admin), filterOptions, list.handler);
    renderApp('/sales/invoices?due_date_from=2026-04-30&due_date_to=2026-04-01');

    expect(await screen.findByText(messages.documentForm.invalidRange)).toBeInTheDocument();
    expect(screen.queryByText('DRAFT-0002')).not.toBeInTheDocument();
    expect(list.queries).toHaveLength(0);
  });

  it('menulis Belum dicatat hanya pada faktur yang menurut server menunggu Faktur Pajak', async () => {
    const posted = (id: string, number: string, awaiting: boolean) =>
      summary({
        id,
        draft_code: number,
        number,
        status: 'POSTED',
        awaiting_tax_invoice: awaiting,
      });
    // Both are POSTED without a number: only the server knows which one bears PPN.
    await openListAs(admin, '/sales/invoices', [
      posted('0190f1d2-0000-7000-8000-00000000f004', 'INV/2026/03/0004', true),
      posted('0190f1d2-0000-7000-8000-00000000f005', 'INV/2026/03/0005', false),
    ]);

    expect(within(row('INV/2026/03/0004')).getByText(text.taxInvoiceMissing)).toBeInTheDocument();
    expect(
      within(row('INV/2026/03/0005')).queryByText(text.taxInvoiceMissing),
    ).not.toBeInTheDocument();
  });

  it('menampilkan nomor Faktur Pajak dan menyaring faktur yang Faktur Pajaknya belum dicatat', async () => {
    const recorded = summary({
      id: '0190f1d2-0000-7000-8000-00000000f003',
      draft_code: 'DRAFT-0003',
      number: 'INV/2026/03/0003',
      status: 'POSTED',
      tax_invoice_number: '04002600000012345',
    });
    const { user, queries } = await openListAs(admin, '/sales/invoices', [march, recorded]);

    expect(within(row('INV/2026/03/0003')).getByText('04002600000012345')).toBeInTheDocument();
    expect(lastQuery(queries)).toEqual({ page: '1', page_size: '50' });

    await chooseQueue(user, messages.documentList.missingTaxInvoiceQueue);

    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({
        page: '1',
        page_size: '50',
        queue: 'NO_TAX_INVOICE',
      });
    });
    expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({
      queue: 'NO_TAX_INVOICE',
    });
  });

  it('membaca alamat lama yang menyebut antreannya lewat Faktur Pajak', async () => {
    const { queries } = await openListAs(admin, '/sales/invoices?tax_invoice_recorded=missing');

    expect(lastQuery(queries)).toEqual({ page: '1', page_size: '50', queue: 'NO_TAX_INVOICE' });
    expect(
      screen.getByRole('radio', { name: new RegExp(messages.documentList.missingTaxInvoiceQueue) }),
    ).toBeChecked();
  });
});

describe('Cari, urut, antrean, dan total di Daftar Faktur Penjualan', () => {
  const list = messages.documentList;
  const counted = {
    queues: { all: 67, open: 25, overdue: 5, submitted: 4, no_tax_invoice: 10 },
    posted: { count: 59, total: '6993943500', outstanding: '4193901500' },
  };
  const late = summary({
    id: '0190f1d2-0000-7000-8000-00000000f009',
    draft_code: 'DRAFT-0009',
    number: 'INV/2026/02/0009',
    status: 'POSTED',
    outstanding: '13320000',
    settlement_status: 'UNPAID',
    days_overdue: 33,
  });

  /** The list answering with the counts and sums above; nothing matches the word "kosong". */
  async function open(path = '/sales/invoices') {
    const queries: URLSearchParams[] = [];
    server.use(
      signedInAs(admin),
      filterOptions,
      http.get('/api/v1/sales-invoices', ({ request, response }) => {
        const query = new URL(request.url).searchParams;
        queries.push(query);
        const none = query.get('search') === 'kosong';
        return response(200).json({
          items: none ? [] : [late],
          total: none ? 0 : 1,
          summary: counted,
        });
      }),
    );
    const user = userEvent.setup();
    renderApp(path);
    await screen.findByRole('radio', { name: `${list.allQueue} 67` });
    return { user, last: () => Object.fromEntries(queries.at(-1) ?? []), queries };
  }
  const address = () => Object.fromEntries(new URLSearchParams(window.location.search));
  const box = () => screen.getByRole('searchbox', { name: list.searchLabel(text.title) });
  const head = (name: string) => screen.getByRole('columnheader', { name });

  it('menampilkan jumlah tiap antrean, serta jumlah, Total, dan Sisa yang diposting di kaki', async () => {
    await open();

    for (const name of [
      `${list.openQueue} 25`,
      `${list.overdueQueue} 5`,
      `${list.submittedQueue} 4`,
      `${list.missingTaxInvoiceQueue} 10`,
    ]) {
      expect(screen.getByRole('radio', { name })).toBeInTheDocument();
    }
    const foot = screen.getByText(text.posted(59)).parentElement;
    expect(foot).toHaveTextContent(`${list.totals} ${text.totalLabel} 6.993.943.500,00`);
    expect(foot).toHaveTextContent(
      `${list.totals} ${messages.settlement.outstandingColumn} 4.193.901.500,00`,
    );
  });

  // A sum of nothing posted reads as zero, which the list never owes (#711).
  it('hanya menghitung dokumen, tanpa Total, bila yang dicari belum ada yang diposting', async () => {
    server.use(
      signedInAs(admin),
      filterOptions,
      http.get('/api/v1/sales-invoices', ({ response }) =>
        response(200).json({
          items: [march],
          total: 1,
          summary: { ...counted, posted: { count: 0, total: '0', outstanding: '0' } },
        }),
      ),
    );
    renderApp('/sales/invoices?search=DRAFT');

    const said = await screen.findByText(text.total(1), { selector: 'span' });

    expect(said.parentElement?.parentElement).not.toHaveTextContent(list.totals);
  });

  // A queue is a tab, not a filter: there is none to lift (#741).
  it('mengatakan antrean yang kosong tanpa menyebut filter', async () => {
    server.use(
      signedInAs(admin),
      filterOptions,
      http.get('/api/v1/sales-invoices', ({ response }) =>
        response(200).json({ items: [], total: 0, summary: counted }),
      ),
    );
    renderApp('/sales/invoices?queue=SUBMITTED');

    expect(
      await screen.findByText(list.emptyQueue(text.title, list.submittedQueue)),
    ).toBeInTheDocument();
    expect(screen.queryByText(text.emptyFiltered)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: messages.documentForm.clearFilters }),
    ).not.toBeInTheDocument();
  });

  it('menulis tab seperti terakhir dilihat selagi daftarnya dimuat lagi', async () => {
    const held = deferred();
    server.use(
      signedInAs(admin),
      filterOptions,
      http.get('/api/v1/sales-invoices', async ({ request, response }) => {
        if (new URL(request.url).searchParams.get('queue') === 'SUBMITTED') {
          await held.promise;
        }
        return response(200).json({
          items: [march],
          total: 1,
          summary: { ...counted, queues: { ...counted.queues, awaiting_approval: 11 } },
        });
      }),
    );
    const leave = (path: string) => {
      act(() => {
        window.history.pushState({}, '', path);
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
    };
    const waiting = { name: `${list.approvalQueue} 11` };
    renderApp('/sales/invoices');
    await screen.findByRole('radio', waiting);
    leave('/');
    await waitFor(() => {
      expect(screen.queryByRole('radio', waiting)).not.toBeInTheDocument();
    });

    // Another queue, which nothing is cached for.
    leave('/sales/invoices?queue=SUBMITTED');

    expect(await screen.findByRole('radio', waiting)).toBeInTheDocument();
    held.resolve();
  });

  // What Beranda's "Draf saya" and "Dikembalikan ke Draf" open (#538).
  it('menyaring ke buatan sendiri dan yang dikembalikan dari alamatnya, dengan filter yang bisa dilepas', async () => {
    const { user, last } = await open('/sales/invoices?mine=true&returned=true');
    expect(last()).toMatchObject({ mine: 'true', returned: 'true' });
    const made = list.filterValue(list.madeByLabel, list.madeByMe);
    const returned = list.filterValue(list.returnedLabel, list.returnedOnly);
    expect(screen.getByRole('button', { name: list.removeFilter(returned) })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: list.removeFilter(made) }));

    await waitFor(() => {
      expect(address()).toEqual({ returned: 'true' });
    });
    await waitFor(() => {
      expect(last()).toEqual({ page: '1', page_size: '50', returned: 'true' });
    });
    await user.click(screen.getByRole('button', { name: list.clear }));
    await waitFor(() => {
      expect(last()).toEqual({ page: '1', page_size: '50' });
    });
    expect(address()).toEqual({});
  });

  it('memindahkan fokus ke isian cari dengan "/", lalu mencari sesudah ketikan berhenti dan menyimpannya di alamat', async () => {
    const { user, last, queries } = await open();

    await user.keyboard('/');
    expect(box()).toHaveFocus();
    expect(box()).toHaveValue('');
    await user.keyboard('sinar');

    await waitFor(() => {
      expect(last()).toEqual({ page: '1', page_size: '50', search: 'sinar' });
    });
    expect(address()).toEqual({ search: 'sinar' });
    // Satu permintaan untuk kata itu, bukan satu per huruf.
    expect(queries.filter((query) => query.has('search'))).toHaveLength(1);
    expect(box()).toHaveFocus();
  });

  it('menyebut bahwa rentang tanggal tidak dipakai selama mencari, juga rentang yang tidak urut', async () => {
    const { last } = await open(
      '/sales/invoices?search=sinar&invoice_date_from=2026-04-30&invoice_date_to=2026-04-01',
    );

    expect(screen.getByText(list.datesIgnored)).toBeInTheDocument();
    expect(screen.queryByText(messages.documentForm.invalidRange)).not.toBeInTheDocument();
    expect(last()).toMatchObject({ search: 'sinar' });
    expect(
      screen.getByRole('button', { name: `${text.invoiceDateLabel}: ${list.allDates}` }),
    ).toBeInTheDocument();
  });

  it('menawarkan Hapus pencarian bila tidak ada yang cocok, lalu fokus kembali ke isian cari', async () => {
    const { user, last } = await open('/sales/invoices?search=kosong');

    expect(await screen.findByText(list.noMatchHint)).toBeInTheDocument();
    expect(screen.getAllByText(list.noMatch('kosong'))).not.toHaveLength(0);
    await user.click(screen.getByRole('button', { name: list.clearSearch }));

    await waitFor(() => {
      expect(address()).toEqual({});
    });
    expect(last()).toEqual({ page: '1', page_size: '50' });
    expect(box()).toHaveValue('');
    await waitFor(() => {
      expect(box()).toHaveFocus();
    });
  });

  it('menyebut rentang jatuh tempo yang tidak dipakai selama mencari', async () => {
    await open('/sales/invoices?search=sinar&due_date_from=2026-04-01');

    expect(await screen.findByText(list.datesIgnored)).toBeInTheDocument();
  });

  it('menawarkan mencari tanpa antrean bila yang dicari tidak ada di antrean itu', async () => {
    const { user, last } = await open(
      '/sales/invoices?search=kosong&queue=OVERDUE&due_date_from=2026-04-01',
    );

    expect(await screen.findByText(list.noMatchNarrowedHint)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: list.widenSearch }));

    // The word stays, and so do the dates, which count again once the search is gone.
    await waitFor(() => {
      expect(address()).toEqual({ search: 'kosong', due_date_from: '2026-04-01' });
    });
    expect(last()).toEqual({
      page: '1',
      page_size: '50',
      search: 'kosong',
      due_date_from: '2026-04-01',
    });
  });

  it('mengurutkan lewat papan ketik dari kepala kolom dan menyebut urutannya', async () => {
    const { last } = await open();
    // AntD membaca Enter dari keyCode, yang tidak diisi userEvent; peramban diperiksa di e2e.
    const pressEnter = () =>
      fireEvent.keyDown(document.activeElement ?? document.body, {
        keyCode: 13,
      });
    expect(head(text.dateColumn)).toHaveAttribute('aria-sort', 'descending');

    head(text.totalLabel).focus();
    pressEnter();
    await waitFor(() => {
      expect(last()).toEqual({ page: '1', page_size: '50', sort: '-total' });
    });
    expect(head(text.totalLabel)).toHaveAttribute('aria-sort', 'descending');
    expect(head(text.dateColumn)).not.toHaveAttribute('aria-sort');

    pressEnter();
    await waitFor(() => {
      expect(address()).toEqual({ sort: 'total' });
    });
    expect(head(text.totalLabel)).toHaveAttribute('aria-sort', 'ascending');

    // Kembali ke urutan bawaan: alamatnya kosong lagi.
    head(text.dateColumn).focus();
    pressEnter();
    await waitFor(() => {
      expect(address()).toEqual({});
    });
  });

  it('pindah antrean, dan mengurutkan yang lewat jatuh tempo dari yang paling lama dengan harinya', async () => {
    const { user, last } = await open();
    expect(
      screen.queryByRole('columnheader', { name: list.overdueColumn }),
    ).not.toBeInTheDocument();

    await chooseQueue(user, list.overdueQueue);

    await waitFor(() => {
      expect(last()).toEqual({ page: '1', page_size: '50', queue: 'OVERDUE', sort: 'due_date' });
    });
    expect(address()).toEqual({ queue: 'OVERDUE' });
    expect(head(list.overdueColumn)).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: list.days(33) })).toBeInTheDocument();
    expect(head(text.dueDateLabel)).toHaveAttribute('aria-sort', 'ascending');
  });
});

describe('Pelunasan di Daftar Faktur Penjualan', () => {
  const posted = (
    draft_code: string,
    number: string,
    fields: Partial<SalesInvoiceSummary>,
  ): SalesInvoiceSummary =>
    summary({ id: `${march.id.slice(0, -4)}${number.slice(-4)}`, draft_code, number, ...fields });
  const unpaid = posted('DRAFT-0003', 'INV/2026/03/0001', {
    status: 'POSTED',
    outstanding: '13320000',
    settlement_status: 'UNPAID',
  });
  const partial = posted('DRAFT-0004', 'INV/2026/03/0002', {
    status: 'POSTED',
    outstanding: '320000',
    settlement_status: 'PARTIAL',
  });
  const paid = posted('DRAFT-0005', 'INV/2026/03/0003', {
    status: 'POSTED',
    outstanding: '0',
    settlement_status: 'PAID',
  });
  const items = [unpaid, partial, paid, march];
  const settlement = messages.settlement;

  async function openPosted(path = '/sales/invoices') {
    const list = serveList(items);
    server.use(signedInAs(admin), filterOptions, list.handler);
    const user = userEvent.setup();
    renderApp(path);
    await screen.findByText('INV/2026/03/0001');
    return { user, queries: list.queries };
  }

  it('menampilkan status pelunasan menggantikan Diposting, dengan Sisa hanya pada faktur yang diposting', async () => {
    await openPosted();

    for (const [number, status, outstanding] of [
      ['INV/2026/03/0001', settlement.status.UNPAID, '13.320.000,00'],
      ['INV/2026/03/0002', settlement.status.PARTIAL, '320.000,00'],
      ['INV/2026/03/0003', settlement.status.PAID, '0,00'],
    ] as const) {
      const cells = within(row(number));
      expect(cells.getByText(status)).toBeInTheDocument();
      expect(cells.getAllByRole('cell').at(-1)).toHaveTextContent(outstanding);
      expect(cells.queryByText(messages.documentStatus.POSTED)).not.toBeInTheDocument();
    }
    const draft = within(row('DRAFT-0002'));
    expect(draft.getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
    expect(draft.getAllByRole('cell').at(-1)).toHaveTextContent(/^–$/);
    expect(
      screen.getByRole('columnheader', { name: settlement.outstandingColumn }),
    ).toBeInTheDocument();
  });

  it('menyaring menurut Pelunasan lewat filter Status, menyimpannya di URL, dan mencabutnya', async () => {
    const { user, queries } = await openPosted('/sales/invoices?status=DRAFT');

    await openFilters(user);
    await chooseOption(user, document.body, cycle.statusLabel, settlement.status.PARTIAL);

    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({
        page: '1',
        page_size: '50',
        settlement_status: 'PARTIAL',
      });
    });
    expect(window.location.search).toContain('settlement_status=PARTIAL');
    expect(chosenIn(cycle.statusLabel)).toHaveTextContent(settlement.status.PARTIAL);

    // Diposting takes every Pelunasan back.
    await chooseOption(user, document.body, cycle.statusLabel, messages.documentStatus.POSTED);
    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({ page: '1', page_size: '50', status: 'POSTED' });
    });
    await chooseOption(user, document.body, cycle.statusLabel, settlement.status.UNPAID);
    await waitFor(() => {
      expect(window.location.search).toContain('settlement_status=UNPAID');
    });

    // At the foot of the open panel, which also clears them as the one beside the chips does.
    const panel = screen.getByRole('dialog', { name: messages.documentList.filterTitle });
    await user.click(within(panel).getByRole('button', { name: messages.documentList.clear }));
    await waitFor(() => {
      expect(window.location.search).not.toContain('settlement_status');
    });
  });

  it('membuka ulang alamat yang menyimpan saringan Pelunasan, dan mengabaikan nilai yang tidak dikenal', async () => {
    const { user, queries } = await openPosted('/sales/invoices?settlement_status=PAID');

    expect(lastQuery(queries)).toEqual({ page: '1', page_size: '50', settlement_status: 'PAID' });
    await openFilters(user);
    expect(chosenIn(cycle.statusLabel)).toHaveTextContent(settlement.status.PAID);
  });
});
