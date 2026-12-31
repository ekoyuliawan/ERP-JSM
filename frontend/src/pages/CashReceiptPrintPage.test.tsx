import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { CashReceipt } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cashReceiptReader, company, signedInAs } from '../test/auth';
import { approvedBy, cashReceipt } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.cashReceiptPrint;
const posted = cashReceipt.posted({ notes: 'Rekening koran Desember' });

async function openPrint(document: CashReceipt) {
  server.use(
    signedInAs(cashReceiptReader),
    http.get('/api/v1/cash-receipts/{cashReceiptId}', ({ response }) =>
      response(200).json(document),
    ),
  );
  renderApp(`/print/cash-bank/receipts/${document.id}`);
  // The heading also stands while it loads; only the loaded print has the button.
  await screen.findByRole('button', { name: messages.reports.print });
  return screen.getByRole('heading', { name: text.title });
}

/** The value next to a label in the voucher's heading block. */
function valueOf(label: string): string | null {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent ?? null;
}

describe('Cetak Bukti Kas Masuk', () => {
  it('mencetak kop, rekening, pemberi, baris per sisi, total bersih, terbilang, dan tanda tangan', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const user = userEvent.setup();
    await openPrint(posted);

    const kop = screen.getByRole('banner');
    expect(within(kop).getByText(company.legal_name)).toBeInTheDocument();
    expect(within(kop).getByText(messages.reports.printNpwp(company.npwp))).toBeInTheDocument();
    expect(valueOf(text.numberLabel)).toBe('BKM/BCA/2026/12/0001');
    expect(valueOf(text.dateLabel)).toBe('10 Des 2026');
    expect(valueOf(text.cashAccountLabel)).toBe('BCA — Bank BCA Operasional');
    expect(valueOf(text.payerLabel)).toBe('Bank BCA');
    expect(valueOf(text.referenceLabel)).toBe('REK-001');
    expect(valueOf(text.notesLabel)).toBe('Rekening koran Desember');

    const jasaGiroRow = screen.getByText('Jasa giro Desember').closest('tr');
    const taxRow = screen.getByText('Pajak jasa giro').closest('tr');
    if (jasaGiroRow === null || taxRow === null) {
      throw new Error('no printed line');
    }
    expect(
      within(jasaGiroRow)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['1', '4101 — Pendapatan Jasa', 'BPO', 'Jasa giro Desember', '', '250.000,00']);
    expect(
      within(taxRow)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['2', '6101 — Beban Gaji', '', 'Pajak jasa giro', '50.000,00', '']);
    expect(screen.getByText(text.netTotalLabel).closest('tr')).toHaveTextContent('200.000,00');
    expect(screen.getByText(text.inWords('Dua ratus ribu rupiah'))).toBeInTheDocument();
    expect(screen.getAllByText(/ oleh$/).map((role) => role.textContent)).toEqual([
      'Dibuat oleh',
      'Disetujui oleh',
      'Disetor oleh',
      'Diterima oleh',
    ]);
    expect(screen.queryByText(text.voided)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: messages.reports.print }));
    expect(print).toHaveBeenCalledOnce();
    print.mockRestore();
  });

  it('mencetak nama penyetuju di kolom Disetujui oleh, dan hanya di situ', async () => {
    await openPrint(approvedBy(cashReceipt.posted(), 'Ratna Wulandari'));

    expect(screen.getByText(text.approvedBy).parentElement).toHaveTextContent('Ratna Wulandari');
    expect(screen.getAllByText('Ratna Wulandari')).toHaveLength(1);
  });

  it('membiarkan kolom Disetujui oleh kosong tanpa persetujuan', async () => {
    await openPrint(cashReceipt.posted());

    expect(screen.getByText(text.approvedBy).parentElement?.textContent).toBe(text.approvedBy);
  });

  it('menandai Kas Masuk yang di-void', async () => {
    await openPrint(cashReceipt.voided());

    expect(screen.getByText(text.voided)).toBeInTheDocument();
  });

  it('menolak mencetak Kas Masuk yang belum diposting', async () => {
    server.use(
      signedInAs(cashReceiptReader),
      http.get('/api/v1/cash-receipts/{cashReceiptId}', ({ response }) =>
        response(200).json(cashReceipt.submitted()),
      ),
    );
    renderApp(`/print/cash-bank/receipts/${cashReceipt.draft().id}`);

    expect(await screen.findByText(text.notPrintable)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: text.title })).not.toBeInTheDocument();
  });
});
