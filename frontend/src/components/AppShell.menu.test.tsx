import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { HttpResponse, http as anyRequest } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages } from '../lib/messages';
import {
  admin,
  customerReader,
  salesInvoiceReader,
  signedIn,
  signedInAs,
  warehouseStaff,
} from '../test/auth';
import { idr } from '../test/fixtures';
import { findMainMenu, openModule, pagesWithoutData, visit } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { server } from '../test/server';
import { answer, expectNoQuestion, unsavedQuestion } from '../test/unsavedChanges';

const nav = messages.nav;
const modules = [
  nav.sales,
  nav.purchasing,
  nav.cashAndBank,
  nav.finance,
  nav.reports,
  nav.settings,
];
const documentId = '0190f1d2-0000-7000-8000-00000000f001';

function open(path: string, me = admin) {
  server.use(signedInAs(me), pagesWithoutData);
  return { ...renderApp(path), user: userEvent.setup() };
}

function moduleButtons(menu: HTMLElement) {
  return within(menu)
    .getAllByRole('button')
    .map((button) => button.textContent);
}

function links(panel: HTMLElement) {
  return within(panel)
    .getAllByRole('link')
    .map((link) => link.getAttribute('aria-label') ?? link.textContent);
}

describe('rel menu', () => {
  it('memuat Beranda dan tiap modul, dengan dokumen, master, lalu laporan terkait di panelnya', async () => {
    const { user } = open('/settings/company');

    const menu = await findMainMenu();
    expect(within(menu).getByRole('link', { name: nav.home })).toHaveAttribute('href', '/');
    expect(moduleButtons(menu)).toEqual(modules);
    const sales = await openModule(user, nav.sales);
    expect(links(sales)).toEqual([
      nav.salesInvoices,
      messages.salesInvoices.create,
      nav.customerDeposits,
      messages.customerDeposits.create,
      nav.invoiceHandovers,
      messages.invoiceHandovers.create,
      nav.customerPayments,
      messages.customerPayments.create,
      nav.creditNotes,
      messages.creditNotes.create,
      nav.customerRefunds,
      messages.customerRefunds.create,
      nav.withholdingCertificates,
      nav.openingReceivables,
      messages.openingReceivables.create,
      nav.customers,
      nav.items,
      nav.receivablesAging,
      nav.vatReport,
    ]);
    expect(within(sales).getByRole('list', { name: nav.groups.documents })).toBeInTheDocument();
    expect(within(sales).getByRole('list', { name: nav.groups.masters })).toBeInTheDocument();
    expect(within(sales).getByRole('list', { name: nav.related })).toBeInTheDocument();
    expect(links(await openModule(user, nav.purchasing))).toEqual([
      nav.apBills,
      messages.apBills.create,
      nav.vendorDeposits,
      messages.vendorDeposits.create,
      nav.vendorPayments,
      messages.vendorPayments.create,
      nav.vendorWithholdings,
      nav.openingPayables,
      messages.openingPayables.create,
      nav.vendors,
      nav.payablesAging,
      nav.vatReport,
    ]);
    // Termin pembayaran is finance's: a Customer and a Vendor both name one.
    expect(links(await openModule(user, nav.finance))).toContain(nav.paymentTerms);
  });

  it('tidak memuat modul dan halaman yang tidak boleh dibuka', async () => {
    const { user } = open('/', customerReader);

    const menu = await findMainMenu();
    // Pengaturan holds Kesehatan Sistem, which every signed-in User may open.
    expect(moduleButtons(menu)).toEqual([nav.sales, nav.settings]);
    expect(links(await openModule(user, nav.sales))).toEqual([nav.customers]);
    expect(links(await openModule(user, nav.settings))).toEqual([nav.health]);
  });

  it('hanya memuat Beranda dan Pengaturan bagi User tanpa izin apa pun', async () => {
    const { user } = open('/', warehouseStaff);

    const menu = await findMainMenu();
    expect(within(menu).getByRole('link', { name: nav.home })).toBeInTheDocument();
    expect(moduleButtons(menu)).toEqual([nav.settings]);
    expect(links(await openModule(user, nav.settings))).toEqual([nav.health]);
  });

  it('tidak menawarkan Buat tanpa izin membuatnya', async () => {
    const { user } = open('/', salesInvoiceReader);

    expect(links(await openModule(user, nav.sales))).toEqual([nav.salesInvoices]);
  });

  it('jalan pintas Buat membuka form baru dan menutup panel, dengan fokus di isi', async () => {
    const { user, router } = open('/');

    const sales = await openModule(user, nav.sales);
    await user.click(within(sales).getByRole('link', { name: messages.salesInvoices.create }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sales/invoices/new');
    });
    expect(screen.queryByRole('group', { name: nav.sales })).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it.each([
    ['/sales/invoices', nav.sales, nav.salesInvoices],
    ['/sales/customer-payments', nav.sales, nav.customerPayments],
    ['/sales/credit-notes', nav.sales, nav.creditNotes],
    ['/sales/customer-refunds', nav.sales, nav.customerRefunds],
    ['/sales/opening-receivables', nav.sales, nav.openingReceivables],
    ['/cash-bank/receipts', nav.cashAndBank, nav.cashReceipts],
    ['/cash-bank/disbursements', nav.cashAndBank, nav.cashDisbursements],
    ['/cash-bank/transfers', nav.cashAndBank, nav.cashTransfers],
    ['/finance/manual-journals', nav.finance, nav.manualJournals],
  ])('menandai modul dan halaman di daftar, form, dan detail %s', async (path, module, page) => {
    for (const at of [path, `${path}/new`, `${path}/${documentId}`, `${path}/${documentId}/edit`]) {
      const { user, unmount } = open(at);

      const menu = await findMainMenu();
      const marked = within(menu)
        .getAllByRole('button')
        .filter((button) => button.hasAttribute('aria-current'));
      expect(marked.map((button) => button.textContent)).toEqual([module]);
      const entry = within(await openModule(user, module)).getByRole('link', { name: page });
      expect(entry).toHaveAttribute('aria-current', at === path ? 'page' : 'true');
      unmount();
    }
  });

  it.each([
    ['/sales/customers?q=sinar', nav.sales, nav.customers],
    ['/purchasing/vendors?q=mitra', nav.purchasing, nav.vendors],
    ['/sales/receivables-aging', nav.reports, nav.receivablesAging],
    ['/purchasing/payables-aging', nav.reports, nav.payablesAging],
    ['/finance/profit-and-loss', nav.reports, nav.profitAndLoss],
    ['/finance/cash-flow', nav.reports, nav.cashFlow],
    ['/finance/vat-report', nav.reports, nav.vatReport],
    ['/finance/accounts', nav.finance, nav.chartOfAccounts],
    // The page moved to Keuangan; its address did not.
    ['/sales/payment-terms', nav.finance, nav.paymentTerms],
    [`/cash-bank/reconciliations/${documentId}`, nav.cashAndBank, nav.bankReconciliations],
    ['/settings/company', nav.settings, nav.companySettings],
  ])('menandai %s di modulnya', async (path, module, page) => {
    const { user } = open(path);

    const menu = await findMainMenu();
    expect(within(menu).getByRole('button', { name: module })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(
      within(await openModule(user, module)).getByRole('link', { name: page }),
    ).toHaveAttribute('aria-current');
    expect(within(menu).getByRole('link', { name: nav.home })).not.toHaveAttribute('aria-current');
  });

  it('menandai Beranda di /', async () => {
    open('/');

    const menu = await findMainMenu();
    expect(within(menu).getByRole('link', { name: nav.home })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('dibuka dan dijalankan dengan papan ketik; Escape menutup panel', async () => {
    const { user, router } = open('/');

    const menu = await findMainMenu();
    const sales = within(menu).getByRole('button', { name: nav.sales });
    sales.focus();
    await user.keyboard('{Enter}');
    expect(sales).toHaveAttribute('aria-expanded', 'true');
    await user.tab();
    expect(screen.getByRole('link', { name: nav.salesInvoices })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(sales).toHaveFocus();
    expect(sales).toHaveAttribute('aria-expanded', 'false');

    await user.keyboard('{Enter}');
    await user.tab();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sales/invoices');
    });
    expect(screen.queryByRole('group', { name: nav.sales })).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('menutup panel saat fokus meninggalkannya atau modul lain dibuka', async () => {
    const { user } = open('/');

    await openModule(user, nav.sales);
    await openModule(user, nav.finance);
    expect(screen.queryByRole('group', { name: nav.sales })).not.toBeInTheDocument();

    await user.click(screen.getByRole('main'));
    expect(screen.queryByRole('group', { name: nav.finance })).not.toBeInTheDocument();
  });

  it('tautan lewati ke isi adalah yang pertama dan memindahkan fokus ke isi', async () => {
    const { user, router } = open('/settings/company');
    await findMainMenu();

    await user.tab();
    const skip = screen.getByRole('link', { name: nav.skip });
    expect(skip).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(screen.getByRole('main')).toHaveFocus();
    expect(router.state.location.href).toBe('/settings/company');
  });
});

describe('menu di bawah 1024px', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function openDrawer(user: UserEvent) {
    const menu = await findMainMenu();
    await user.click(within(menu).getByRole('button', { name: nav.menuButton }));
    // By what it holds: a dialog closed earlier stays in the page, and AntD's ids repeat under test.
    const home = await screen.findByRole('link', { name: nav.home });
    const drawer = home.closest<HTMLElement>('[role="dialog"]');
    if (drawer === null) {
      throw new Error('the menu is not in a dialog');
    }
    return drawer;
  }

  it('ada di balik satu tombol, dengan modul dan halaman yang dibuka ditandai', async () => {
    const { user } = open('/sales/invoices');

    const menu = await findMainMenu();
    expect(within(menu).queryByRole('button', { name: nav.sales })).not.toBeInTheDocument();
    expect(within(menu).getAllByRole('button')).toHaveLength(1);
    const drawer = within(await openDrawer(user)).getByRole('navigation', { name: nav.menu });

    expect(within(drawer).getByRole('link', { name: nav.home })).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: nav.salesInvoices })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      within(drawer).getByRole('link', { name: messages.salesInvoices.create }),
    ).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: nav.companySettings })).toBeInTheDocument();
    const marked = within(drawer)
      .getAllByRole('heading')
      .filter((heading) => heading.hasAttribute('aria-current'));
    expect(marked.map((heading) => heading.textContent)).toEqual([nav.sales]);
  });

  it('tautan yang diikuti menutup menu, dengan fokus di isi', async () => {
    const { user, router } = open('/sales/invoices');

    const drawer = await openDrawer(user);
    await user.click(within(drawer).getByRole('link', { name: nav.customers }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sales/customers');
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    // The menu stops being a dialog when it starts to close, and hands on the focus once closed.
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveFocus();
    });
  });

  it('logo di sampingnya membawa ke Beranda, dengan fokus di isi', async () => {
    const { user, router } = open('/sales/invoices');
    await findMainMenu();

    await user.click(screen.getByRole('link', { name: nav.toHome(messages.appName) }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('tertutup saat halaman dibuka lewat pencarian di atasnya', async () => {
    const { user, router } = open('/');
    await openDrawer(user);

    await user.keyboard('{Control>}k{/Control}');
    await user.type(
      screen.getByRole('combobox', { name: messages.search.title }),
      'pelanggan{Enter}',
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sales/customers');
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveFocus();
    });
  });

  it('bertanya pada form yang sudah diubah, dan pertanyaannya memegang fokus', async () => {
    server.use(
      signedInAs(admin),
      anyRequest.get('*/api/v1/manual-journals/form-options', () =>
        HttpResponse.json({ currency: idr, accounts: [], cost_centers: [] }),
      ),
      pagesWithoutData,
    );
    const { router } = renderApp('/finance/manual-journals/new');
    const user = userEvent.setup();
    const reference = await screen.findByLabelText(messages.manualJournals.referenceLabel);
    await user.type(reference, 'REF-1');

    await user.click(within(await openDrawer(user)).getByRole('link', { name: nav.customers }));
    const question = await unsavedQuestion();
    // The drawer closes under the question; it must not take the focus from it on the way.
    await new Promise((done) => setTimeout(done, 100));
    expect(
      within(question).getByRole('button', { name: messages.unsavedChanges.stay }),
    ).toHaveFocus();
    await answer(user, 'stay');

    await waitFor(expectNoQuestion);
    expect(router.state.location.pathname).toBe('/finance/manual-journals/new');
    expect(reference).toHaveValue('REF-1');

    await user.click(within(await openDrawer(user)).getByRole('link', { name: nav.customers }));
    await answer(user, 'discard');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sales/customers');
    });
  });
});

describe('remah roti', () => {
  const crumbs = () => screen.queryByRole('navigation', { name: nav.breadcrumb });

  it.each(['/new', `/${documentId}`, `/${documentId}/edit`])(
    'kembali ke daftar dari halaman turunan %s',
    async (suffix) => {
      const { user, router } = open(`/sales/invoices${suffix}`);
      await findMainMenu();

      const trail = crumbs();
      expect(trail).toHaveTextContent(nav.sales);
      if (trail === null) {
        return;
      }
      await user.click(within(trail).getByRole('link', { name: nav.salesInvoices }));
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/sales/invoices');
      });
      expect(crumbs()).toHaveTextContent(new RegExp(`^${nav.sales}$`));
    },
  );

  it('membuka panel modulnya, dengan fokus di halaman yang terbuka', async () => {
    const { user } = open(`/sales/customers`);
    await findMainMenu();

    const trail = crumbs();
    if (trail === null) {
      throw new Error('no breadcrumb');
    }
    await user.click(within(trail).getByRole('button', { name: nav.sales }));

    const panel = screen.getByRole('group', { name: nav.sales });
    expect(within(panel).getByRole('link', { name: nav.customers })).toHaveFocus();
  });

  it('tidak ada di Beranda, yang menulis tanggal hari ini, dan halaman yang tidak boleh dibuka', async () => {
    for (const [path, me] of [
      ['/', admin],
      [`/sales/invoices/${documentId}`, customerReader],
    ] as const) {
      const { unmount } = open(path, me);
      await findMainMenu();
      expect(crumbs()).not.toBeInTheDocument();
      unmount();
    }
  });
});

describe('keluar dari menu', () => {
  it('berpindah lewat panel dari satu halaman ke halaman lain', async () => {
    server.use(signedIn, pagesWithoutData);
    const { router } = renderApp('/');
    const user = userEvent.setup();

    await visit(user, nav.finance, nav.chartOfAccounts);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/finance/accounts');
    });
  });
});
