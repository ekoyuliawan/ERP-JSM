import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { admin, customerReader } from '../test/auth';
import { findMainMenu, openModule } from '../test/menu';
import { openShell } from '../test/shell';

const nav = messages.nav;

describe('periode terbuka di bilah atas', () => {
  // A User without the Permission to read Fiscal Periods types dates as well.
  it('menyebut bulan paling awal yang masih terbuka kepada setiap User', async () => {
    await openShell('/', { ...customerReader, open_since: '2026-04-01' });

    expect(await screen.findByText('Terbuka mulai Apr 2026')).toBeInTheDocument();
  });

  it('menyebut bahwa tidak ada yang terbuka', async () => {
    await openShell('/', customerReader);

    const said = await screen.findByText(nav.noOpenPeriod);
    // With the lock closed, and in the colour of what asks for attention (OpenPeriod.module.css).
    expect(said.className).toContain('none');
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
