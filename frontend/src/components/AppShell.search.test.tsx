import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { messages } from '../lib/messages';
import { salesInvoiceReader, warehouseStaff } from '../test/auth';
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
    const health = `${nav.health} ${nav.settings}`;
    expect(offeredNames()).toEqual([nav.home, inSales(nav.salesInvoices), health]);
    reader.unmount();

    const staff = await openShell('/', warehouseStaff);
    await pressSearch(staff.user);
    expect(offeredNames()).toEqual([nav.home, health]);
    staff.unmount();

    const all = await openShell('/');
    await pressSearch(all.user);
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

  it('menyebut kata yang dicari bila tidak ada hasil, dan Enter tidak membuka apa pun', async () => {
    const { user, router } = await openShell('/');
    await pressSearch(user);

    await user.type(searchField(), 'gudang{Enter}');

    expect(screen.getByRole('status')).toHaveTextContent(text.none('gudang'));
    expect(offered()).toEqual([]);
    expect(router.state.location.pathname).toBe('/');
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
    await user.click(await screen.findByRole('button', { name: messages.customers.add }));
    await user.type(screen.getByLabelText(messages.customers.nameLabel), 'PT Baru');
    await pressSearch(user);
    await user.type(searchField(), 'faktur penjualan{Enter}');
    await answer(user, 'stay');
    await user.click(screen.getByRole('button', { name: messages.customers.cancel }));
    await answer(user, 'discard');

    // The next navigation on the same page: a filter.
    // By bare events: the closing dialogs, which jsdom never takes down, still cover the pointer,
    // and the Select reads key codes that user-event does not send.
    const status = screen.getByRole('combobox', { name: messages.statusFilter.label });
    status.focus();
    fireEvent.mouseDown(status);
    fireEvent.click(await screen.findByTitle(messages.statusFilter.inactive));

    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ status: 'inactive' });
    });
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

describe('pencarian di menu yang sempit, 1024px sampai 1199px', () => {
  // jsdom lays nothing out: the query of that range answers for the window.
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tinggal ikon yang tetap bernama, dan tetap membuka pencarian', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.startsWith('(min-width: 1024px) and (max-width: 1199.98px)'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const { user } = await openShell('/settings/company');

    const button = await screen.findByRole('button', {
      name: `${text.button} ${text.buttonRest}`,
    });
    expect(button).toHaveTextContent('');
    await user.click(button);

    await waitFor(() => {
      expect(searchField()).toHaveFocus();
    });
  });
});
