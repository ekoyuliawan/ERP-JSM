import { screen, within } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { BankReconciliation } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { admin, signedInAs } from '../test/auth';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.bankReconciliations;

const reconciliation: BankReconciliation = {
  id: '0190f1d2-0000-7000-8000-0000000d0001',
  cash_account: {
    id: '0190f1d2-0000-7000-8000-0000000b0001',
    code: 'KAS',
    name: 'Kas Kecil',
    kind: 'CASH',
    account: { id: '0190f1d2-0000-7000-8000-0000000a1101', code: '1101', name: 'Kas' },
  },
  statement_date: '2026-03-31',
  statement_balance: '1000000',
  status: 'COMPLETED',
  book_balance: '499999.5',
  receipts_in_transit: '0',
  payments_in_transit: '500000.5',
  difference: '0',
  lines: [
    {
      id: '0190f1d2-0000-7000-8000-000000c00001',
      entry_date: '2026-03-02',
      source_type: 'MANUAL_JOURNAL',
      source_number: 'JV/2026/03/0001',
      description: 'Setoran Maret',
      side: 'DEBIT',
      amount: '2000000',
      is_ticked: true,
    },
    {
      id: '0190f1d2-0000-7000-8000-000000c00003',
      entry_date: '2026-03-31',
      source_type: 'MANUAL_JOURNAL',
      source_number: 'JV/2026/03/0002',
      description: 'Sewa Maret',
      memo: 'Cek 0042',
      side: 'CREDIT',
      amount: '500000.5',
      is_ticked: false,
    },
  ],
  currency: { code: 'IDR', minor_unit: 2 },
  version: 3,
  completed_by: { id: admin.id, email: admin.email, name: admin.name },
  completed_at: '2026-12-02T03:00:00Z',
  updated_at: '2026-12-02T03:00:00Z',
  updated_by: { id: admin.id, email: admin.email, name: admin.name },
};

describe('Laporan Rekonsiliasi Bank', () => {
  it('memuat saldo rekening koran, saldo buku, mutasi dalam perjalanan, dan selisih', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json(reconciliation),
      ),
    );
    renderApp(`/print/cash-bank/reconciliations/${reconciliation.id}`);

    // The heading also stands while it loads; only the loaded print has the button.
    expect(await screen.findByRole('button', { name: messages.reports.print })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: text.printTitle })).toBeInTheDocument();
    expect(screen.getByText(text.printAccount('KAS', 'Kas Kecil'))).toBeInTheDocument();
    expect(screen.getByText('PT Jaya Sentosa Makmur')).toBeInTheDocument();
    expect(screen.getByText('31 Maret 2026', { exact: false })).toBeInTheDocument();
    const figure = (label: string) =>
      screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent;
    expect(figure(text.statementBalanceLabel)).toBe('1.000.000,00');
    expect(figure(text.bookBalanceLabel)).toBe('499.999,50');
    expect(figure(text.receiptsInTransitLabel)).toBe('0,00');
    expect(figure(text.paymentsInTransitLabel)).toBe('500.000,50');
    expect(figure(text.differenceLabel)).toBe('0,00');

    const inTransit = screen.getByRole('table', { name: text.inTransitTitle });
    expect(within(inTransit).getByText('Cek 0042', { exact: false })).toBeInTheDocument();
    expect(within(inTransit).queryByText('JV/2026/03/0001')).not.toBeInTheDocument();
    expect(within(inTransit).getByText('500.000,50')).toBeInTheDocument();
    expect(document.title).toBe(
      `${text.heading('KAS', 'Kas Kecil', formatDate(reconciliation.statement_date))} · ${messages.appName}`,
    );
  });

  it('tidak mengulang nomor dokumen di Keterangan, yang punya kolomnya sendiri', async () => {
    const number = 'BKK/KAS/2026/03/0001';
    server.use(
      signedInAs(admin),
      http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json({
          ...reconciliation,
          lines: reconciliation.lines.map((line) => ({
            ...line,
            source_number: number,
            description: `Kas Keluar ${number} kepada PT PLN`,
            memo: 'Cek 0042',
            is_ticked: false,
          })),
        }),
      ),
    );
    renderApp(`/print/cash-bank/reconciliations/${reconciliation.id}`);
    await screen.findByRole('button', { name: messages.reports.print });

    const inTransit = screen.getByRole('table', { name: text.inTransitTitle });
    expect(within(inTransit).getAllByText('Kas Keluar kepada PT PLN — Cek 0042')).toHaveLength(2);
    expect(within(inTransit).getAllByText(number)).toHaveLength(2);
  });

  it('tidak mencetak angka lama saat muat ulangnya gagal', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response(200).json(reconciliation),
      ),
    );
    const { queryClient } = renderApp(`/print/cash-bank/reconciliations/${reconciliation.id}`);
    await screen.findByRole('button', { name: messages.reports.print });

    server.use(
      http.get('/api/v1/bank-reconciliations/{bankReconciliationId}', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 500 })),
      ),
    );
    await queryClient.invalidateQueries();

    expect(await screen.findByText(text.loadFailed)).toBeInTheDocument();
    // The heading stays (#252), with no figure under it.
    expect(screen.getByRole('heading', { name: text.printTitle })).toBeInTheDocument();
    expect(screen.queryByText(text.statementBalanceLabel)).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: text.inTransitTitle })).not.toBeInTheDocument();
  });
});
