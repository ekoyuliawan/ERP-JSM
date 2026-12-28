import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { InvoiceHandover } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, company, signedInAs } from '../test/auth';
import {
  awaitingHandover,
  handedInvoice,
  handoverId,
  receivedHandover,
} from '../test/invoiceHandover';
import { kopLines } from '../test/print';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.invoiceHandoverPrint;

async function openPrint(handover: InvoiceHandover) {
  server.use(
    signedInAs(admin),
    http.get('/api/v1/invoice-handovers/{invoiceHandoverId}', ({ response }) =>
      response(200).json(handover),
    ),
  );
  renderApp(`/print/sales/invoice-handovers/${handoverId}`);
  await screen.findByText(handover.number);
}

describe('Cetakan Tanda Terima Faktur', () => {
  it('memuat kop, faktur, setiap kelengkapan, dan dua kolom tanda tangan', async () => {
    await openPrint(awaitingHandover({ other_enclosures: 'Surat jalan', notes: 'Lewat kurir' }));

    expect(kopLines()).toContain(company.legal_name);
    const table = screen.getByRole('table', { name: text.invoicesTitle });
    expect(within(table).getByText(handedInvoice.number)).toBeInTheDocument();
    expect(within(table).getByText(handedInvoice.tax_invoice_number)).toBeInTheDocument();
    // Faktur and Faktur Pajak are ticked, the other three are not.
    expect(screen.getAllByRole('img', { name: text.ticked })).toHaveLength(2);
    expect(screen.getAllByRole('img', { name: text.notTicked })).toHaveLength(3);
    expect(screen.getByText(text.otherEnclosures('Surat jalan'))).toBeInTheDocument();
    expect(screen.getByText(text.notes('Lewat kurir'))).toBeInTheDocument();
    expect(screen.getByText(text.handedOverBy)).toBeInTheDocument();
    expect(screen.getByText(text.receivedBy)).toBeInTheDocument();
    expect(screen.queryByText(text.cancelled)).not.toBeInTheDocument();
  });

  it('mengisi nama dan tanggal penerima bila penerimaannya sudah dicatat', async () => {
    await openPrint(receivedHandover());

    expect(screen.getByText('Ibu Rina')).toBeInTheDocument();
    expect(screen.getByText('17 Mar 2026')).toBeInTheDocument();
  });

  it('menandai yang dibatalkan dan faktur yang di-Void', async () => {
    await openPrint(
      awaitingHandover({
        status: 'CANCELLED',
        invoices: [{ ...handedInvoice, status: 'VOIDED' }],
        total: '0',
      }),
    );

    expect(screen.getByText(text.cancelled)).toBeInTheDocument();
    expect(screen.getByText(`${handedInvoice.number} ${text.voidedInvoice}`)).toBeInTheDocument();
  });
});
