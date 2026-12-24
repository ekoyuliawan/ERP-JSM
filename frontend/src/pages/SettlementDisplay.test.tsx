import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { Settlement } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, openingReceivables, salesInvoices } from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import { chooseAction } from '../test/cycle';
import { openingReceivable, salesInvoice } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.settlement;
const invoiceCycle = cycleText(salesInvoices);
const openingCycle = cycleText(openingReceivables);

const paymentId = '0190f1d2-0000-7000-8000-00000000f101';
const partial: Settlement = {
  outstanding: '277502.79',
  status: 'PARTIAL',
  payments: [
    {
      customer_payment_id: paymentId,
      number: 'PP/BCA/2026/03/0001',
      document_date: '2026-03-31',
      settled: '100000',
    },
  ],
  credit_notes: [],
};
const unpaid: Settlement = {
  outstanding: '377502.79',
  status: 'UNPAID',
  payments: [],
  credit_notes: [],
};

function serveInvoice(invoice: ReturnType<typeof salesInvoice.posted>) {
  return http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
    response(200).json(invoice),
  );
}

describe('Pelunasan Faktur Penjualan', () => {
  it('menampilkan sisa, status, dan Penerimaan Pelanggan yang melunasinya sebagai tautan', async () => {
    server.use(signedInAs(admin), serveInvoice(salesInvoice.posted({ settlement: partial })));
    renderApp(`/sales/invoices/${salesInvoice.draft().id}`);
    await screen.findByRole('heading', { name: invoiceCycle.detailTitle('INV/2026/03/0001') });

    expect(screen.getByRole('group', { name: text.outstandingLabel })).toHaveTextContent(
      '277.502,79',
    );
    expect(screen.getByText(text.status.PARTIAL)).toBeInTheDocument();
    const section = within(screen.getByRole('region', { name: messages.customerPayments.title }));
    const link = section.getByRole('link', { name: 'PP/BCA/2026/03/0001' });
    expect(link).toHaveAttribute('href', `/sales/customer-payments/${paymentId}`);
    expect(link.closest('li')).toHaveTextContent('31 Mar 2026100.000,00');
  });

  it('menulis tiap Penerimaan Pelanggan dan Nota Kredit sebagai satu baris: tautan nomornya, tanggal, dan nilainya', async () => {
    const note = (suffix: string, total: string, reduction: string) => ({
      credit_note_id: `0190f1d2-0000-7000-8000-00000000f3${suffix}`,
      number: `NK/2026/03/00${suffix}`,
      document_date: '2026-03-20',
      total,
      reduction,
    });
    const settlement: Settlement = {
      ...partial,
      payments: [
        ...partial.payments,
        {
          customer_payment_id: '0190f1d2-0000-7000-8000-00000000f102',
          number: 'PP/BCA/2026/04/0001',
          document_date: '2026-04-01',
          settled: '50000.5',
        },
      ],
      // The first took all of its Total off the invoice; only 1.000 of the second was still owed.
      credit_notes: [note('01', '2000', '2000'), note('02', '3000', '1000')],
    };
    server.use(signedInAs(admin), serveInvoice(salesInvoice.posted({ settlement })));
    renderApp(`/sales/invoices/${salesInvoice.draft().id}`);
    await screen.findByRole('heading', { name: invoiceCycle.detailTitle('INV/2026/03/0001') });

    const rows = [messages.customerPayments.title, messages.creditNotes.title].flatMap((name) =>
      within(screen.getByRole('region', { name }))
        .getAllByRole('link')
        .map((link) => [link.getAttribute('href'), link.closest('li')?.textContent]),
    );
    expect(rows).toEqual([
      [`/sales/customer-payments/${paymentId}`, 'PP/BCA/2026/03/000131 Mar 2026100.000,00'],
      [
        '/sales/customer-payments/0190f1d2-0000-7000-8000-00000000f102',
        'PP/BCA/2026/04/00011 Apr 202650.000,50',
      ],
      [
        '/sales/credit-notes/0190f1d2-0000-7000-8000-00000000f301',
        'NK/2026/03/000120 Mar 20262.000,00',
      ],
      [
        '/sales/credit-notes/0190f1d2-0000-7000-8000-00000000f302',
        `NK/2026/03/000220 Mar 20263.000,00${text.reducedInvoice('1.000,00')}`,
      ],
    ]);
  });

  it('menandai faktur yang belum diterima uangnya sebagai Belum lunas', async () => {
    server.use(signedInAs(admin), serveInvoice(salesInvoice.posted({ settlement: unpaid })));
    renderApp(`/sales/invoices/${salesInvoice.draft().id}`);
    await screen.findByRole('heading', { name: invoiceCycle.detailTitle('INV/2026/03/0001') });

    expect(screen.getByText(text.status.UNPAID)).toBeInTheDocument();
    const section = within(screen.getByRole('region', { name: messages.customerPayments.title }));
    expect(section.getByText(text.noPayments)).toBeInTheDocument();
  });

  it('tidak menampilkan pelunasan sebelum faktur diposting', async () => {
    server.use(signedInAs(admin), serveInvoice(salesInvoice.draft()));
    renderApp(`/sales/invoices/${salesInvoice.draft().id}`);
    await screen.findByRole('heading', { name: invoiceCycle.detailTitle('DRAFT-0001') });

    for (const name of [messages.customerPayments.title, messages.creditNotes.title]) {
      expect(screen.queryByRole('region', { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('group', { name: text.outstandingLabel })).not.toBeInTheDocument();
  });

  it('menampilkan alasan void ditolak karena Penerimaan Pelanggan yang melunasinya', async () => {
    server.use(
      signedInAs(admin),
      serveInvoice(salesInvoice.posted({ settlement: partial })),
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/void', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'DOCUMENT_SETTLED',
          errors: [
            {
              field: 'customer_payment',
              code: 'DOCUMENT_SETTLED',
              message:
                'Faktur INV/2026/03/0001 sudah dilunasi Penerimaan Pelanggan PP/BCA/2026/03/0001; void penerimaannya lebih dulu',
            },
          ],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${salesInvoice.draft().id}`);
    await screen.findByRole('heading', { name: invoiceCycle.detailTitle('INV/2026/03/0001') });

    await chooseAction(user, invoiceCycle.void);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah harga');
    await user.click(within(dialog).getByRole('button', { name: invoiceCycle.confirmVoid }));

    expect(
      await within(dialog).findByText(
        /sudah dilunasi Penerimaan Pelanggan PP\/BCA\/2026\/03\/0001/,
      ),
    ).toBeInTheDocument();
  });
});

describe('Pelunasan Saldo Awal Piutang', () => {
  it('menampilkan sisa, status, dan penerimaan di setiap faktur lama setelah diposting', async () => {
    const base = openingReceivable.draft();
    const [first, second] = base.lines;
    if (first === undefined || second === undefined) {
      throw new Error('the fixture has two old invoices');
    }
    server.use(
      signedInAs(admin),
      http.get('/api/v1/opening-receivables/{openingReceivableId}', ({ response }) =>
        response(200).json(
          openingReceivable.posted({
            lines: [
              { ...first, settlement: { ...partial, outstanding: '13220000' } },
              { ...second, settlement: { ...unpaid, outstanding: '5000000.5' } },
            ],
          }),
        ),
      ),
    );
    renderApp(`/sales/opening-receivables/${base.id}`);
    await screen.findByRole('heading', { name: openingCycle.detailTitle('SAP/2026/0001') });

    const paid = screen.getByText('INV-2025/0412').closest('tr');
    const open = screen.getByText('FP-0099').closest('tr');
    if (paid === null || open === null) {
      throw new Error('no old invoice row');
    }
    expect(within(paid).getByText('13.220.000,00')).toBeInTheDocument();
    expect(within(paid).getByText(text.status.PARTIAL)).toBeInTheDocument();
    expect(within(paid).getByRole('link', { name: 'PP/BCA/2026/03/0001' })).toBeInTheDocument();
    expect(within(open).getByText(text.status.UNPAID)).toBeInTheDocument();
    expect(within(open).getByText(text.noPayments)).toBeInTheDocument();
  });

  it('tidak menampilkan kolom pelunasan sebelum diposting', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/opening-receivables/{openingReceivableId}', ({ response }) =>
        response(200).json(openingReceivable.draft()),
      ),
    );
    renderApp(`/sales/opening-receivables/${openingReceivable.draft().id}`);
    await screen.findByRole('heading', { name: openingCycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByText(text.statusLabel)).not.toBeInTheDocument();
  });
});
