import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import type { GeneralLedger, GeneralLedgerOptions, Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, reportReader, warehouseStaff, signedInAs } from '../test/auth';
import { bpo, cash, idr, rent } from '../test/fixtures';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { captureDownloads, xlsxResponse } from '../test/downloads';
import { http, server } from '../test/server';

const text = messages.reports;
const rentJournalId = '0190f1d2-0000-7000-8000-00000000a003';

const options: GeneralLedgerOptions = { accounts: [cash, rent], cost_centers: [bpo] };

// The cash ledger of February and March 2026, worked out by hand.
const cashLedger: GeneralLedger = {
  account: cash,
  currency: idr,
  date_from: '2026-02-01',
  date_to: '2026-03-31',
  opening_balance: { amount: '10000000', side: 'DEBIT' },
  closing_balance: { amount: '8500000.5', side: 'DEBIT' },
  total_debit: '2500000.5',
  total_credit: '4000000',
  total: 2,
  items: [
    {
      entry_date: '2026-02-10',
      source_type: 'MANUAL_JOURNAL',
      source_id: '0190f1d2-0000-7000-8000-00000000a002',
      source_number: 'JV/2026/02/0001',
      entry_kind: 'ORIGINAL',
      description: 'Jasa Februari',
      side: 'DEBIT',
      amount: '2500000.5',
      balance: { amount: '12500000.5', side: 'DEBIT' },
    },
    {
      entry_date: '2026-03-05',
      source_type: 'MANUAL_JOURNAL',
      source_id: rentJournalId,
      source_number: 'JV/2026/03/0001',
      entry_kind: 'ORIGINAL',
      description: 'Sewa Maret',
      memo: 'Sewa kantor',
      cost_center: bpo,
      side: 'CREDIT',
      amount: '4000000',
      balance: { amount: '8500000.5', side: 'DEBIT' },
    },
  ],
};

const serveOptions = http.get('/api/v1/reports/general-ledger/options', ({ response }) =>
  response(200).json(options),
);

function serveLedger(ledger: GeneralLedger) {
  const queries: Record<string, string>[] = [];
  const handler = http.get('/api/v1/reports/general-ledger', ({ request, response }) => {
    queries.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
    return response(200).json(ledger);
  });
  return { handler, queries };
}

function row(sourceNumber: string): HTMLElement {
  const tr = screen.getByRole('link', { name: sourceNumber }).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${sourceNumber}`);
  }
  return tr;
}

/** Reads the Buku Besar and the documents its lines come from. */
const sourceReader: Me = {
  ...reportReader,
  permissions: [...reportReader.permissions, 'manual_journal.read', 'sales_invoice.read'],
};

describe('Buku Besar', () => {
  it('menampilkan saldo awal, baris dengan saldo berjalan, dan saldo akhir di menu Keuangan', async () => {
    const ledger = serveLedger(cashLedger);
    server.use(signedInAs(sourceReader), serveOptions, ledger.handler);
    renderApp(
      `/finance/general-ledger?account_id=${cash.id}&date_from=2026-02-01&date_to=2026-03-31`,
    );

    await screen.findByRole('link', { name: 'JV/2026/02/0001' });
    expect(await menuEntry(messages.nav.reports, messages.nav.generalLedger)).toBeInTheDocument();
    expect(ledger.queries.at(-1)).toEqual({
      account_id: cash.id,
      date_from: '2026-02-01',
      date_to: '2026-03-31',
      page: '1',
      page_size: '50',
    });
    expect(screen.getByLabelText(text.openingBalance)).toHaveTextContent('10.000.000,00 D');
    expect(screen.getByLabelText(text.closingBalance)).toHaveTextContent('8.500.000,50 D');
    // The Debit and Kredit of the whole range stand under their columns, beside the balance.
    const foot = screen.getByLabelText(text.closingBalance).closest('tr');
    expect([...(foot?.cells ?? [])].map((cell) => cell.textContent).slice(1)).toEqual([
      '2.500.000,50',
      '4.000.000,00',
      '8.500.000,50\u00a0D',
    ]);
    const february = within(row('JV/2026/02/0001'));
    expect(february.getByText('10 Feb 2026')).toBeInTheDocument();
    expect(february.getByText('Jasa Februari')).toBeInTheDocument();
    expect(february.getByText('2.500.000,50')).toBeInTheDocument();
    expect(february.getByText('12.500.000,50 D')).toBeInTheDocument();
    // The journal's description, and beneath it the line's own memo when it has one.
    const march = within(row('JV/2026/03/0001'));
    expect(march.getByText('Sewa Maret')).toBeInTheDocument();
    expect(march.getByText('Sewa kantor')).toBeInTheDocument();
    expect(march.getByText(text.refLabel('BPO', 'Business Process'))).toBeInTheDocument();
    expect(march.getByText('4.000.000,00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'JV/2026/03/0001' })).toHaveAttribute(
      'href',
      `/finance/manual-journals/${rentJournalId}`,
    );
    expect(screen.getByText(text.cumulativeNote)).toBeInTheDocument();
  });

  it('mengunduh seluruh Buku Besar filter yang tampil sebagai Excel, tanpa halaman', async () => {
    const exports: Record<string, string>[] = [];
    server.use(
      signedInAs(sourceReader),
      serveOptions,
      serveLedger(cashLedger).handler,
      http.get('/api/v1/reports/general-ledger/export', ({ request, response }) => {
        exports.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
        return response.untyped(xlsxResponse('Buku-Besar_2026-02-01_2026-03-31.xlsx'));
      }),
    );
    const saved = captureDownloads();
    const user = userEvent.setup();
    renderApp(
      `/finance/general-ledger?account_id=${cash.id}&date_from=2026-02-01&date_to=2026-03-31&cost_center_id=${bpo.id}&page=2`,
    );
    await screen.findByRole('link', { name: 'JV/2026/02/0001' });

    await user.click(screen.getByRole('button', { name: text.exportExcel }));

    await waitFor(() => {
      expect(saved).toEqual(['Buku-Besar_2026-02-01_2026-03-31.xlsx']);
    });
    expect(exports).toEqual([
      {
        account_id: cash.id,
        date_from: '2026-02-01',
        date_to: '2026-03-31',
        cost_center_id: bpo.id,
      },
    ]);
  });

  it('tidak menawarkan Excel maupun Cetak sebelum Akun dipilih', async () => {
    server.use(signedInAs(reportReader), serveOptions);
    renderApp('/finance/general-ledger');
    await screen.findByLabelText(text.accountLabel);

    expect(screen.getByRole('button', { name: text.exportExcel })).toBeDisabled();
    expect(screen.getByRole('link', { name: text.print })).toHaveAttribute('aria-disabled', 'true');
  });

  it('membuka cetakan resmi dari Ctrl P, yang memuat seluruh baris rentang', async () => {
    server.use(signedInAs(reportReader), serveOptions, serveLedger(cashLedger).handler);
    const user = userEvent.setup();
    renderApp(
      `/finance/general-ledger?account_id=${cash.id}&date_from=2026-02-01&date_to=2026-03-31`,
    );
    await screen.findByText('JV/2026/02/0001');
    const link = screen.getByRole('link', { name: text.print });
    const opened = vi.fn((event: Event) => {
      event.preventDefault();
    });
    link.addEventListener('click', opened);

    await user.keyboard('{Control>}p{/Control}');

    expect(opened).toHaveBeenCalledOnce();
  });

  it('membiarkan Ctrl P kepada peramban sebelum ada yang dapat dicetak', async () => {
    server.use(signedInAs(reportReader), serveOptions);
    renderApp('/finance/general-ledger');
    await screen.findByLabelText(text.accountLabel);

    expect(fireEvent.keyDown(window, { key: 'p', ctrlKey: true })).toBe(true);
  });

  it('mematikan Excel dan Cetak bila Buku Besar gagal dimuat', async () => {
    server.use(
      signedInAs(reportReader),
      serveOptions,
      http.get('/api/v1/reports/general-ledger', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
    );
    renderApp(`/finance/general-ledger?account_id=${cash.id}`);
    await screen.findByText(text.loadFailed);

    expect(screen.getByRole('button', { name: text.exportExcel })).toBeDisabled();
    expect(screen.getByRole('link', { name: text.print })).toHaveAttribute('aria-disabled', 'true');
  });

  it('membuka cetakan resmi dengan Akun, periode, dan Pusat Biaya yang dipilih', async () => {
    server.use(signedInAs(reportReader), serveOptions, serveLedger(cashLedger).handler);
    renderApp(
      `/finance/general-ledger?account_id=${cash.id}&date_from=2026-02-01&date_to=2026-03-31&cost_center_id=${bpo.id}&page=2`,
    );

    await screen.findByText('JV/2026/02/0001');
    const link = screen.getByRole('link', { name: text.print });
    expect(link).toHaveAttribute('target', '_blank');
    const at = new URL(link.getAttribute('href') ?? '', window.location.origin);
    expect(at.pathname).toBe('/print/finance/general-ledger');
    expect(Object.fromEntries(at.searchParams.entries())).toEqual({
      account_id: cash.id,
      date_from: '2026-02-01',
      date_to: '2026-03-31',
      cost_center_id: bpo.id,
    });
  });

  // A foot repeats on every sheet, so on paper the closing balance is a row after the last line.
  it.each([
    ['bukan halaman terakhir', '', 0],
    ['halaman terakhir', '&page=2', 1],
  ])('dicetak Ctrl P dari %s daftar', async (_, page, closings) => {
    server.use(
      signedInAs(reportReader),
      serveOptions,
      serveLedger({ ...cashLedger, total: 52 }).handler,
    );
    renderApp(
      `/finance/general-ledger?account_id=${cash.id}&date_from=2026-02-01&date_to=2026-03-31${page}`,
    );
    await screen.findByText('JV/2026/02/0001');
    // Looked up each time: AntD draws the table anew for paper.
    const foot = () => screen.getByRole('table').querySelector('tfoot');
    expect(foot()).not.toBeNull();

    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });

    expect(foot()).toBeNull();
    expect(screen.queryAllByText(text.closingBalance)).toHaveLength(closings);
    if (closings === 1) {
      expect(screen.getByLabelText(text.closingBalance)).toHaveTextContent('8.500.000,50 D');
      expect(screen.getByText(text.closingBalance).closest('tbody')).not.toBeNull();
    }

    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(foot()).not.toBeNull();
  });

  it('meminta Akun lebih dulu, lalu memuat Buku Besar Akun yang dipilih', async () => {
    const ledger = serveLedger(cashLedger);
    server.use(signedInAs(admin), serveOptions, ledger.handler);
    const user = userEvent.setup();
    renderApp('/finance/general-ledger?date_from=2026-02-01&date_to=2026-03-31');

    expect(await screen.findByText(text.chooseAccount)).toBeInTheDocument();
    expect(ledger.queries).toHaveLength(0);

    await user.click(screen.getByRole('combobox', { name: text.accountLabel }));
    await user.click(await screen.findByTitle(text.refLabel('1101', 'Kas')));

    await screen.findByRole('link', { name: 'JV/2026/02/0001' });
    expect(ledger.queries.at(-1)).toMatchObject({ account_id: cash.id, page: '1' });
  });

  it('menandai baris Jurnal Pembalik dan merujuk Jurnal Umum yang dibaliknya', async () => {
    const [february, rentLine] = cashLedger.items;
    if (february === undefined || rentLine === undefined) {
      throw new Error('cash ledger fixture changed');
    }
    // The rent journal voided on 6 March: its reversal puts the cash back.
    const reversal = {
      ...rentLine,
      entry_date: '2026-03-06',
      entry_kind: 'REVERSAL' as const,
      description: 'Salah Akun',
      side: 'DEBIT' as const,
      balance: { amount: '12500000.5', side: 'DEBIT' as const },
    };
    const ledger = serveLedger({ ...cashLedger, items: [february, rentLine, reversal], total: 3 });
    server.use(signedInAs(sourceReader), serveOptions, ledger.handler);
    renderApp(
      `/finance/general-ledger?account_id=${cash.id}&date_from=2026-02-01&date_to=2026-03-31`,
    );

    const reversalRow = (await screen.findByText('Salah Akun')).closest('tr');
    if (reversalRow === null) {
      throw new Error('no reversal row');
    }
    const marked = within(reversalRow);
    expect(marked.getByText(text.reversal)).toBeInTheDocument();
    expect(marked.getByRole('link', { name: 'JV/2026/03/0001' })).toHaveAttribute(
      'href',
      `/finance/manual-journals/${rentJournalId}`,
    );
    // Only the reversal is marked; the line it reverses is not.
    expect(screen.getAllByText(text.reversal)).toHaveLength(1);
  });

  it('menautkan baris Faktur Penjualan ke fakturnya dan membiarkan Jurnal Penutup tanpa tautan', async () => {
    const invoiceId = '0190f1d2-0000-7000-8000-00000000f001';
    const [february] = cashLedger.items;
    if (february === undefined) {
      throw new Error('cash ledger fixture changed');
    }
    const invoiceLine = {
      ...february,
      source_type: 'SALES_INVOICE',
      source_id: invoiceId,
      source_number: 'INV/2026/02/0001',
      description: 'Faktur Penjualan INV/2026/02/0001 - PT Sinar Jaya',
    };
    const closingLine = {
      ...february,
      source_type: 'CLOSING_ENTRY',
      source_id: '0190f1d2-0000-7000-8000-00000000c001',
      source_number: 'CE/2026/0001',
      description: 'Jurnal Penutup TF 2026',
    };
    const ledger = serveLedger({ ...cashLedger, items: [invoiceLine, closingLine], total: 2 });
    server.use(signedInAs(sourceReader), serveOptions, ledger.handler);
    renderApp(
      `/finance/general-ledger?account_id=${cash.id}&date_from=2026-02-01&date_to=2026-03-31`,
    );

    expect(await screen.findByRole('link', { name: 'INV/2026/02/0001' })).toHaveAttribute(
      'href',
      `/sales/invoices/${invoiceId}`,
    );
    expect(screen.getByText('CE/2026/0001')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'CE/2026/0001' })).not.toBeInTheDocument();
    // The number has its own column, so the description does not say it again.
    expect(screen.getByText('Faktur Penjualan - PT Sinar Jaya')).toBeInTheDocument();
  });

  it('menampilkan kolom Pusat Biaya hanya bila ada baris yang memilikinya', async () => {
    const plain = cashLedger.items.map((line) => {
      const copy = { ...line };
      delete copy.cost_center;
      return copy;
    });
    const ledger = serveLedger({ ...cashLedger, items: plain });
    server.use(signedInAs(reportReader), serveOptions, ledger.handler);
    renderApp(
      `/finance/general-ledger?account_id=${cash.id}&date_from=2026-02-01&date_to=2026-03-31`,
    );

    await screen.findByText(plain[0]?.source_number ?? '');
    expect(
      screen.queryByRole('columnheader', { name: text.costCenterLabel }),
    ).not.toBeInTheDocument();
  });

  it('menulis nomor sumber tanpa tautan bagi User yang tidak boleh membuka dokumennya', async () => {
    const ledger = serveLedger(cashLedger);
    server.use(signedInAs(reportReader), serveOptions, ledger.handler);
    renderApp(
      `/finance/general-ledger?account_id=${cash.id}&date_from=2026-02-01&date_to=2026-03-31`,
    );

    expect(await screen.findByText('JV/2026/02/0001')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'JV/2026/02/0001' })).not.toBeInTheDocument();
  });

  it('menyaring per Pusat Biaya dan mengisi rentang bulan ini bila tanggal kosong', async () => {
    const ledger = serveLedger({ ...cashLedger, cost_center: bpo });
    server.use(signedInAs(admin), serveOptions, ledger.handler);
    renderApp(`/finance/general-ledger?account_id=${rent.id}&cost_center_id=${bpo.id}`);

    await screen.findByRole('link', { name: 'JV/2026/03/0001' });
    const query = ledger.queries.at(-1);
    expect(query).toMatchObject({ account_id: rent.id, cost_center_id: bpo.id });
    expect(query?.date_from).toMatch(/^\d{4}-\d{2}-01$/);
    expect(query?.date_to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('menolak rentang tanggal yang terbalik tanpa memanggil server', async () => {
    const ledger = serveLedger(cashLedger);
    server.use(signedInAs(admin), serveOptions, ledger.handler);
    renderApp(
      `/finance/general-ledger?account_id=${cash.id}&date_from=2026-03-31&date_to=2026-03-01`,
    );

    expect(await screen.findByText(text.invalidRange)).toBeInTheDocument();
    await waitFor(() => {
      expect(ledger.queries).toHaveLength(0);
    });
  });

  it('tidak tampil bagi User tanpa journal_entry.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/finance/general-ledger');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.reports, messages.nav.generalLedger),
    ).not.toBeInTheDocument();
  });
});
