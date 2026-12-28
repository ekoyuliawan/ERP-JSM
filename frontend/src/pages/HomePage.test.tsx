import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http as anyRequest } from 'msw';
import { describe, expect, it } from 'vitest';

import type { CashAccount } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, signedInAs } from '../test/auth';
import { chooseAction, confirmPosting } from '../test/cycle';
import { cashReceipt } from '../test/documents';
import { account, idr } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import type { Me, Permission } from '../lib/api/client';

const text = messages.home;

/** A User holding exactly these Permissions. */
const holding = (...permissions: Permission[]): Me => ({ ...admin, permissions });

const trail = {
  updated_at: '2026-04-01T02:00:00Z',
  updated_by: { id: admin.id, email: admin.email, name: admin.name },
};

function cashAccount(over: Partial<CashAccount> & { code: string; name: string }): CashAccount {
  return {
    id: `0190f1d2-0000-7000-8000-00000000cb${over.code}`,
    kind: 'BANK',
    account: account('1102', 'Bank BCA'),
    allow_overdraft: false,
    is_active: true,
    balance: '0',
    version: 1,
    ...trail,
    ...over,
  };
}

function serveCash(items: CashAccount[]) {
  return http.get('/api/v1/cash-accounts', ({ response }) =>
    response(200).json({ items, total: items.length, currency: idr }),
  );
}

/** Every list of documents answers with nothing waiting. */
const noDocuments = serveWaiting({});

/**
 * The number of documents each list holds that wait, by its path; none for the rest. A count asks for
 * one row, so a new kind of document is answered without being named here.
 */
function serveWaiting(totals: Record<string, number>) {
  return anyRequest.get('*/api/v1/:list', ({ request }) => {
    const { pathname, searchParams } = new URL(request.url);
    return searchParams.get('page_size') === '1'
      ? HttpResponse.json({ items: [], total: totals[pathname] ?? 0, currency: idr })
      : undefined;
  });
}

async function section(name: string) {
  return screen.findByRole('region', { name });
}

describe('Beranda: Posisi kas', () => {
  it('menjumlahkan saldo tiap rekening, dan menandai rekening nonaktif yang masih bersaldo', async () => {
    server.use(
      signedInAs(holding('cash_account.read')),
      serveCash([
        cashAccount({ code: '01', name: 'BCA Operasional', balance: '98071750.5' }),
        cashAccount({ code: '02', name: 'Kas Kecil', balance: '1500000.25' }),
        cashAccount({ code: '03', name: 'Mandiri Lama', balance: '250000', is_active: false }),
        cashAccount({ code: '04', name: 'BNI Ditutup', is_active: false }),
      ]),
    );

    renderApp('/');

    const cash = await section(text.cash);
    expect(await within(cash).findByRole('link', { name: '99.821.750,75' })).toHaveAttribute(
      'href',
      '/cash-bank/accounts',
    );
    const rows = within(cash).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'BCA Operasional98.071.750,50',
      'Kas Kecil1.500.000,25',
      `Mandiri Lama ${text.inactive}250.000,00`,
    ]);
  });

  it('tidak menyebut belum ada rekening bila semuanya nonaktif tanpa saldo', async () => {
    server.use(
      signedInAs(holding('cash_account.read')),
      serveCash([cashAccount({ code: '01', name: 'BNI Ditutup', is_active: false })]),
    );

    renderApp('/');

    const cash = await section(text.cash);
    expect(await within(cash).findByText(text.noHeldAccounts)).toBeInTheDocument();
    expect(within(cash).queryByText(text.noCashAccounts)).not.toBeInTheDocument();
  });

  it('membuka Buku Besar Akun rekening itu bagi yang boleh membacanya', async () => {
    server.use(
      signedInAs(holding('cash_account.read', 'journal_entry.read')),
      serveCash([cashAccount({ code: '01', name: 'BCA Operasional', balance: '1000' })]),
    );

    renderApp('/');

    const cash = await section(text.cash);
    expect(await within(cash).findByRole('link', { name: /BCA Operasional/ })).toHaveAttribute(
      'href',
      `/finance/general-ledger?account_id=${account('1102', '').id}`,
    );
  });
});

function agingAmounts(current: string, late: [string, string, string, string], total: string) {
  const [days_1_30, days_31_60, days_61_90, over_90] = late;
  return { current, days_1_30, days_31_60, days_61_90, over_90, total };
}

function serveAging(
  buckets = agingAmounts('0', ['0', '0', '0', '0'], '0'),
  credit = '0',
  balance = '0',
) {
  return http.get('/api/v1/reports/receivables-aging', ({ request, response }) =>
    response(200).json({
      as_of: new URL(request.url).searchParams.get('as_of') ?? '',
      currency: idr,
      customers: [],
      totals: { buckets, credit, balance },
    }),
  );
}

function servePayables(totals = agingAmounts('0', ['0', '0', '0', '0'], '0')) {
  return http.get('/api/v1/reports/payables-aging', ({ request, response }) =>
    response(200).json({
      as_of: new URL(request.url).searchParams.get('as_of') ?? '',
      currency: idr,
      vendors: [],
      totals,
    }),
  );
}

describe('Beranda: Umur Utang', () => {
  it('menyebut utang per kelompok umur dan membuka laporannya', async () => {
    server.use(
      signedInAs(holding('vendor_payment.read')),
      servePayables(agingAmounts('1000000', ['500000', '250000', '0', '125000.5'], '1875000.5')),
      noDocuments,
    );

    renderApp('/');

    const aging = await section(text.payables);
    const link = await within(aging).findByRole('link', { name: '1.875.000,50' });
    expect(link).toHaveAttribute('href', '/purchasing/payables-aging');
    const aged = messages.payablesAging;
    expect(
      within(aging)
        .getAllByRole('row')
        .map((row) => row.textContent),
    ).toEqual([
      // Beside each amount, its share of the whole.
      `${aged.current}1.000.000,0053%`,
      `${text.overdue}875.000,50`,
      `${aged.days1To30}500.000,0027%`,
      `${aged.days31To60}250.000,0013%`,
      `${aged.days61To90}0,00`,
      `${aged.over90}125.000,507%`,
    ]);
    for (const amount of within(aging).getAllByRole('link')) {
      expect(amount).toHaveAttribute('href', '/purchasing/payables-aging');
    }
    expect(screen.queryByRole('region', { name: text.aging })).not.toBeInTheDocument();
  });

  it('terbuka bagi pembaca laporan keuangan di samping Umur Piutang, dan menyebut bila tidak ada utang', async () => {
    server.use(signedInAs(holding('financial_report.read')), serveAging(), servePayables());

    renderApp('/');

    const payables = await section(text.payables);
    expect(await within(payables).findByText(text.noPayables)).toBeInTheDocument();
    // Each way to a report names its own, told apart in a list of links.
    for (const [part, title, href] of [
      [payables, text.payables, '/purchasing/payables-aging'],
      [await section(text.aging), text.aging, '/sales/receivables-aging'],
    ] as const) {
      expect(
        within(part).getByRole('link', { name: `${text.openAging} ${title}` }),
      ).toHaveAttribute('href', href);
    }
  });
});

describe('Beranda: Umur Piutang', () => {
  it('menyebut piutang per kelompok umur, yang lewat jatuh tempo di bawah judulnya sendiri', async () => {
    server.use(
      signedInAs(holding('financial_report.read')),
      serveAging(
        agingAmounts('1000000', ['500000', '250000', '0', '125000.5'], '1875000.5'),
        '75000',
        '1800000.5',
      ),
      servePayables(),
    );

    renderApp('/');

    const aging = await section(text.aging);
    const link = await within(aging).findByRole('link', { name: '1.800.000,50' });
    expect(link).toHaveAttribute('href', '/sales/receivables-aging');
    const aged = messages.receivablesAging;
    expect(
      within(aging)
        .getAllByRole('row')
        .map((row) => row.textContent),
    ).toEqual([
      // Beside each amount, its share of the whole.
      `${aged.current}1.000.000,0053%`,
      `${text.overdue}875.000,50`,
      `${aged.days1To30}500.000,0027%`,
      `${aged.days31To60}250.000,0013%`,
      `${aged.days61To90}0,00`,
      `${aged.over90}125.000,507%`,
      // Negative in parentheses, as the report it opens writes it.
      `${aged.creditLabel}(75.000,00)`,
    ]);
    for (const amount of within(aging).getAllByRole('link')) {
      expect(amount).toHaveAttribute('href', '/sales/receivables-aging');
    }
  });

  it('terbuka juga bagi pembaca Penerimaan Pelanggan, dan menyebut bila tidak ada piutang', async () => {
    server.use(signedInAs(holding('customer_payment.read')), serveAging(), noDocuments);

    renderApp('/');

    const aging = await section(text.aging);
    expect(await within(aging).findByText(text.noReceivables)).toBeInTheDocument();
    expect(within(aging).queryByRole('row')).not.toBeInTheDocument();
  });
});

function serveCertificates(count: number) {
  const aging = {
    count,
    total: '0',
    age_0_30: '0',
    age_31_60: '0',
    age_61_90: '0',
    age_over_90: '0',
  };
  return http.get('/api/v1/reports/unreceived-withholding-certificates', ({ request, response }) =>
    response(200).json({
      as_of: new URL(request.url).searchParams.get('as_of') ?? '',
      currency: idr,
      rows: [],
      totals: aging,
    }),
  );
}

describe('Beranda: Perlu ditindaklanjuti', () => {
  it('menghitung dokumen yang menunggu Posting per jenis dan membuka daftarnya yang disaring', async () => {
    server.use(
      signedInAs(holding('sales_invoice.read', 'cash_receipt.read', 'manual_journal.read')),
      serveWaiting({ '/api/v1/sales-invoices': 2, '/api/v1/manual-journals': 1284 }),
    );

    renderApp('/');

    const todo = await section(text.todo);
    const posting = await within(todo).findByRole('list', { name: text.awaitingPost });
    const invoices = await within(posting).findByRole('link', { name: /2.*Faktur Penjualan/ });
    expect(invoices).toHaveAttribute('href', '/sales/invoices?status=SUBMITTED');
    expect(within(posting).getByRole('link', { name: /1[.]284.*Jurnal Umum/ })).toHaveAttribute(
      'href',
      '/finance/manual-journals?status=SUBMITTED',
    );
    // Nothing waits there, so it is not written.
    expect(within(todo).queryByText('Kas Masuk')).not.toBeInTheDocument();
  });

  it('menghitung Faktur Penjualan tanpa Faktur Pajak dan Bukti Potong belum diterima', async () => {
    const asked: URLSearchParams[] = [];
    server.use(
      signedInAs(holding('sales_invoice.read', 'withholding_certificate.read')),
      http.get('/api/v1/sales-invoices', ({ request, response }) => {
        const query = new URL(request.url).searchParams;
        asked.push(query);
        const missing = query.get('tax_invoice_recorded') === 'false';
        return response(200).json({ items: [], total: missing ? 4 : 0 });
      }),
      serveCertificates(3),
    );

    renderApp('/');

    const todo = await section(text.todo);
    expect(
      await within(todo).findByRole('link', { name: new RegExp(`4.*${text.missingTaxInvoice}`) }),
    ).toHaveAttribute('href', '/sales/invoices?tax_invoice_recorded=missing');
    expect(
      await within(todo).findByRole('link', {
        name: new RegExp(`3.*${text.unreceivedCertificates}`),
      }),
    ).toHaveAttribute('href', '/sales/withholding-certificates#belum-diterima');
    expect(
      within(within(todo).getByRole('list', { name: text.tax })).getAllByRole('link'),
    ).toHaveLength(2);
    // Only the count is asked for.
    expect(asked.map((query) => query.get('page_size'))).toEqual(['1', '1']);
  });

  it('menghitung Uang Muka Pelanggan tanpa Faktur Pajak dan membuka daftarnya yang disaring', async () => {
    server.use(
      signedInAs(holding('customer_deposit.read')),
      http.get('/api/v1/customer-deposits', ({ request, response }) => {
        const missing = new URL(request.url).searchParams.get('tax_invoice_recorded') === 'false';
        return response(200).json({ items: [], total: missing ? 5 : 0 });
      }),
    );

    renderApp('/');

    const todo = await section(text.todo);
    expect(
      await within(todo).findByRole('link', {
        name: new RegExp(`5.*${text.missingDepositTaxInvoice}`),
      }),
    ).toHaveAttribute('href', '/sales/deposits?tax_invoice_recorded=missing');
  });

  it('menyebut bahwa tidak ada yang menunggu', async () => {
    server.use(
      signedInAs(holding('sales_invoice.read', 'withholding_certificate.read')),
      noDocuments,
      serveCertificates(0),
    );

    renderApp('/');

    const todo = await section(text.todo);
    expect(await within(todo).findByText(text.nothingToDo)).toBeInTheDocument();
    expect(within(todo).queryByRole('link')).not.toBeInTheDocument();
    // Nor a heading with nothing under it.
    expect(within(todo).queryByText(text.awaitingPost)).not.toBeInTheDocument();
    expect(within(todo).queryByText(text.tax)).not.toBeInTheDocument();
  });
});

/** The requests sent to the API, apart from the one for the User. */
function requestsSent() {
  const paths: string[] = [];
  server.events.on('request:start', ({ request }) => {
    const { pathname } = new URL(request.url);
    if (pathname !== '/api/v1/me') {
      paths.push(pathname);
    }
  });
  return paths;
}

describe('Beranda menurut izin', () => {
  it('tidak menampilkan bagian tanpa izin dan tidak memintanya ke server', async () => {
    const sent = requestsSent();
    server.use(signedInAs(holding('cash_receipt.read')), noDocuments);

    renderApp('/');

    expect(await within(await section(text.todo)).findByText(text.nothingToDo)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: text.cash })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: text.aging })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: text.payables })).not.toBeInTheDocument();
    expect(sent).toEqual(['/api/v1/cash-receipts']);
  });

  it('memberi User tanpa satu pun bagian tautan ke halaman yang boleh ia buka', async () => {
    const sent = requestsSent();
    server.use(signedInAs(holding('customer.read', 'account.read')));

    renderApp('/');

    const pages = await section(text.pages);
    expect(
      within(pages)
        .getAllByRole('link')
        .map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      [messages.nav.customers, '/sales/customers'],
      [messages.nav.chartOfAccounts, '/finance/accounts'],
      [messages.nav.health, '/settings/health'],
    ]);
    expect(sent).toEqual([]);
  });

  it('menawarkan Buat Faktur Penjualan hanya kepada yang boleh membuatnya', async () => {
    server.use(signedInAs(holding('sales_invoice.read', 'sales_invoice.create')), noDocuments);
    const { unmount } = renderApp('/');
    expect(
      await screen.findByRole('link', { name: messages.salesInvoices.create }),
    ).toHaveAttribute('href', '/sales/invoices/new');
    unmount();

    server.use(signedInAs(holding('sales_invoice.read')));
    renderApp('/');
    await section(text.todo);
    expect(
      screen.queryByRole('link', { name: messages.salesInvoices.create }),
    ).not.toBeInTheDocument();
  });
});

const serverError = () =>
  HttpResponse.json(
    { type: 'about:blank', title: 'Internal Server Error', status: 500, code: 'INTERNAL' },
    { status: 500 },
  );

describe('Beranda saat sebagian gagal dimuat', () => {
  it('menawarkan Coba lagi pada bagian yang gagal saja', async () => {
    let failing = true;
    server.use(
      signedInAs(holding('cash_account.read', 'financial_report.read')),
      serveCash([cashAccount({ code: '01', name: 'BCA Operasional', balance: '1000' })]),
      servePayables(),
      anyRequest.get('*/api/v1/reports/receivables-aging', () => {
        if (failing) {
          return serverError();
        }
        return HttpResponse.json({
          as_of: '2026-04-15',
          currency: idr,
          customers: [],
          totals: {
            buckets: agingAmounts('0', ['0', '0', '0', '0'], '0'),
            credit: '0',
            balance: '0',
          },
        });
      }),
    );
    const user = userEvent.setup();
    renderApp('/');

    const aging = await section(text.aging);
    expect(await within(aging).findByText(text.agingLoadFailed)).toBeInTheDocument();
    const cash = await section(text.cash);
    expect(await within(cash).findByText('BCA Operasional')).toBeInTheDocument();
    expect(within(cash).queryByRole('button', { name: messages.retry })).not.toBeInTheDocument();

    failing = false;
    await user.click(within(aging).getByRole('button', { name: messages.retry }));

    expect(await within(aging).findByText(text.noReceivables)).toBeInTheDocument();
    expect(within(aging).queryByText(text.agingLoadFailed)).not.toBeInTheDocument();
  });

  it('tetap menulis pekerjaan yang terhitung, dan memuat ulang yang gagal saja', async () => {
    let failing = true;
    const asked: string[] = [];
    server.use(
      signedInAs(holding('cash_receipt.read', 'cash_transfer.read')),
      anyRequest.get('*/api/v1/cash-receipts', () => {
        asked.push('receipts');
        return HttpResponse.json({ items: [], total: 2, currency: idr });
      }),
      anyRequest.get('*/api/v1/cash-transfers', () => {
        asked.push('transfers');
        return failing ? serverError() : HttpResponse.json({ items: [], total: 5, currency: idr });
      }),
    );
    const user = userEvent.setup();
    renderApp('/');

    const todo = await section(text.todo);
    const failure = text.todoLoadFailed(text.waitingPost('Transfer Kas/Bank'));
    expect(await within(todo).findByText(failure)).toBeInTheDocument();
    expect(await within(todo).findByText('Kas Masuk')).toBeInTheDocument();
    expect(within(todo).queryByText(text.nothingToDo)).not.toBeInTheDocument();

    failing = false;
    asked.length = 0;
    await user.click(within(todo).getByRole('button', { name: messages.retry }));

    expect(await within(todo).findByText('Transfer Kas/Bank')).toBeInTheDocument();
    expect(within(todo).queryByRole('alert')).not.toBeInTheDocument();
    expect(asked).toEqual(['transfers']);
  });
});

describe('Beranda setelah Posting dan Void', () => {
  it('memperbarui saldo dan jumlah yang menunggu', async () => {
    let status: 'SUBMITTED' | 'POSTED' | 'VOIDED' = 'SUBMITTED';
    const balances = { SUBMITTED: '1000000', POSTED: '1200000', VOIDED: '1000000' };
    server.use(
      signedInAs(admin),
      anyRequest.get('*/api/v1/cash-accounts', () =>
        HttpResponse.json({
          items: [cashAccount({ code: '01', name: 'BCA', balance: balances[status] })],
          total: 1,
          currency: idr,
        }),
      ),
      serveAging(),
      servePayables(),
      serveCertificates(0),
      anyRequest.get('*/api/v1/cash-receipts', () =>
        HttpResponse.json({ items: [], total: status === 'SUBMITTED' ? 1 : 0, currency: idr }),
      ),
      noDocuments,
      http.get('/api/v1/cash-receipts/{cashReceiptId}', ({ response }) =>
        response(200).json(
          status === 'SUBMITTED'
            ? cashReceipt.submitted()
            : status === 'POSTED'
              ? cashReceipt.posted()
              : cashReceipt.voided(),
        ),
      ),
      http.post('/api/v1/cash-receipts/{cashReceiptId}/post', ({ response }) => {
        status = 'POSTED';
        return response(200).json(cashReceipt.posted());
      }),
      http.post('/api/v1/cash-receipts/{cashReceiptId}/void', ({ response }) => {
        status = 'VOIDED';
        return response(200).json(cashReceipt.voided());
      }),
    );
    const user = userEvent.setup();
    // Data stays fresh for good, so only an invalidation can change what Beranda shows.
    const { router } = renderApp('/', { staleTime: Infinity });
    const id = cashReceipt.submitted().id;
    const home = () => router.navigate({ to: '/' });
    const receipt = () =>
      router.navigate({ to: '/cash-bank/receipts/$cashReceiptId', params: { cashReceiptId: id } });
    const shows = async (balance: string, waiting: boolean) => {
      const cash = await section(text.cash);
      await within(cash).findByRole('link', { name: balance });
      const todo = await section(text.todo);
      if (waiting) {
        await within(todo).findByText('Kas Masuk');
      } else {
        await within(todo).findByText(text.nothingToDo);
      }
    };

    await shows('1.000.000,00', true);
    await act(receipt);
    await confirmPosting(user);
    await screen.findByRole('heading', { name: /BKM\/BCA\/2026\/12\/0001/ });
    await act(home);
    await shows('1.200.000,00', false);

    await act(receipt);
    await chooseAction(user, messages.sourceDocument('Kas Masuk').void);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah input');
    await user.click(
      within(dialog).getByRole('button', {
        name: messages.sourceDocument('Kas Masuk').confirmVoid,
      }),
    );
    await waitFor(() => {
      expect(status).toBe('VOIDED');
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await act(home);
    await shows('1.000.000,00', false);
  });
});
