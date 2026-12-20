import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { CustomerPayment } from '../lib/api/client';
import { messages } from '../lib/messages';
import { company, customerPaymentReader, signedInAs } from '../test/auth';
import { customerPayment } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.customerPaymentPrint;
const posted = customerPayment.posted({ notes: 'Pelunasan Desember' });

async function openPrint(document: CustomerPayment) {
  server.use(
    signedInAs(customerPaymentReader),
    http.get('/api/v1/customer-payments/{customerPaymentId}', ({ response }) =>
      response(200).json(document),
    ),
  );
  renderApp(`/print/sales/customer-payments/${document.id}`);
  return screen.findByRole('heading', { name: text.title });
}

/** The value next to a label in the proof's heading block. */
function valueOf(label: string): string | null {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent ?? null;
}

describe('Cetak Bukti Penerimaan Pelanggan', () => {
  it('mencetak kop, Pelanggan, rekening, setiap faktur yang dilunasi, Tunai diterima, terbilang, dan tanda tangan', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const user = userEvent.setup();
    await openPrint(posted);

    const kop = screen.getByRole('banner');
    expect(within(kop).getByText(company.legal_name)).toBeInTheDocument();
    expect(within(kop).getByText(messages.reports.printNpwp(company.npwp))).toBeInTheDocument();
    expect(valueOf(text.numberLabel)).toBe('PP/BCA/2026/12/0001');
    expect(valueOf(text.dateLabel)).toBe('10 Des 2026');
    expect(valueOf(text.customerLabel)).toBe('SINAR — PT Sinar Jaya');
    expect(valueOf(text.cashAccountLabel)).toBe('BCA — Bank BCA Operasional');
    expect(valueOf(text.referenceLabel)).toBe('TRF-001');
    expect(valueOf(text.notesLabel)).toBe('Pelunasan Desember');

    const salesRow = screen.getByText('INV/2026/12/0001').closest('tr');
    const oldRow = screen.getByText('INV-2025/0412').closest('tr');
    if (salesRow === null || oldRow === null) {
      throw new Error('no printed allocation');
    }
    expect(
      within(salesRow)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['1', 'INV/2026/12/0001', '1 Des 2026', '31 Des 2026', '600.000,00']);
    expect(
      within(oldRow)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['2', 'INV-2025/0412', '20 Nov 2025', '20 Des 2025', '400.000,00']);
    expect(screen.getByText(text.cashReceivedLabel).closest('tr')).toHaveTextContent(
      '1.000.000,00',
    );
    expect(screen.getByText(text.inWords('Satu juta rupiah'))).toBeInTheDocument();
    for (const role of [text.preparedBy, text.approvedBy, text.receivedBy]) {
      expect(screen.getByText(role)).toBeInTheDocument();
    }
    expect(screen.queryByText(text.voided)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: messages.reports.print }));
    expect(print).toHaveBeenCalledOnce();
    print.mockRestore();
  });

  it('menandai Penerimaan Pelanggan yang di-void', async () => {
    await openPrint(customerPayment.voided());

    expect(screen.getByText(text.voided)).toBeInTheDocument();
  });

  it('menolak mencetak Penerimaan Pelanggan yang belum diposting', async () => {
    server.use(
      signedInAs(customerPaymentReader),
      http.get('/api/v1/customer-payments/{customerPaymentId}', ({ response }) =>
        response(200).json(customerPayment.submitted()),
      ),
    );
    renderApp(`/print/sales/customer-payments/${customerPayment.draft().id}`);

    expect(await screen.findByText(text.notPrintable)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: text.title })).not.toBeInTheDocument();
  });
});
