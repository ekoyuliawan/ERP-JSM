import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { CashDisbursement } from '../lib/api/client';
import { messages } from '../lib/messages';
import { company, cashDisbursementReader, signedInAs } from '../test/auth';
import { approvedBy, cashDisbursement } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.cashDisbursementPrint;
const posted = cashDisbursement.posted({ notes: 'Termin akhir' });

async function openPrint(document: CashDisbursement) {
  server.use(
    signedInAs(cashDisbursementReader),
    http.get('/api/v1/cash-disbursements/{cashDisbursementId}', ({ response }) =>
      response(200).json(document),
    ),
  );
  renderApp(`/print/cash-bank/disbursements/${document.id}`);
  // The heading also stands while it loads; only the loaded print has the button.
  await screen.findByRole('button', { name: messages.reports.print });
  return screen.getByRole('heading', { name: text.title });
}

/** The value next to a label in the voucher's heading block. */
function valueOf(label: string): string | null {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent ?? null;
}

describe('Cetak Bukti Kas Keluar', () => {
  it('mencetak kop, rekening, penerima, baris per sisi, total bersih, terbilang, dan tanda tangan', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const user = userEvent.setup();
    await openPrint(posted);

    const kop = screen.getByRole('banner');
    expect(within(kop).getByText(company.legal_name)).toBeInTheDocument();
    expect(within(kop).getByText(messages.reports.printNpwp(company.npwp))).toBeInTheDocument();
    expect(valueOf(text.numberLabel)).toBe('BKK/BCA/2026/12/0001');
    expect(valueOf(text.dateLabel)).toBe('10 Des 2026');
    expect(valueOf(text.cashAccountLabel)).toBe('BCA — Bank BCA Operasional');
    expect(valueOf(text.payeeLabel)).toBe('PT Graha Sewa');
    expect(valueOf(text.referenceLabel)).toBe('CEK-001');
    expect(valueOf(text.notesLabel)).toBe('Termin akhir');

    const rentRow = screen.getByText('Sewa Desember').closest('tr');
    const discountRow = screen.getByText('Potongan sewa').closest('tr');
    if (rentRow === null || discountRow === null) {
      throw new Error('no printed line');
    }
    expect(
      within(rentRow)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['1', '6201 — Beban Sewa', 'BPO', 'Sewa Desember', '1.500.000,50', '']);
    expect(
      within(discountRow)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['2', '6201 — Beban Sewa', '', 'Potongan sewa', '', '500.000,00']);
    expect(screen.getByText(text.netTotalLabel).closest('tr')).toHaveTextContent('1.000.000,50');
    expect(
      screen.getByText(text.inWords('Satu juta rupiah dan lima puluh sen')),
    ).toBeInTheDocument();
    for (const role of [text.preparedBy, text.approvedBy, text.receivedBy]) {
      expect(screen.getByText(role)).toBeInTheDocument();
    }
    expect(screen.queryByText(text.voided)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: messages.reports.print }));
    expect(print).toHaveBeenCalledOnce();
    print.mockRestore();
  });

  it('mencetak nama penyetuju di kolom Disetujui oleh, dan hanya di situ', async () => {
    await openPrint(approvedBy(cashDisbursement.posted(), 'Ratna Wulandari'));

    expect(screen.getByText(text.approvedBy).parentElement).toHaveTextContent('Ratna Wulandari');
    expect(screen.getAllByText('Ratna Wulandari')).toHaveLength(1);
  });

  it('membiarkan kolom Disetujui oleh kosong tanpa persetujuan', async () => {
    await openPrint(cashDisbursement.posted());

    expect(screen.getByText(text.approvedBy).parentElement?.textContent).toBe(text.approvedBy);
  });

  it('menandai Kas Keluar yang di-void', async () => {
    await openPrint(cashDisbursement.voided());

    expect(screen.getByText(text.voided)).toBeInTheDocument();
  });

  it('menolak mencetak Kas Keluar yang belum diposting', async () => {
    server.use(
      signedInAs(cashDisbursementReader),
      http.get('/api/v1/cash-disbursements/{cashDisbursementId}', ({ response }) =>
        response(200).json(cashDisbursement.submitted()),
      ),
    );
    renderApp(`/print/cash-bank/disbursements/${cashDisbursement.draft().id}`);

    expect(await screen.findByText(text.notPrintable)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: text.title })).not.toBeInTheDocument();
  });
});
