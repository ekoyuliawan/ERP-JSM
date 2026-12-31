import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { GeneralLedger, GeneralLedgerLine } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, signedInAs, warehouseStaff } from '../test/auth';
import { bpo, cash, idr } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { captureDownloads, xlsxResponse } from '../test/downloads';
import { pageRule } from '../test/print';
import { http, server } from '../test/server';

const text = messages.reports;
const range = 'date_from=2026-02-01&date_to=2026-02-28';
const path = `/print/finance/general-ledger?account_id=${cash.id}&${range}`;

function line(number: number): GeneralLedgerLine {
  return {
    entry_date: '2026-02-10',
    source_type: 'MANUAL_JOURNAL',
    source_id: '0190f1d2-0000-7000-8000-00000000a002',
    source_number: `JV/2026/02/${String(number).padStart(4, '0')}`,
    entry_kind: 'ORIGINAL',
    description: 'Jasa Februari',
    side: 'DEBIT',
    amount: '1000',
    balance: { amount: String(number * 1000), side: 'DEBIT' },
  };
}

const lines = (count: number) => Array.from({ length: count }, (_, index) => line(index + 1));

function ledgerOf(total: number, closing = String(total * 1000)): GeneralLedger {
  return {
    account: cash,
    currency: idr,
    date_from: '2026-02-01',
    date_to: '2026-02-28',
    opening_balance: { amount: '0' },
    closing_balance: { amount: closing, side: 'DEBIT' },
    total_debit: '0',
    total_credit: '0',
    total,
    items: lines(total),
  };
}

/** Serves what `answer` says of each request, one page of it, as the server pages a ledger. */
function serveLedger(answer: (request: number) => GeneralLedger) {
  const queries: Record<string, string>[] = [];
  const handler = http.get('/api/v1/reports/general-ledger', ({ request, response }) => {
    const query = Object.fromEntries(new URL(request.url).searchParams.entries());
    queries.push(query);
    const ledger = answer(queries.length);
    const size = Number(query.page_size);
    const first = (Number(query.page) - 1) * size;
    return response(200).json({ ...ledger, items: ledger.items.slice(first, first + size) });
  });
  return { handler, queries };
}

const printButton = () => screen.getByRole('button', { name: new RegExp(text.print) });
const bodyRows = () => {
  const table = screen.getByRole('table');
  return within(table)
    .getAllByRole('row')
    .filter((row) => row.closest('tbody') !== null && row.getAttribute('aria-hidden') !== 'true');
};

const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
afterEach(() => {
  print.mockClear();
});

async function expectNotPrintable() {
  await userEvent.setup().click(printButton());
  expect(print).not.toHaveBeenCalled();
}

describe('Cetakan Buku Besar', () => {
  it('memuat semua baris dari halaman 200 berurutan di antara Saldo awal dan Saldo akhir', async () => {
    const ledger = serveLedger(() => ({
      ...ledgerOf(450),
      total_debit: '700000',
      total_credit: '250000',
    }));
    server.use(signedInAs(admin), ledger.handler);
    const user = userEvent.setup();
    renderApp(path);

    await screen.findByText('JV/2026/02/0450');
    expect(ledger.queries.map((query) => [query.page, query.page_size])).toEqual([
      ['1', '200'],
      ['2', '200'],
      ['3', '200'],
    ]);
    const rows = bodyRows();
    expect(rows).toHaveLength(452);
    expect(rows[0]).toHaveTextContent(text.openingBalance);
    expect(rows[1]).toHaveTextContent('JV/2026/02/0001');
    expect(rows.at(-1)).toHaveTextContent(text.closingBalance);
    expect(
      within(rows[451] ?? document.body)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual([text.closingBalance, '700.000,00', '250.000,00', '450.000,00\u00a0D']);
    expect(screen.getAllByText(text.openingBalance)).toHaveLength(1);
    expect(screen.getAllByText(text.closingBalance)).toHaveLength(1);
    // An ordinary row, not a foot: a foot repeats on every sheet.
    expect(screen.getByRole('table').querySelector('tfoot')).toBeNull();
    // Paper has nothing to click.
    expect(screen.queryByRole('link', { name: 'JV/2026/02/0001' })).not.toBeInTheDocument();

    await user.click(printButton());
    expect(print).toHaveBeenCalledOnce();
  }, 30_000);

  it('menulis kop, Akun, periode, mata uang, dan Pusat Biaya yang dipilih', async () => {
    const ledger = serveLedger(() => ({ ...ledgerOf(1), cost_center: bpo }));
    server.use(signedInAs(admin), ledger.handler);
    renderApp(`${path}&cost_center_id=${bpo.id}`);

    await screen.findByText('JV/2026/02/0001');
    expect(screen.getByText(admin.company.legal_name)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: text.generalLedgerTitle }),
    ).toBeInTheDocument();
    expect(screen.getByText(text.printAccount(text.refLabel('1101', 'Kas')))).toBeInTheDocument();
    expect(screen.getByText('1 Februari 2026 s.d. 28 Februari 2026')).toBeInTheDocument();
    expect(screen.getByText(text.printCurrency('IDR'))).toBeInTheDocument();
    expect(screen.getByText(text.printCostCenter(bpo.code, bpo.name))).toBeInTheDocument();
    // Every later sheet says it too: its figures are of that Pusat Biaya alone.
    expect(pageRule()).toContain(
      `1 Februari 2026 s.d. 28 Februari 2026, ${text.printCostCenter(bpo.code, bpo.name)}"`,
    );
    expect(ledger.queries.at(-1)).toMatchObject({ cost_center_id: bpo.id });
  });

  it('belum bisa dicetak sebelum semua halaman terkumpul', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/reports/general-ledger', async ({ request, response }) => {
        if (new URL(request.url).searchParams.get('page') === '2') {
          await delay('infinite');
        }
        return response(200).json({ ...ledgerOf(201), items: lines(200) });
      }),
    );
    renderApp(path);

    await screen.findByRole('button', { name: new RegExp(text.print) });
    await expectNotPrintable();
    expect(screen.queryByText('JV/2026/02/0001')).not.toBeInTheDocument();
  });

  it('mencetak Buku Besar tanpa baris dengan kedua saldonya', async () => {
    server.use(signedInAs(admin), serveLedger(() => ledgerOf(0, '0')).handler);
    renderApp(path);

    expect(await screen.findByText(text.ledgerEmpty)).toBeInTheDocument();
    const rows = bodyRows();
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent(text.openingBalance);
    expect(rows[2]).toHaveTextContent(text.closingBalance);
  });

  it('gagal dimuat di halaman kedua: tidak mencetak sebagian, dan Coba lagi memuat ulang', async () => {
    let fail = true;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/reports/general-ledger', ({ request, response }) => {
        const page = new URL(request.url).searchParams.get('page');
        if (page === '2' && fail) {
          return response.untyped(new HttpResponse(null, { status: 500 }));
        }
        const all = ledgerOf(201);
        return response(200).json({
          ...all,
          items: page === '1' ? all.items.slice(0, 200) : all.items.slice(200),
        });
      }),
    );
    const user = userEvent.setup();
    renderApp(path);

    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await expectNotPrintable();

    fail = false;
    await user.click(screen.getByRole('button', { name: messages.retry }));
    expect(await screen.findByText('JV/2026/02/0201')).toBeInTheDocument();
  }, 30_000);

  it.each([
    ['jumlah barisnya', () => ledgerOf(202)],
    ['saldo akhirnya', () => ledgerOf(201, '999')],
  ])(
    'mengumpulkan ulang sekali bila %s berubah di antara halaman',
    async (_, changed) => {
      // The first page is of 201 lines, every answer after it of the changed ledger.
      const ledger = serveLedger((request) => (request === 1 ? ledgerOf(201) : changed()));
      server.use(signedInAs(admin), ledger.handler);
      renderApp(path);

      const last = changed();
      await screen.findByText(`JV/2026/02/0${String(last.total)}`);
      expect(ledger.queries.map((query) => query.page)).toEqual(['1', '2', '1', '2']);
      expect(bodyRows()).toHaveLength(last.total + 2);
    },
    30_000,
  );

  it('meminta dimuat ulang dan tidak mencetak bila berubah lagi', async () => {
    let settled = false;
    const ledger = serveLedger((request) => ledgerOf(settled ? 201 : 200 + request));
    server.use(signedInAs(admin), ledger.handler);
    const user = userEvent.setup();
    renderApp(path);

    expect(await screen.findByText(text.ledgerChanged)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(ledger.queries).toHaveLength(4);
    await expectNotPrintable();

    settled = true;
    await user.click(screen.getByRole('button', { name: messages.retry }));
    expect(await screen.findByText('JV/2026/02/0201')).toBeInTheDocument();
  }, 30_000);

  it('tidak mencetak lebih dari 5.000 baris: menyebut jumlahnya dan menawarkan Excel', async () => {
    const exports: Record<string, string>[] = [];
    const ledger = serveLedger(() => ({ ...ledgerOf(1), total: 5001 }));
    server.use(
      signedInAs(admin),
      ledger.handler,
      http.get('/api/v1/reports/general-ledger/export', ({ request, response }) => {
        exports.push(Object.fromEntries(new URL(request.url).searchParams.entries()));
        return response.untyped(xlsxResponse('Buku-Besar.xlsx'));
      }),
    );
    const saved = captureDownloads();
    const user = userEvent.setup();
    renderApp(path);

    expect(await screen.findByText(text.ledgerTooLong(5001, 5000))).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(ledger.queries).toHaveLength(1);
    await expectNotPrintable();
    const back = new URL(
      screen.getByRole('link', { name: text.ledgerShortenPeriod }).getAttribute('href') ?? '',
      window.location.origin,
    );
    expect(back.pathname).toBe('/finance/general-ledger');
    expect(Object.fromEntries(back.searchParams.entries())).toEqual({
      account_id: cash.id,
      date_from: '2026-02-01',
      date_to: '2026-02-28',
    });

    await user.click(screen.getByRole('button', { name: text.exportExcel }));
    await waitFor(() => {
      expect(saved).toEqual(['Buku-Besar.xlsx']);
    });
    expect(exports).toEqual([
      { account_id: cash.id, date_from: '2026-02-01', date_to: '2026-02-28' },
    ]);
  });

  it.each([
    ['tanpa Akun', `/print/finance/general-ledger?${range}`, text.chooseAccount],
    [
      'dengan rentang terbalik',
      `/print/finance/general-ledger?account_id=${cash.id}&date_from=2026-02-28&date_to=2026-02-01`,
      text.invalidRange,
    ],
  ])('tidak memanggil server %s', async (_, at, message) => {
    const ledger = serveLedger(() => ledgerOf(1));
    server.use(signedInAs(admin), ledger.handler);
    renderApp(at);

    expect(await screen.findByText(message)).toBeInTheDocument();
    await expectNotPrintable();
    expect(ledger.queries).toHaveLength(0);
  });

  it('menampilkan 403 bagi User tanpa journal_entry.read', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp(path);

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
  });
});
