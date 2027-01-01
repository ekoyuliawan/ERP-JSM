// What every page shows while it loads, when it failed, and when there is nothing (#375), held at
// the shared components through the pages that stand on them.
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import { deferred } from '../test/deferred';
import { idr, sinar, noListSummary } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { retryButton } from '../test/retryButton';
import { http, server } from '../test/server';
import { openFilters } from '../test/filters';

const text = messages.salesInvoices;
const cycle = cycleText(salesInvoices);

const invoice = {
  id: '0190f1d2-0000-7000-8000-00000000f001',
  draft_code: 'DRAFT-0001',
  status: 'DRAFT' as const,
  customer: sinar,
  invoice_date: '2026-03-10',
  due_date: '2026-04-09',
  currency: idr,
  total: '100000',
  awaiting_tax_invoice: false,
  returned: false,
  provisional: false,
};

const filterOptions = http.get('/api/v1/sales-invoices/filter-options', ({ response }) =>
  response(200).json({ customers: [sinar] }),
);

/** The list, answered once `answer` is resolved. */
function heldList(items: (typeof invoice)[], answer: Promise<void>) {
  return http.get('/api/v1/sales-invoices', async ({ response }) => {
    await answer;
    return response(200).json({ items, total: items.length, summary: noListSummary });
  });
}

const skeleton = () => document.querySelector('.ant-skeleton');
const spinning = () => document.querySelector('.ant-spin-spinning');
/** AntD's own drawing of nothing, whose shadow is a black ellipse on this theme. */
const drawing = () => document.querySelector('.ant-empty ellipse');

const emptyTrialBalance = http.get('/api/v1/reports/trial-balance', ({ response }) =>
  response(200).json({
    currency: idr,
    date_from: '2026-03-01',
    date_to: '2026-03-31',
    rows: [],
    totals: {
      opening_debit: '0',
      opening_credit: '0',
      debit: '0',
      credit: '0',
      closing_debit: '0',
      closing_credit: '0',
    },
  }),
);

describe('memuat pertama kali', () => {
  it('menampilkan kepala kolom dan baris kerangka pada daftar, tanpa pemutar dan teks kosong', async () => {
    const answer = deferred();
    server.use(signedInAs(admin), filterOptions, heldList([invoice], answer.promise));
    renderApp('/sales/invoices');

    expect(await screen.findByRole('columnheader', { name: cycle.codeLabel })).toBeInTheDocument();
    expect(screen.getByRole('table')).toContainElement(document.querySelector('.ant-skeleton'));
    expect(spinning()).toBeNull();
    expect(screen.queryByText(text.empty)).not.toBeInTheDocument();

    answer.resolve();
    expect(await screen.findByText(invoice.draft_code)).toBeInTheDocument();
    expect(skeleton()).toBeNull();
  });

  it('menampilkan tab antrean sesudah hitungannya diketahui', async () => {
    const answer = deferred();
    server.use(signedInAs(admin), filterOptions, heldList([invoice], answer.promise));
    renderApp('/sales/invoices');

    await screen.findByRole('columnheader', { name: cycle.codeLabel });
    // Hidden, it has no name to be found by.
    const tabs = screen.getByRole('radiogroup', { hidden: true });
    expect(tabs).not.toBeVisible();

    answer.resolve();
    await screen.findByText(invoice.draft_code);
    expect(tabs).toBeVisible();
  });

  it('tetap menampilkan tab antrean bila daftarnya tidak diminta, karena rentangnya terbalik', async () => {
    server.use(signedInAs(admin), filterOptions);
    renderApp('/sales/invoices?invoice_date_from=2026-04-10&invoice_date_to=2026-04-01');

    // No answer is on its way, so nothing is waited for.
    expect(
      await screen.findByRole('radiogroup', { name: messages.documentList.queues }),
    ).toBeVisible();
  });

  it('tetap menampilkan tab antrean bila daftarnya gagal dimuat', async () => {
    server.use(
      signedInAs(admin),
      filterOptions,
      http.untyped.get('*/api/v1/sales-invoices', () => new HttpResponse(null, { status: 500 })),
    );
    renderApp('/sales/invoices');

    expect(
      await screen.findByRole('radiogroup', { name: messages.documentList.queues }),
    ).toBeVisible();
  });

  it('tetap memakai pemutar tabel saat memuat ulang di samping baris lama', async () => {
    const answer = deferred();
    server.use(signedInAs(admin), filterOptions, heldList([invoice], Promise.resolve()));
    const user = userEvent.setup();
    renderApp('/sales/invoices');
    await screen.findByText(invoice.draft_code);

    server.use(heldList([], answer.promise));
    await openFilters(user);
    await user.click(screen.getByRole('combobox', { name: cycle.statusLabel }));
    await user.click(await screen.findByTitle(messages.documentStatus.POSTED));

    await waitFor(() => {
      expect(spinning()).not.toBeNull();
    });
    expect(screen.getByText(invoice.draft_code)).toBeInTheDocument();
    expect(skeleton()).toBeNull();

    answer.resolve();
    expect(await screen.findByText(text.emptyFiltered)).toBeInTheDocument();
  });

  it.each([
    [
      'Neraca Saldo',
      '/finance/trial-balance?date_from=2026-03-01&date_to=2026-03-31',
      messages.reports.accountLabel,
    ],
    ['Neraca', '/finance/balance-sheet?as_of=2026-03-31', messages.reports.accountLabel],
    // The stylesheet of a report keeps the names out of sight until the figures arrive (#750),
    // which e2e/pages-report.spec.ts holds.
  ])('menyiapkan kepala kolom %s di atas baris kerangka', async (_, path, column) => {
    const answer = deferred();
    server.use(
      signedInAs(admin),
      http.untyped.get('*/api/v1/reports/*', async () => {
        await answer.promise;
        return undefined;
      }),
    );
    renderApp(path);

    expect(await screen.findByRole('columnheader', { name: column })).toBeInTheDocument();
    // Every column has a head to read, the one of the amounts with the date that was asked.
    expect(screen.getAllByRole('columnheader').map((head) => head.textContent)).not.toContain('');
    expect(skeleton()).not.toBeNull();
    expect(spinning()).toBeNull();
    // A table still waiting says neither that there is nothing nor AntD's own words for it.
    expect(document.querySelector('.ant-empty')).toBeNull();
    answer.resolve();
  });

  it.each([
    ['halaman dokumen', `/sales/invoices/${invoice.id}`],
    ['Pengaturan Perusahaan', '/settings/company'],
  ])('memakai kerangka pada %s, bukan pemutar di tengah', async (_, path) => {
    const answer = deferred();
    server.use(
      signedInAs(admin),
      http.untyped.get(/\/api\/v1\/(sales-invoices\/|company-settings)/, async () => {
        await answer.promise;
        return undefined;
      }),
    );
    renderApp(path);

    await waitFor(() => {
      expect(skeleton()).not.toBeNull();
    });
    expect(spinning()).toBeNull();
    answer.resolve();
  });
});

describe('gagal', () => {
  /** The box of a failed load: its sentence, and what can be done about it. */
  const box = (element: HTMLElement) => element.closest<HTMLElement>('[data-load-failed]');

  it('menaruh Coba lagi di kotak pesan gagalnya, di luar wilayah alert', async () => {
    server.use(
      signedInAs(admin),
      filterOptions,
      http.get('/api/v1/sales-invoices', ({ response }) =>
        response.untyped(new Response(null, { status: 500 })),
      ),
    );
    renderApp('/sales/invoices');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(cycle.loadFailed);
    expect(box(alert)).toContainElement(retryButton());
  });

  it('menaruh tautan pendampingnya di kotak yang sama bersama Coba lagi', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response.untyped(new Response(null, { status: 500 })),
      ),
    );
    renderApp(`/sales/invoices/${invoice.id}`);

    const alert = await screen.findByRole('alert');
    expect(box(alert)).toContainElement(retryButton());
    expect(box(alert)).toContainElement(screen.getByRole('link', { name: cycle.backToList }));
  });

  it('hanya membacakan kalimat gagalnya, tidak selagi Coba lagi sibuk, dan lagi bila gagal lagi', async () => {
    const held = deferred();
    let requests = 0;
    server.use(
      signedInAs(admin),
      filterOptions,
      http.get('/api/v1/sales-invoices', async ({ response }) => {
        requests += 1;
        if (requests > 1) {
          await held.promise;
        }
        return response.untyped(new Response(null, { status: 500 }));
      }),
    );
    const user = userEvent.setup();
    renderApp('/sales/invoices');
    const regions = () => screen.getAllByRole('alert').map((region) => region.innerHTML);
    const first = await screen.findByRole('alert');
    const before = regions();
    expect(screen.getByRole('alert')).toHaveTextContent(new RegExp(`^${cycle.loadFailed}$`));

    await user.click(retryButton());

    expect(retryButton()).toHaveClass('ant-btn-loading');
    expect(regions()).toEqual(before);
    expect(screen.getByRole('alert')).toBe(first);
    held.resolve();
    await waitFor(() => {
      expect(retryButton()).not.toHaveClass('ant-btn-loading');
    });
    // A screen reader says what comes into a live region, so the same sentence comes in anew.
    expect(first).not.toBeInTheDocument();
    expect(regions()).toEqual(before);
    expect(retryButton()).toHaveFocus();
  });
});

describe('kosong', () => {
  it('menggambar daftar kosong dengan ikon bertema, bukan ilustrasi Ant Design', async () => {
    server.use(signedInAs(admin), filterOptions, heldList([], Promise.resolve()));
    renderApp('/sales/invoices');

    const words = await screen.findByText(text.empty);
    expect(words.parentElement?.querySelector('svg')).toBeInstanceOf(SVGElement);
    expect(drawing()).toBeNull();
  });

  it('memberi laporan kosong ikon yang sama di atas teksnya', async () => {
    server.use(signedInAs(admin), emptyTrialBalance);
    renderApp('/finance/trial-balance?date_from=2026-03-01&date_to=2026-03-31');

    const words = await screen.findByText(messages.reports.trialBalanceEmpty);
    expect(words.parentElement?.querySelector('svg')).toBeInstanceOf(SVGElement);
    expect(drawing()).toBeNull();
  });

  it('juga tidak memakai ilustrasi itu pada pilihan yang kosong', async () => {
    server.use(
      signedInAs(admin),
      heldList([], Promise.resolve()),
      http.get('/api/v1/sales-invoices/filter-options', ({ response }) =>
        response(200).json({ customers: [] }),
      ),
    );
    const user = userEvent.setup();
    renderApp('/sales/invoices');
    await screen.findByText(text.empty);
    const emptyBefore = document.querySelectorAll('.ant-empty').length;

    await openFilters(user);
    await user.type(screen.getByRole('combobox', { name: text.customerLabel }), 'tidak ada');

    await waitFor(() => {
      expect(document.querySelectorAll('.ant-empty').length).toBeGreaterThan(emptyBefore);
    });
    expect(drawing()).toBeNull();
  });
});
