import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { FiscalYearPage, Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, customerReader, fiscalPeriodReader, signedInAs } from '../test/auth';
import { findMainMenu, openModule, pagesWithoutData } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { openShell } from '../test/shell';

const nav = messages.nav;

/** Tahun Fiskal 2026 with January to March closed, and the one after it, newest first. */
function years(openFrom: number | undefined): FiscalYearPage {
  const periods = (year: number) =>
    Array.from({ length: 12 }, (_, i) => {
      const month = String(i + 1).padStart(2, '0');
      return {
        id: `period-${String(year)}-${month}`,
        start_date: `${String(year)}-${month}-01`,
        end_date: `${String(year)}-${month}-28`,
        status:
          openFrom !== undefined && (year > 2026 || i + 1 >= openFrom)
            ? ('OPEN' as const)
            : ('CLOSED' as const),
        version: 1,
      };
    });
  const year = (start: number) => ({
    id: `year-${String(start)}`,
    name: String(start),
    start_date: `${String(start)}-01-01`,
    end_date: `${String(start)}-12-31`,
    periods: periods(start),
    closing_entry_numbers: [],
  });
  return {
    items: [year(2027), year(2026)],
    total: 2,
    ...(openFrom !== undefined && {
      closable_period_id: `period-2026-${String(openFrom).padStart(2, '0')}`,
    }),
  };
}

function open(me: Me, page: FiscalYearPage) {
  const asked = vi.fn();
  server.use(
    signedInAs(me),
    http.get('/api/v1/fiscal-years', ({ response }) => {
      asked();
      return response(200).json(page);
    }),
    pagesWithoutData,
  );
  renderApp('/');
  return asked;
}

describe('periode terbuka di bilah atas', () => {
  it('menyebut bulan paling awal yang masih terbuka', async () => {
    open(fiscalPeriodReader, years(4));

    expect(await screen.findByText('Terbuka mulai Apr 2026')).toBeInTheDocument();
  });

  it('menyebut bahwa tidak ada yang terbuka', async () => {
    open(fiscalPeriodReader, years(undefined));

    const said = await screen.findByText(nav.noOpenPeriod);
    // With the lock closed, and in the colour of what asks for attention (OpenPeriod.module.css).
    expect(said.className).toContain('none');
  });

  it('tidak ada, dan tidak ditanyakan, tanpa izin membaca Periode Fiskal', async () => {
    const asked = open(customerReader, years(4));

    await findMainMenu();
    expect(screen.queryByText(/^Terbuka mulai/)).not.toBeInTheDocument();
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('logo perusahaan di rel menu', () => {
  const brand = async () =>
    within(await findMainMenu()).getByRole('link', { name: nav.toHome(messages.appName) });
  const withLogo = { ...admin, company: { ...admin.company, logo_version: 'v-1' } };

  it('menampilkan logo yang diunggah dan membawa ke Beranda', async () => {
    await openShell('/settings/company', withLogo);

    const link = await brand();
    expect(link.querySelector('img')).toHaveAttribute('src', '/api/v1/company-settings/logo?v=v-1');
    expect(link).toHaveAttribute('href', '/');
  });

  it('menulis inisial perusahaan tanpa bentuk badannya bila belum ada logo', async () => {
    await openShell('/settings/company');

    expect((await brand()).querySelector('[data-initials="JSM"]')).toBeInTheDocument();
  });

  it('menulis inisial bila logonya gagal dimuat', async () => {
    await openShell('/settings/company', withLogo);

    const link = await brand();
    const image = link.querySelector('img');
    if (image === null) {
      throw new Error('no logo');
    }
    fireEvent.error(image);

    expect(link.querySelector('[data-initials="JSM"]')).toBeInTheDocument();
  });
});

describe('papan ketik di panel modul', () => {
  it('panah atas dan bawah berpindah antar halaman dan berputar di ujungnya', async () => {
    const { user } = await openShell('/');
    const panel = await openModule(user, nav.finance);
    const page = (name: string) => within(panel).getByRole('link', { name });

    await user.keyboard('{ArrowDown}');
    expect(page(nav.manualJournals)).toHaveFocus();
    // From the way to a new document as from its page.
    await user.tab();
    expect(page(messages.manualJournals.create)).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(page(nav.chartOfAccounts)).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(page(nav.trialBalance)).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(page(nav.manualJournals)).toHaveFocus();
  });

  it('tombol tutup mengembalikan fokus ke modulnya', async () => {
    const { user } = await openShell('/');
    const panel = await openModule(user, nav.sales);

    await user.click(within(panel).getByRole('button', { name: nav.closePanel }));

    expect(screen.queryByRole('group', { name: nav.sales })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: nav.sales })).toHaveFocus();
  });

  it('tidak terbuka hanya karena disorot', async () => {
    const { user } = await openShell('/');

    await user.hover(screen.getByRole('button', { name: nav.sales }));

    expect(screen.queryByRole('group', { name: nav.sales })).not.toBeInTheDocument();
  });

  it('menandai laporan terkait yang sedang dibuka', async () => {
    const { user } = await openShell('/sales/receivables-aging');

    const panel = await openModule(user, nav.sales);
    await waitFor(() => {
      expect(within(panel).getByRole('link', { name: nav.receivablesAging })).toHaveAttribute(
        'aria-current',
        'page',
      );
    });
  });
});
