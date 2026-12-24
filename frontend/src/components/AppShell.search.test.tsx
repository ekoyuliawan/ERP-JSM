import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, salesInvoiceReader, signedInAs, warehouseStaff } from '../test/auth';
import { idr } from '../test/fixtures';
import { findMainMenu, openModule, pagesWithoutData } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { answer, expectNoQuestion } from '../test/unsavedChanges';

const nav = messages.nav;
const text = messages.search;
const journal = messages.manualJournals;

const journalOptions = http.get('/api/v1/manual-journals/form-options', ({ response }) =>
  response(200).json({ currency: idr, accounts: [], cost_centers: [] }),
);

async function open(path: string, me: Me = admin) {
  server.use(signedInAs(me), journalOptions, pagesWithoutData);
  const app = { ...renderApp(path), user: userEvent.setup() };
  await findMainMenu();
  return app;
}

/** The Jurnal Umum form, ready, with the focus on its Deskripsi. */
async function openJournalForm() {
  const app = await open('/finance/manual-journals/new');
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
    const { user } = await open('/settings/company');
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
    const reader = await open('/', salesInvoiceReader);
    await pressSearch(reader.user);
    expect(offeredNames()).toEqual([nav.home, inSales(nav.salesInvoices)]);
    reader.unmount();

    const staff = await open('/', warehouseStaff);
    await pressSearch(staff.user);
    expect(offeredNames()).toEqual([nav.home]);
    staff.unmount();

    const all = await open('/');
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
    const { user } = await open('/');
    await pressSearch(user);

    await user.type(searchField(), 'pelanggan');

    expect(offeredNames().slice(0, 1)).toEqual([inSales(nav.customers)]);
    expect(offeredNames()).toContain(inSales(nav.customerPayments));
    expect(offeredNames()).not.toContain(inSales(nav.salesInvoices));
    expect(chosen()).toBe(offered()[0]);
  });

  it('dipilih dengan panah lalu Enter, dengan fokus di isi halaman yang dibuka', async () => {
    const { user, router } = await open('/');
    await pressSearch(user);
    await user.type(searchField(), 'faktur');
    expect(offeredNames()).toEqual([
      inSales(nav.salesInvoices),
      inSales(messages.salesInvoices.create),
    ]);

    await user.keyboard('{ArrowUp}');
    expect(chosen()).toBe(offered()[1]);
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(chosen()).toBe(offered()[1]);
    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sales/invoices/new');
    });
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveFocus();
    });
  });

  it('menyebut kata yang dicari bila tidak ada hasil, dan Enter tidak membuka apa pun', async () => {
    const { user, router } = await open('/');
    await pressSearch(user);

    await user.type(searchField(), 'gudang{Enter}');

    expect(screen.getByRole('status')).toHaveTextContent(text.none('gudang'));
    expect(offered()).toEqual([]);
    expect(router.state.location.pathname).toBe('/');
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
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    );
    const { user } = await open('/');

    await pressSearch(user);
    expect(screen.queryByRole('combobox', { name: text.title })).not.toBeInTheDocument();
    await user.keyboard('{Meta>}k{/Meta}');

    expect(searchField()).toBeInTheDocument();
  });
});
