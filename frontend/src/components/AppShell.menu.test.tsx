import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http as anyRequest } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { messages } from '../lib/messages';
import {
  admin,
  customerReader,
  salesInvoiceReader,
  signedIn,
  signedInAs,
  warehouseStaff,
} from '../test/auth';
import { findMainMenu, openModule, visit } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { server } from '../test/server';

const nav = messages.nav;
const modules = [nav.sales, nav.cashAndBank, nav.finance, nav.reports, nav.settings];
const documentId = '0190f1d2-0000-7000-8000-00000000f001';

/** The menu is the subject here: what a page asks its server for is answered "not found". */
const pagesWithoutData = anyRequest.get('*/api/v1/*', ({ request }) =>
  new URL(request.url).pathname === '/api/v1/me'
    ? undefined
    : HttpResponse.json(
        { type: 'about:blank', title: 'Not Found', status: 404, code: 'NOT_FOUND' },
        { status: 404 },
      ),
);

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

describe('menu atas', () => {
  it('memuat Beranda dan tiap modul, dengan dokumen lalu master di panelnya', async () => {
    const { user } = open('/settings/company');

    const menu = await findMainMenu();
    expect(within(menu).getByRole('link', { name: nav.home })).toHaveAttribute('href', '/');
    expect(moduleButtons(menu)).toEqual(modules);
    const sales = await openModule(user, nav.sales);
    expect(links(sales)).toEqual([
      nav.salesInvoices,
      messages.salesInvoices.create,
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
      nav.paymentTerms,
      nav.items,
    ]);
    expect(within(sales).getByRole('list', { name: nav.documents })).toBeInTheDocument();
    expect(within(sales).getByRole('list', { name: nav.masters })).toBeInTheDocument();
  });

  it('tidak memuat modul dan halaman yang tidak boleh dibuka', async () => {
    const { user } = open('/', customerReader);

    const menu = await findMainMenu();
    expect(moduleButtons(menu)).toEqual([nav.sales]);
    expect(links(await openModule(user, nav.sales))).toEqual([nav.customers]);
  });

  it('hanya memuat Beranda bagi User tanpa izin apa pun', async () => {
    open('/', warehouseStaff);

    const menu = await findMainMenu();
    expect(within(menu).getByRole('link', { name: nav.home })).toBeInTheDocument();
    expect(within(menu).queryByRole('button')).not.toBeInTheDocument();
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
    ['/sales/receivables-aging', nav.reports, nav.receivablesAging],
    ['/finance/profit-and-loss', nav.reports, nav.profitAndLoss],
    ['/finance/accounts', nav.finance, nav.chartOfAccounts],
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

  it('di bawah 1024px menu ada di balik satu tombol', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    try {
      const { user, router } = open('/sales/invoices');

      const menu = await findMainMenu();
      expect(within(menu).queryByRole('button', { name: nav.sales })).not.toBeInTheDocument();
      expect(within(menu).getAllByRole('button')).toHaveLength(1);
      await user.click(within(menu).getByRole('button', { name: nav.menuButton }));

      const drawer = await screen.findByRole('dialog');
      expect(within(drawer).getByRole('link', { name: nav.home })).toBeInTheDocument();
      expect(within(drawer).getByRole('link', { name: nav.salesInvoices })).toHaveAttribute(
        'aria-current',
        'page',
      );
      expect(
        within(drawer).getByRole('link', { name: messages.salesInvoices.create }),
      ).toBeInTheDocument();
      expect(within(drawer).getByRole('link', { name: nav.companySettings })).toBeInTheDocument();
      await user.click(within(drawer).getByRole('link', { name: nav.customers }));

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/sales/customers');
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
    } finally {
      vi.unstubAllGlobals();
    }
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
      expect(crumbs()).not.toBeInTheDocument();
    },
  );

  it('tidak ada di daftar, Beranda, dan halaman yang tidak boleh dibuka', async () => {
    for (const [path, me] of [
      ['/sales/invoices', admin],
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
