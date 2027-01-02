import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import type {
  FiscalPeriod,
  FiscalPeriodCloseWarning,
  FiscalYear,
  FiscalYearPage,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import {
  admin,
  fiscalPeriodReader,
  permissionDenied,
  signedInAs,
  warehouseStaff,
  without,
} from '../test/auth';
import { approveByKeyboard, askByKeyboard } from '../test/confirm';
import { deferred } from '../test/deferred';
import { expectFocusedMessage } from '../test/focus';
import { menuEntry, pagesWithoutData } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { answer, expectNoQuestion, leave, unsavedQuestion } from '../test/unsavedChanges';

const text = messages.fiscalPeriods;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** A calendar Fiscal Year whose first `closed` periods are CLOSED, with its Jurnal Penutup. */
function calendarYear(
  year: number,
  closed: number,
  closingEntryNumbers: string[] = [],
): FiscalYear {
  const periods: FiscalPeriod[] = Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const isClosed = i < closed;
    return {
      id: `0190f1d2-0000-7000-8000-${String(year)}${pad(month)}000000`,
      start_date: `${String(year)}-${pad(month)}-01`,
      end_date: `${String(year)}-${pad(month)}-${pad(lastDay)}`,
      status: isClosed ? 'CLOSED' : 'OPEN',
      version: isClosed ? 2 : 1,
      ...(isClosed
        ? {
            closed_at: `${String(year)}-${pad(month)}-28T03:00:00Z`,
            closed_by: { id: admin.id, email: admin.email, name: admin.name },
          }
        : {}),
    };
  });
  return {
    id: `0190f1d2-0000-7000-8000-${String(year)}00000000`,
    name: `TF ${String(year)}`,
    start_date: `${String(year)}-01-01`,
    end_date: `${String(year)}-12-31`,
    periods,
    closing_entry_numbers: closingEntryNumbers,
  };
}

/** The period of `year` in its `month` (1-12), failing the test if there is none. */
function periodIn(year: FiscalYear, month: number): FiscalPeriod {
  const period = year.periods[month - 1];
  if (period === undefined) {
    throw new Error(`no period ${String(month)} in ${year.name}`);
  }
  return period;
}

// December was reopened, posted to and closed again.
const tf2025 = calendarYear(2025, 12, ['JP/2025/01', 'JP/2025/02']);
const tf2026 = calendarYear(2026, 2);

/** TF 2026 and TF 2025 on one page: January 2025 to February 2026 are closed. */
const bothYears: FiscalYearPage = {
  items: [tf2026, tf2025],
  total: 2,
  closable_period_id: periodIn(tf2026, 3).id,
  reopenable_period_id: periodIn(tf2026, 2).id,
  next_start_year: 2027,
};

/** Whether the page asks: the bar asks for the open period on its own, without a page. */
const isPaged = (request: Request) => new URL(request.url).searchParams.has('page');

/** Serves a list and records the query string of every request of the page. */
function serveYears(page: FiscalYearPage) {
  const queries: URLSearchParams[] = [];
  const handler = http.get('/api/v1/fiscal-years', ({ request, response }) => {
    if (isPaged(request)) {
      queries.push(new URL(request.url).searchParams);
    }
    return response(200).json(page);
  });
  return { handler, queries };
}

const serveWarnings = (...warnings: FiscalPeriodCloseWarning[]) =>
  http.get('/api/v1/fiscal-periods/{fiscalPeriodId}/close-warnings', ({ response }) =>
    response(200).json({ warnings }),
  );

// The page asks ahead what closing would warn of; a test that cares says its own.
beforeEach(() => {
  server.use(serveWarnings());
});

async function openFiscalYearsAs(me = admin, path = '/finance/fiscal-years', page = bothYears) {
  const list = serveYears(page);
  server.use(signedInAs(me), list.handler);
  const user = userEvent.setup();
  const { router } = renderApp(path);
  // The title shows at once; the Tahun Fiskal once they have loaded.
  const [newest] = page.items;
  await (newest === undefined
    ? screen.findByText(text.empty)
    : screen.findByRole('heading', { level: 2, name: newest.name }));
  return { user, queries: list.queries, router };
}

function row(period: string): HTMLElement {
  const tr = screen.getByText(period, { selector: 'td' }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${period}`);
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

const outOfOrder = {
  type: 'about:blank',
  title: 'Conflict',
  status: 409,
  code: 'FISCAL_PERIOD_OUT_OF_ORDER',
} as const;

describe('Tahun Fiskal & Periode Fiskal', () => {
  it('menampilkan Tahun Fiskal terbaru lebih dulu dengan status dan riwayat tiap Periode Fiskal', async () => {
    const { queries } = await openFiscalYearsAs();

    expect(await menuEntry(messages.nav.finance, messages.nav.fiscalYears)).toBeInTheDocument();
    const years = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(years).toEqual(['TF 2026', 'TF 2025']);
    expect(within(row('Januari 2026')).getByText(text.closed)).toBeInTheDocument();
    expect(
      within(row('Januari 2026')).getByText(new RegExp(`oleh ${admin.name}`)),
    ).toBeInTheDocument();
    expect(within(row('Maret 2026')).getByText(text.open)).toBeInTheDocument();
    expect(lastQuery(queries)).toEqual({ page: '1', page_size: '10' });
  });

  it('menaruh tahun dengan periode terbuka paling awal di atas, dan yang sudah tertutup di bawah', async () => {
    const years = [
      calendarYear(2028, 0),
      calendarYear(2027, 0),
      tf2026,
      tf2025,
      calendarYear(2024, 12),
    ];
    await openFiscalYearsAs(admin, '/finance/fiscal-years', {
      ...bothYears,
      items: years,
      total: years.length,
    });

    const shown = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(shown).toEqual(['TF 2026', 'TF 2027', 'TF 2028', 'TF 2025', 'TF 2024']);
  });

  it('tetap berjudul saat gagal dimuat, dan Coba lagi memuat Tahun Fiskalnya', async () => {
    let requests = 0;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/fiscal-years', ({ request, response }) => {
        if (!isPaged(request)) {
          return response(200).json(bothYears);
        }
        requests += 1;
        return requests === 1
          ? response.untyped(new Response(null, { status: 500 }))
          : response(200).json(bothYears);
      }),
    );
    renderApp('/finance/fiscal-years');
    const user = userEvent.setup();

    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: text.title })).toBeInTheDocument();
    expect(screen.queryByText(text.empty)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: messages.retry }));
    expect(await screen.findByRole('heading', { level: 2, name: 'TF 2026' })).toBeInTheDocument();
    expect(screen.queryByText(text.loadFailed)).not.toBeInTheDocument();
  });

  it('tidak tampil bagi User tanpa fiscal_period.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/finance/fiscal-years');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(await menuEntry(messages.nav.finance, messages.nav.fiscalYears)).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol buat, tutup, dan buka kembali kepada pemegang Permission-nya', async () => {
    await openFiscalYearsAs(fiscalPeriodReader);

    expect(within(row('Maret 2026')).getByText(text.open)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.create })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.close })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.reopen })).not.toBeInTheDocument();
  });

  it('menawarkan tutup hanya untuk periode Terbuka paling awal dan buka kembali hanya untuk yang terakhir ditutup', async () => {
    await openFiscalYearsAs();

    expect(screen.getAllByRole('button', { name: text.close })).toHaveLength(1);
    expect(within(row('Maret 2026')).getByRole('button', { name: text.close })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: text.reopen })).toHaveLength(1);
    expect(
      within(row('Februari 2026')).getByRole('button', { name: text.reopen }),
    ).toBeInTheDocument();
  });

  it('menutup periode dengan version-nya setelah dikonfirmasi, lalu memuat ulang daftar', async () => {
    let sent: unknown;
    const march = periodIn(tf2026, 3);
    server.use(
      http.post(
        '/api/v1/fiscal-periods/{fiscalPeriodId}/close',
        async ({ params, request, response }) => {
          sent = { id: params.fiscalPeriodId, body: await request.json() };
          return response(200).json({ ...march, status: 'CLOSED', version: 2 });
        },
      ),
    );
    const { user, queries } = await openFiscalYearsAs();
    const before = queries.length;

    await user.click(within(row('Maret 2026')).getByRole('button', { name: text.close }));
    await user.click(await screen.findByRole('button', { name: text.confirmClose }));

    expect(await screen.findByText(text.closedDone('Maret 2026'))).toBeInTheDocument();
    expect(sent).toEqual({ id: march.id, body: { version: 1 } });
    await waitFor(() => {
      expect(queries.length).toBeGreaterThan(before);
    });
  });

  it('menjelaskan penutupan yang ditolak karena Izinnya dicabut', async () => {
    server.use(
      http.post('/api/v1/fiscal-periods/{fiscalPeriodId}/close', ({ response }) =>
        response.untyped(Response.json(permissionDenied, { status: 403 })),
      ),
    );
    const { user } = await openFiscalYearsAs();

    await user.click(within(row('Maret 2026')).getByRole('button', { name: text.close }));
    await user.click(await screen.findByRole('button', { name: text.confirmClose }));

    await expectFocusedMessage(messages.noPermission);
    expect(screen.queryByText(text.changeFailed)).not.toBeInTheDocument();
  });

  it('membuka kembali periode terakhir yang ditutup dengan version-nya', async () => {
    let sent: unknown;
    const february = periodIn(tf2026, 2);
    server.use(
      http.post(
        '/api/v1/fiscal-periods/{fiscalPeriodId}/reopen',
        async ({ params, request, response }) => {
          sent = { id: params.fiscalPeriodId, body: await request.json() };
          return response(200).json({ ...february, status: 'OPEN', version: 3 });
        },
      ),
    );
    const { user } = await openFiscalYearsAs();

    await user.click(within(row('Februari 2026')).getByRole('button', { name: text.reopen }));
    await user.click(await screen.findByRole('button', { name: text.confirmReopen }));

    expect(await screen.findByText(text.reopenedDone('Februari 2026'))).toBeInTheDocument();
    expect(sent).toEqual({ id: february.id, body: { version: 2 } });
  });

  it.each([
    {
      change: 'close',
      button: text.close,
      month: 3,
      period: 'Maret 2026',
      done: text.closedDone('Maret 2026'),
    },
    {
      change: 'reopen',
      button: text.reopen,
      month: 2,
      period: 'Februari 2026',
      done: text.reopenedDone('Februari 2026'),
    },
  ] as const)(
    'menjalankan $change hanya dengan papan ketik, dan fokus pindah ke pesan berhasilnya',
    async ({ change, button, month, period, done }) => {
      let sent = 0;
      server.use(
        http.post(`/api/v1/fiscal-periods/{fiscalPeriodId}/${change}`, ({ response }) => {
          sent += 1;
          return response(200).json(periodIn(tf2026, month));
        }),
      );
      const { user } = await openFiscalYearsAs();
      const trigger = within(row(period)).getByRole('button', { name: button });

      for (const cancel of ['{Enter}', '{Escape}']) {
        await askByKeyboard(user, trigger);
        await user.keyboard(cancel);
        await waitFor(() => {
          expect(trigger).toHaveFocus();
        });
      }
      expect(sent).toBe(0);

      await askByKeyboard(user, trigger);
      await approveByKeyboard(user);

      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent(done);
        expect(screen.getByRole('status')).toHaveFocus();
      });
      expect(sent).toBe(1);
    },
  );

  it.each([
    { change: 'close', button: text.close, period: 'Maret 2026', shown: text.closeOutOfOrder },
    {
      change: 'reopen',
      button: text.reopen,
      period: 'Februari 2026',
      shown: text.reopenOutOfOrder,
    },
  ] as const)(
    'memindahkan fokus ke pesan gagal sesudah $change ditolak, juga saat ditolak lagi',
    async ({ change, button, period, shown }) => {
      server.use(
        http.post(`/api/v1/fiscal-periods/{fiscalPeriodId}/${change}`, ({ response }) =>
          response(409).json(outOfOrder),
        ),
      );
      const { user } = await openFiscalYearsAs();
      const trigger = () =>
        within(row(period)).getByRole('button', { name: (name) => name.endsWith(button) });

      for (let attempt = 0; attempt < 2; attempt++) {
        await askByKeyboard(user, trigger());
        await approveByKeyboard(user);
        await expectFocusedMessage(shown);
      }
    },
  );

  it('tidak merebut fokus dari yang dituju User selagi penutupannya berjalan', async () => {
    const answered = deferred();
    server.use(
      http.post('/api/v1/fiscal-periods/{fiscalPeriodId}/close', async ({ response }) => {
        await answered.promise;
        return response(409).json(outOfOrder);
      }),
    );
    const { user } = await openFiscalYearsAs();
    await askByKeyboard(user, within(row('Maret 2026')).getByRole('button', { name: text.close }));
    await approveByKeyboard(user);

    const elsewhere = screen.getByRole('button', { name: text.create });
    elsewhere.focus();
    answered.resolve();

    expect(await screen.findByText(text.closeOutOfOrder)).toBeInTheDocument();
    expect(elsewhere).toHaveFocus();
  });

  it('menolak menutup Periode Fiskal yang masih memuat dokumen Diajukan, menyebut jumlah per jenis, dan menautkan daftarnya', async () => {
    server.use(
      http.post('/api/v1/fiscal-periods/{fiscalPeriodId}/close', ({ response }) =>
        response(409).json({
          ...outOfOrder,
          code: 'FISCAL_PERIOD_HAS_PENDING_DOCUMENTS',
          detail:
            'Periode Fiskal masih memuat 2 Jurnal Umum dan 1 Faktur Penjualan berstatus Diajukan',
          pending_documents: [
            { document_type: 'MANUAL_JOURNAL', count: 2 },
            { document_type: 'SALES_INVOICE', count: 1 },
          ],
        }),
      ),
    );
    const { user } = await openFiscalYearsAs();

    await user.click(within(row('Maret 2026')).getByRole('button', { name: text.close }));
    await user.click(await screen.findByRole('button', { name: text.confirmClose }));

    expect(await screen.findByText(text.closePending('Maret 2026'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '2 Jurnal Umum' })).toHaveAttribute(
      'href',
      '/finance/manual-journals?status=SUBMITTED&date_from=2026-03-01&date_to=2026-03-31',
    );
    expect(screen.getByRole('link', { name: '1 Faktur Penjualan' })).toHaveAttribute(
      'href',
      '/sales/invoices?status=SUBMITTED&invoice_date_from=2026-03-01&invoice_date_to=2026-03-31',
    );
    expect(within(row('Maret 2026')).getByText(text.open)).toBeInTheDocument();
  });

  it('menghitung dokumen Diajukan tanpa menautkan daftar yang tidak boleh dibaca', async () => {
    server.use(
      http.post('/api/v1/fiscal-periods/{fiscalPeriodId}/close', ({ response }) =>
        response(409).json({
          ...outOfOrder,
          code: 'FISCAL_PERIOD_HAS_PENDING_DOCUMENTS',
          pending_documents: [
            { document_type: 'MANUAL_JOURNAL', count: 2 },
            { document_type: 'SALES_INVOICE', count: 1 },
          ],
        }),
      ),
    );
    const { user } = await openFiscalYearsAs(without(admin, 'manual_journal.read'));

    await user.click(within(row('Maret 2026')).getByRole('button', { name: text.close }));
    await user.click(await screen.findByRole('button', { name: text.confirmClose }));

    expect(await screen.findByText(text.closePending('Maret 2026'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '1 Faktur Penjualan' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '2 Jurnal Umum' })).not.toBeInTheDocument();
    expect(screen.getByText('2 Jurnal Umum')).toBeInTheDocument();
  });

  it('menyebut Saldo Awal Piutang Diajukan yang menahan penutupan dan menautkan daftarnya', async () => {
    server.use(
      http.post('/api/v1/fiscal-periods/{fiscalPeriodId}/close', ({ response }) =>
        response(409).json({
          ...outOfOrder,
          code: 'FISCAL_PERIOD_HAS_PENDING_DOCUMENTS',
          pending_documents: [{ document_type: 'OPENING_RECEIVABLE', count: 1 }],
        }),
      ),
    );
    const { user } = await openFiscalYearsAs();

    await user.click(within(row('Maret 2026')).getByRole('button', { name: text.close }));
    await user.click(await screen.findByRole('button', { name: text.confirmClose }));

    expect(await screen.findByText(text.closePending('Maret 2026'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '1 Saldo Awal Piutang' })).toHaveAttribute(
      'href',
      '/sales/opening-receivables?status=SUBMITTED&date_from=2026-03-01&date_to=2026-03-31',
    );
  });

  it('menyebut Kas Keluar Diajukan yang menahan penutupan dan menautkan daftarnya', async () => {
    server.use(
      http.post('/api/v1/fiscal-periods/{fiscalPeriodId}/close', ({ response }) =>
        response(409).json({
          ...outOfOrder,
          code: 'FISCAL_PERIOD_HAS_PENDING_DOCUMENTS',
          pending_documents: [{ document_type: 'CASH_DISBURSEMENT', count: 2 }],
        }),
      ),
    );
    const { user } = await openFiscalYearsAs();

    await user.click(within(row('Maret 2026')).getByRole('button', { name: text.close }));
    await user.click(await screen.findByRole('button', { name: text.confirmClose }));

    expect(await screen.findByText(text.closePending('Maret 2026'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '2 Kas Keluar' })).toHaveAttribute(
      'href',
      '/cash-bank/disbursements?status=SUBMITTED&date_from=2026-03-01&date_to=2026-03-31',
    );
  });

  it('hanya menautkan daftar jenis dokumen yang menahan penutupan', async () => {
    server.use(
      http.post('/api/v1/fiscal-periods/{fiscalPeriodId}/close', ({ response }) =>
        response(409).json({
          ...outOfOrder,
          code: 'FISCAL_PERIOD_HAS_PENDING_DOCUMENTS',
          pending_documents: [{ document_type: 'SALES_INVOICE', count: 3 }],
        }),
      ),
    );
    const { user } = await openFiscalYearsAs();

    await user.click(within(row('Maret 2026')).getByRole('button', { name: text.close }));
    await user.click(await screen.findByRole('button', { name: text.confirmClose }));

    expect(await screen.findByText(text.closePending('Maret 2026'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '3 Faktur Penjualan' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Jurnal Umum/ })).not.toBeInTheDocument();
  });

  it('menampilkan nomor Jurnal Penutup milik tiap Tahun Fiskal', async () => {
    await openFiscalYearsAs();

    expect(screen.getByText(text.closingEntries(['JP/2025/01', 'JP/2025/02']))).toBeInTheDocument();
    expect(screen.getAllByText(/^Jurnal Penutup/)).toHaveLength(1);
  });

  it('menampilkan nomor Jurnal Penutup yang terbentuk setelah periode terakhir ditutup', async () => {
    const open = calendarYear(2026, 11);
    const december = periodIn(open, 12);
    let closed = false;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/fiscal-years', ({ response }) =>
        response(200).json({
          items: [closed ? calendarYear(2026, 12, ['JP/2026/01']) : open],
          total: 1,
          ...(closed ? {} : { closable_period_id: december.id }),
          reopenable_period_id: december.id,
          next_start_year: 2027,
        }),
      ),
      http.post('/api/v1/fiscal-periods/{fiscalPeriodId}/close', ({ response }) => {
        closed = true;
        return response(200).json({ ...december, status: 'CLOSED', version: 2 });
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/fiscal-years');
    await screen.findByRole('heading', { level: 2, name: 'TF 2026' });
    expect(screen.queryByText(/^Jurnal Penutup/)).not.toBeInTheDocument();

    await user.click(within(row('Desember 2026')).getByRole('button', { name: text.close }));
    await user.click(await screen.findByRole('button', { name: text.confirmClose }));

    expect(await screen.findByText(text.closingEntries(['JP/2026/01']))).toBeInTheDocument();
  });

  it('menolak menutup periode terakhir selama Laba Ditahan belum dipetakan dan menautkan Pemetaan Akun', async () => {
    server.use(
      http.post('/api/v1/fiscal-periods/{fiscalPeriodId}/close', ({ response }) =>
        response(409).json({
          ...outOfOrder,
          code: 'ACCOUNT_MAPPING_MISSING',
          detail: 'Pemetaan Akun RETAINED_EARNINGS belum ditunjuk',
        }),
      ),
    );
    const { user } = await openFiscalYearsAs();

    await user.click(within(row('Maret 2026')).getByRole('button', { name: text.close }));
    await user.click(await screen.findByRole('button', { name: text.confirmClose }));

    expect(await screen.findByText(text.closeRetainedEarningsUnmapped)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: messages.reports.accountMappingsLink }),
    ).toHaveAttribute('href', '/finance/account-mappings');
    expect(within(row('Maret 2026')).getByText(text.open)).toBeInTheDocument();
  });

  it('menjelaskan penolakan urutan tutup dan konflik version dari server', async () => {
    server.use(
      http.post('/api/v1/fiscal-periods/{fiscalPeriodId}/close', ({ response }) =>
        response(409).json(outOfOrder),
      ),
      http.post('/api/v1/fiscal-periods/{fiscalPeriodId}/reopen', ({ response }) =>
        response(409).json({ ...outOfOrder, code: 'VERSION_CONFLICT' }),
      ),
    );
    const { user } = await openFiscalYearsAs();

    await user.click(within(row('Maret 2026')).getByRole('button', { name: text.close }));
    await user.click(await screen.findByRole('button', { name: text.confirmClose }));
    expect(await screen.findByText(text.closeOutOfOrder)).toBeInTheDocument();

    await user.click(within(row('Februari 2026')).getByRole('button', { name: text.reopen }));
    await user.click(await screen.findByRole('button', { name: text.confirmReopen }));
    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
  });

  it('mengikuti server untuk periode yang dapat diubah dan tahun mulai berikutnya, di halaman mana pun', async () => {
    // Page 2 holds only TF 2025, all closed; what may change and the newest year are on page 1.
    await openFiscalYearsAs(admin, '/finance/fiscal-years?page=2', {
      ...bothYears,
      items: [tf2025],
      total: 11,
    });

    expect(screen.queryByRole('button', { name: text.close })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.reopen })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: text.create }));
    const dialog = await screen.findByRole('dialog', { name: text.createTitle });
    expect(within(dialog).getByLabelText(text.startYearLabel)).toHaveValue('2027');
    expect(within(dialog).getByLabelText(text.startYearLabel)).toBeRequired();
  });

  async function openCreateDialog() {
    server.use(pagesWithoutData);
    const app = await openFiscalYearsAs();
    await app.user.click(screen.getByRole('button', { name: text.create }));
    const dialog = await screen.findByRole('dialog', { name: text.createTitle });
    return { ...app, dialog };
  }

  it('bertanya sebelum tahun yang diubah hilang, saat ditutup dan saat halaman ditinggalkan', async () => {
    const { user, router, dialog } = await openCreateDialog();
    const year = () => within(dialog).getByLabelText(text.startYearLabel);
    await user.clear(year());
    await user.type(year(), '2030');

    await user.click(within(dialog).getByRole('button', { name: text.cancel }));
    await answer(user, 'stay');
    expect(year()).toHaveValue('2030');
    leave(router, '/sales/customers');
    await answer(user, 'stay');
    expect(year()).toHaveValue('2030');
    expect(window.location.pathname).toBe('/finance/fiscal-years');

    leave(router, '/sales/customers');
    await answer(user, 'discard');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
  });

  it('langsung menutup dialog Tahun Fiskal yang tahunnya belum diubah', async () => {
    const { user, dialog } = await openCreateDialog();
    await user.click(within(dialog).getByLabelText(text.startYearLabel));
    await user.tab();

    await user.click(within(dialog).getByRole('button', { name: text.cancel }));

    expectNoQuestion();
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
    });
  });

  it('tidak bertanya sesudah Tahun Fiskal dibuat, juga bila perpindahan sempat ditahan', async () => {
    const held = deferred();
    server.use(
      http.post('/api/v1/fiscal-years', async ({ response }) => {
        await held.promise;
        return response(201).json(calendarYear(2030, 0));
      }),
    );
    const { user, router, dialog } = await openCreateDialog();
    await user.clear(within(dialog).getByLabelText(text.startYearLabel));
    await user.type(within(dialog).getByLabelText(text.startYearLabel), '2030');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));
    leave(router, '/sales/customers');
    await unsavedQuestion();

    held.resolve();

    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/customers');
    });
    await waitFor(expectNoQuestion);
  });

  it('membuat Tahun Fiskal yang menyambung tahun terakhir', async () => {
    let sent: unknown;
    server.use(
      http.post('/api/v1/fiscal-years', async ({ request, response }) => {
        sent = await request.json();
        return response(201).json(calendarYear(2027, 0));
      }),
    );
    const { user } = await openFiscalYearsAs();

    await user.click(screen.getByRole('button', { name: text.create }));
    const dialog = await screen.findByRole('dialog', { name: text.createTitle });
    expect(within(dialog).getByLabelText(text.startYearLabel)).toHaveValue('2027');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    // The dialog is gone with its button: the message takes the focus.
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(text.created('TF 2027'));
      expect(screen.getByRole('status')).toHaveFocus();
    });
    expect(sent).toEqual({ start_year: 2027 });
  });

  it('menampilkan penolakan tahun mulai dari server di field-nya dan memfokuskannya', async () => {
    server.use(
      http.post('/api/v1/fiscal-years', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ field: 'start_year', message: 'harus 2027 agar menyambung TF 2026' }],
        }),
      ),
    );
    const { user } = await openFiscalYearsAs();

    await user.click(screen.getByRole('button', { name: text.create }));
    const dialog = await screen.findByRole('dialog', { name: text.createTitle });
    const startYear = within(dialog).getByLabelText(text.startYearLabel);
    await user.clear(startYear);
    await user.type(startYear, '2030');
    await user.click(within(dialog).getByRole('button', { name: text.submit }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText(text.startYearLabel)).toHaveAccessibleDescription(
        'Harus 2027 agar menyambung TF 2026',
      );
    });
    expect(within(dialog).getByLabelText(text.startYearLabel)).toHaveFocus();
  });

  it('menyimpan halaman di URL', async () => {
    const { user, queries } = await openFiscalYearsAs(admin, '/finance/fiscal-years', {
      items: [tf2026],
      total: 25,
    });

    await user.click(within(screen.getByTitle('2')).getByRole('button'));
    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({ page: '2', page_size: '10' });
    });
    expect(new URLSearchParams(window.location.search).get('page')).toBe('2');
  });

  it('membuka halaman dari URL', async () => {
    const opened = await openFiscalYearsAs(admin, '/finance/fiscal-years?page=3', {
      items: [tf2026],
      total: 25,
    });
    expect(lastQuery(opened.queries)).toEqual({ page: '3', page_size: '10' });
  });

  it('halaman tidak valid di URL jatuh ke halaman 1', async () => {
    const { queries } = await openFiscalYearsAs(admin, '/finance/fiscal-years?page=abc');
    expect(lastQuery(queries)).toEqual({ page: '1', page_size: '10' });
  });
});

describe('Peringatan saat menutup Periode Fiskal', () => {
  const ask = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(within(row('Maret 2026')).getByRole('button', { name: text.close }));
    return screen.findByRole('dialog', { name: text.closeConfirm('Maret 2026') });
  };

  const warned: FiscalPeriodCloseWarning[] = [
    { kind: 'SUBMITTED_DOCUMENTS', document_type: 'MANUAL_JOURNAL', count: 1 },
    { kind: 'DRAFT_DOCUMENTS', document_type: 'SALES_INVOICE', count: 2 },
    { kind: 'DRAFT_DOCUMENTS', document_type: 'AP_BILL', count: 3 },
    { kind: 'MISSING_TAX_INVOICES', document_type: 'SALES_INVOICE', count: 4 },
    { kind: 'MISSING_TAX_INVOICES', document_type: 'CUSTOMER_DEPOSIT', count: 5 },
    { kind: 'UNREVERSED_JOURNALS', count: 6 },
  ];
  const march = 'date_from=2026-03-01&date_to=2026-03-31';
  const invoiced = 'invoice_date_from=2026-03-01&invoice_date_to=2026-03-31';

  it('menyebut setiap hitungan dengan tautan ke daftarnya yang tersaring', async () => {
    server.use(serveWarnings(...warned));
    const { user } = await openFiscalYearsAs();

    const dialog = await ask(user);

    const links = await within(dialog).findAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      [
        text.submittedCounted(1, 'Jurnal Umum'),
        `/finance/manual-journals?status=SUBMITTED&${march}`,
      ],
      [text.draftCounted(2, 'Faktur Penjualan'), `/sales/invoices?status=DRAFT&${invoiced}`],
      [
        text.draftCounted(3, 'Tagihan Vendor'),
        '/purchasing/bills?status=DRAFT&posting_date_from=2026-03-01&posting_date_to=2026-03-31',
      ],
      [
        text.taxInvoiceCounted(4, 'Faktur Penjualan'),
        `/sales/invoices?${invoiced}&tax_invoice_recorded=missing`,
      ],
      [
        text.taxInvoiceCounted(5, 'Uang Muka Pelanggan'),
        `/sales/deposits?${invoiced}&tax_invoice_recorded=missing`,
      ],
      [
        text.unreversed(6, '1 Mar 2026'),
        '/finance/manual-journals?queue=UNREVERSED&date_to=2026-02-28',
      ],
    ]);
  });

  it('memisahkan yang menahan penutupan dari yang hanya perlu diperiksa', async () => {
    server.use(serveWarnings(...warned));
    const { user } = await openFiscalYearsAs();

    const dialog = await ask(user);

    const holds = await within(dialog).findByRole('list', { name: text.holdsClose });
    expect(within(holds).getAllByRole('listitem')).toHaveLength(1);
    const check = within(dialog).getByRole('list', { name: text.checkFirst });
    expect(within(check).getAllByRole('listitem')).toHaveLength(5);
  });

  it('tidak menyebut yang menahan bila tidak ada yang Diajukan, dan tetap bisa ditutup', async () => {
    let closed = false;
    server.use(
      serveWarnings({ kind: 'DRAFT_DOCUMENTS', document_type: 'CASH_RECEIPT', count: 1 }),
      http.post('/api/v1/fiscal-periods/{fiscalPeriodId}/close', ({ response }) => {
        closed = true;
        return response(200).json({ ...periodIn(tf2026, 3), status: 'CLOSED', version: 2 });
      }),
    );
    const { user } = await openFiscalYearsAs();

    const dialog = await ask(user);
    expect(
      await within(dialog).findByRole('link', { name: text.draftCounted(1, 'Kas Masuk') }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(text.holdsClose)).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: text.confirmClose }));

    expect(await screen.findByText(text.closedDone('Maret 2026'))).toBeInTheDocument();
    expect(closed).toBe(true);
  });

  it('menyebut tanpa tautan daftar yang tidak boleh dibaca', async () => {
    server.use(serveWarnings(...warned));
    const { user } = await openFiscalYearsAs(
      without(admin, 'manual_journal.read', 'sales_invoice.read'),
    );

    const dialog = await ask(user);

    expect(await within(dialog).findByText(text.unreversed(6, '1 Mar 2026'))).toBeInTheDocument();
    expect(within(dialog).getByText(text.draftCounted(2, 'Faktur Penjualan'))).toBeInTheDocument();
    expect(
      within(dialog)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      text.draftCounted(3, 'Tagihan Vendor'),
      text.taxInvoiceCounted(5, 'Uang Muka Pelanggan'),
    ]);
  });

  it('sudah lengkap saat dialognya dibuka, sehingga tombolnya tidak bergeser', async () => {
    let asked = 0;
    const answered = deferred();
    server.use(
      http.get('/api/v1/fiscal-periods/{fiscalPeriodId}/close-warnings', async ({ response }) => {
        asked += 1;
        // The question asks again, and holds what the page already had meanwhile.
        if (asked > 1) {
          await answered.promise;
        }
        return response(200).json({ warnings: [{ kind: 'UNREVERSED_JOURNALS', count: 2 }] });
      }),
    );
    const { user } = await openFiscalYearsAs();
    await waitFor(() => {
      expect(asked).toBe(1);
    });

    const dialog = await ask(user);

    expect(within(dialog).getByText(text.unreversed(2, '1 Mar 2026'))).toBeInTheDocument();
    await waitFor(() => {
      expect(asked).toBe(2);
    });
    answered.resolve();
  });

  it('tidak memeriksa apa pun bagi yang tidak boleh menutup', async () => {
    let asked = 0;
    server.use(
      http.get('/api/v1/fiscal-periods/{fiscalPeriodId}/close-warnings', ({ response }) => {
        asked += 1;
        return response(200).json({ warnings: [] });
      }),
    );
    await openFiscalYearsAs(without(admin, 'fiscal_period.update'));

    expect(screen.queryByRole('button', { name: text.close })).not.toBeInTheDocument();
    expect(asked).toBe(0);
  });

  it('menyebut bila tidak ada yang perlu diperiksa', async () => {
    server.use(serveWarnings());
    const { user } = await openFiscalYearsAs();

    const dialog = await ask(user);

    expect(await within(dialog).findByText(text.nothingToCheck)).toBeInTheDocument();
  });

  it('mengatakan bila gagal diperiksa, dan penutupan tetap bisa dilakukan', async () => {
    server.use(
      http.get('/api/v1/fiscal-periods/{fiscalPeriodId}/close-warnings', ({ response }) =>
        response.untyped(new Response(null, { status: 500 })),
      ),
      http.post('/api/v1/fiscal-periods/{fiscalPeriodId}/close', ({ response }) =>
        response(200).json({ ...periodIn(tf2026, 3), status: 'CLOSED', version: 2 }),
      ),
    );
    const { user } = await openFiscalYearsAs();

    const dialog = await ask(user);
    expect(await within(dialog).findByText(text.checkFailed)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: text.retry })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: text.confirmClose }));

    expect(await screen.findByText(text.closedDone('Maret 2026'))).toBeInTheDocument();
  });
});
