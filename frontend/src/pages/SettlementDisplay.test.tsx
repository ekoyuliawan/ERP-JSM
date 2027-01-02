import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { Me, Settlement } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, openingReceivables, salesInvoices } from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import { amountText } from '../test/amount';
import { chooseAction } from '../test/cycle';
import { openingReceivable, salesInvoice } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { figure } from '../test/sheet';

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
  pending_payments: [],
};
const unpaid: Settlement = {
  outstanding: '377502.79',
  status: 'UNPAID',
  payments: [],
  credit_notes: [],
  pending_payments: [],
};

function serveInvoice(invoice: ReturnType<typeof salesInvoice.posted>) {
  return http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
    response(200).json(invoice),
  );
}

/** Another receipt still Diajukan that names the invoice. */
const waiting = (settled: string, approved = true) => ({
  customer_payment_id: '0190f1d2-0000-7000-8000-00000000f105',
  draft_code: 'DRAFT-0005',
  approved,
  settled,
});

describe('Pelunasan Faktur Penjualan', () => {
  it('menyebut penerimaan yang masih diajukan di bawah yang diposting, dengan tautan dan statusnya', async () => {
    const settlement: Settlement = { ...unpaid, pending_payments: [waiting('377502.79')] };
    server.use(signedInAs(admin), serveInvoice(salesInvoice.posted({ settlement })));
    renderApp(`/sales/invoices/${salesInvoice.draft().id}`);
    await screen.findByRole('heading', { name: invoiceCycle.detailTitle('INV/2026/03/0001') });

    const section = within(screen.getByRole('region', { name: messages.customerPayments.title }));
    expect(section.getByText(text.noPayments)).toBeInTheDocument();
    const link = section.getByRole('link', { name: 'DRAFT-0005' });
    expect(link).toHaveAttribute(
      'href',
      '/sales/customer-payments/0190f1d2-0000-7000-8000-00000000f105',
    );
    expect(link.closest('li')).toHaveTextContent(
      `${text.waiting(messages.sourceDocument('').approvedLabel)}377.502,79`,
    );
    // What is left does not move for it.
    expect(screen.getByRole('group', { name: text.outstandingLabel })).toHaveTextContent(
      '377.502,79',
    );
  });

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

  const refusal =
    'Faktur INV/2026/03/0001 sudah dilunasi Penerimaan Pelanggan PP/BCA/2026/03/0001; void penerimaannya lebih dulu';
  const refuseVoid = http.post('/api/v1/sales-invoices/{salesInvoiceId}/void', ({ response }) =>
    response(422).json({
      type: 'about:blank',
      title: 'Unprocessable Entity',
      status: 422,
      code: 'DOCUMENT_SETTLED',
      errors: [{ field: 'customer_payment', code: 'DOCUMENT_SETTLED', message: refusal }],
    }),
  );

  /** Opens the posted invoice as `me` and chooses its Void. */
  async function chooseVoid(me: Me = admin) {
    server.use(signedInAs(me));
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${salesInvoice.draft().id}`);
    await screen.findByRole('heading', { name: invoiceCycle.detailTitle('INV/2026/03/0001') });
    await chooseAction(user, invoiceCycle.void);
    return user;
  }

  const sendVoid = async (user: UserEvent) => {
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah harga');
    await user.click(within(dialog).getByRole('button', { name: invoiceCycle.confirmVoid }));
  };

  const blocked = () => screen.findByRole('dialog', { name: messages.salesInvoices.voidPaidTitle });

  it('menampilkan alasan void ditolak karena Penerimaan Pelanggan yang melunasinya', async () => {
    server.use(serveInvoice(salesInvoice.posted({ settlement: unpaid })), refuseVoid);
    const user = await chooseVoid();

    await sendVoid(user);

    expect(await within(screen.getByRole('dialog')).findByText(refusal)).toBeInTheDocument();
  });

  it('menjelaskan dua jalan keluar, tanpa isian void, bila faktur sudah menerima pelunasan', async () => {
    server.use(serveInvoice(salesInvoice.posted({ settlement: partial })));
    await chooseVoid();

    const dialog = within(await blocked());
    expect(dialog.getByText(messages.salesInvoices.voidPaidHelp)).toBeInTheDocument();
    expect(dialog.getByRole('link', { name: 'PP/BCA/2026/03/0001' })).toHaveAttribute(
      'href',
      `/sales/customer-payments/${paymentId}`,
    );
    expect(dialog.queryByLabelText(messages.voidForm.reasonLabel)).not.toBeInTheDocument();
  });

  it('tidak menyarankan Nota Kredit bila tidak ada lagi yang bisa dikurangi', async () => {
    const lines = salesInvoice
      .draft()
      .lines.map((line) => ({ ...line, cancelled: line.amount ?? '0' }));
    server.use(serveInvoice(salesInvoice.posted({ settlement: partial, lines })));
    await chooseVoid();

    const dialog = within(await blocked());
    expect(dialog.getByText(messages.salesInvoices.voidPaidNothingLeftHelp)).toBeInTheDocument();
    expect(dialog.queryByText(messages.salesInvoices.voidPaidHelp)).not.toBeInTheDocument();
  });

  it('menyebut Nota Kreditnya juga harus di-Void bila faktur sudah punya Nota Kredit', async () => {
    const settlement: Settlement = {
      ...partial,
      credit_notes: [
        {
          credit_note_id: '0190f1d2-0000-7000-8000-00000000f301',
          number: 'NK/2026/03/0001',
          document_date: '2026-03-20',
          total: '2000',
          reduction: '2000',
        },
      ],
    };
    server.use(serveInvoice(salesInvoice.posted({ settlement })));
    await chooseVoid();

    const dialog = within(await blocked());
    expect(dialog.getByText(messages.salesInvoices.voidPaidNotesHelp)).toBeInTheDocument();
    expect(dialog.getByRole('link', { name: 'NK/2026/03/0001' })).toHaveAttribute(
      'href',
      '/sales/credit-notes/0190f1d2-0000-7000-8000-00000000f301',
    );
  });

  it('membuka form Nota Kredit faktur itu dari penjelasannya', async () => {
    server.use(serveInvoice(salesInvoice.posted({ settlement: partial })));
    const user = await chooseVoid();

    const way = within(await blocked()).getByRole('link', { name: messages.creditNotes.create });
    expect(way).toHaveAttribute(
      'href',
      `/sales/credit-notes/new?sales_invoice_id=${salesInvoice.draft().id}`,
    );
    await user.click(way);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/sales/credit-notes/new');
    });
    expect(window.location.search).toBe(`?sales_invoice_id=${salesInvoice.draft().id}`);
  });

  it('tidak menawarkan Nota Kredit kepada yang tidak boleh membuatnya', async () => {
    server.use(serveInvoice(salesInvoice.posted({ settlement: partial })));
    await chooseVoid({
      ...admin,
      permissions: admin.permissions.filter((permission) => permission !== 'credit_note.create'),
    });

    expect(
      within(await blocked()).queryByRole('link', { name: messages.creditNotes.create }),
    ).not.toBeInTheDocument();
  });

  it('kembali ke Aksi lain sesudah penjelasannya ditutup', async () => {
    server.use(serveInvoice(salesInvoice.posted({ settlement: partial })));
    const user = await chooseVoid();

    // Nothing was begun to be cancelled: the explanation is closed (#777).
    await user.click(within(await blocked()).getByText(invoiceCycle.close));

    expect(
      screen.getByRole('button', { name: messages.sourceDocument('').moreActions }),
    ).toHaveFocus();
  });

  it('beralih ke penjelasan itu bila penerimaannya diposting sesudah halaman dibuka', async () => {
    let settlement = unpaid;
    server.use(
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(salesInvoice.posted({ settlement })),
      ),
      refuseVoid,
    );
    const user = await chooseVoid();
    settlement = partial;

    await sendVoid(user);

    expect(await blocked()).toBeInTheDocument();
  });
});

describe('Pelunasan Saldo Awal Piutang', () => {
  const base = openingReceivable.draft();
  const [first, second] = base.lines;
  if (first === undefined || second === undefined) {
    throw new Error('the fixture has two old invoices');
  }

  const openPosted = async (settlements: readonly [Settlement, Settlement]) => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/opening-receivables/{openingReceivableId}', ({ response }) =>
        response(200).json(
          openingReceivable.posted({
            lines: [
              { ...first, settlement: settlements[0] },
              { ...second, settlement: settlements[1] },
            ],
          }),
        ),
      ),
    );
    renderApp(`/sales/opening-receivables/${base.id}`);
    await screen.findByRole('heading', { name: openingCycle.detailTitle('SAP/2026/0001') });
  };

  const row = (invoiceNumber: string) =>
    within(screen.getByText(invoiceNumber, { selector: 'td span' }).closest('tr') ?? document.body);

  const receipts = () =>
    within(screen.getByRole('region', { name: messages.customerPayments.title }));

  it('menampilkan sisa dan status di setiap faktur lama, dan sisa seluruhnya di kepala', async () => {
    await openPosted([
      { ...partial, outstanding: '13220000' },
      { ...unpaid, outstanding: '5000000.5' },
    ]);

    expect(row('INV-2025/0412').getByText(amountText('13.220.000,00'))).toBeInTheDocument();
    expect(row('INV-2025/0412').getByText(text.status.PARTIAL)).toBeInTheDocument();
    expect(row('FP-0099').getByText(text.status.UNPAID)).toBeInTheDocument();
    expect(figure(text.outstandingLabel)).toHaveTextContent('18.220.000,50');
    const link = receipts().getByRole('link', { name: 'PP/BCA/2026/03/0001' });
    expect(link).toHaveAttribute('href', `/sales/customer-payments/${paymentId}`);
    expect(link.closest('li')).toHaveTextContent(
      'PP/BCA/2026/03/000131 Mar 2026100.000,00INV-2025/0412',
    );
  });

  it('menulis satu Penerimaan Pelanggan sekali, dengan jumlahnya dan bagian tiap faktur lama', async () => {
    const paid = (settled: string): Settlement => ({
      ...partial,
      payments: partial.payments.map((payment) => ({ ...payment, settled })),
    });
    await openPosted([paid('100000'), paid('50000.5')]);

    const entries = receipts().getAllByRole('listitem');
    expect(entries.map((entry) => entry.textContent)).toEqual([
      'PP/BCA/2026/03/000131 Mar 2026150.000,50INV-2025/0412: 100.000,00FP-0099: 50.000,50',
    ]);
  });

  it('menyebut sekali penerimaan yang masih diajukan, dengan bagian tiap faktur lama', async () => {
    await openPosted([
      { ...unpaid, pending_payments: [waiting('100000', false)] },
      { ...unpaid, pending_payments: [waiting('50000.5', false)] },
    ]);

    expect(receipts().getByText(text.noOldInvoicePayments)).toBeInTheDocument();
    expect(receipts().getByRole('listitem').textContent).toBe(
      `DRAFT-0005${text.waiting(messages.documentStatus.SUBMITTED)}150.000,50INV-2025/0412: 100.000,00FP-0099: 50.000,50`,
    );
  });

  it('menulis bahwa belum ada penerimaan bila tidak satu faktur lama pun dilunasi', async () => {
    await openPosted([unpaid, unpaid]);

    expect(receipts().getByText(text.noOldInvoicePayments)).toBeInTheDocument();
  });

  it('tidak menampilkan pelunasan sebelum diposting', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/opening-receivables/{openingReceivableId}', ({ response }) =>
        response(200).json(base),
      ),
    );
    renderApp(`/sales/opening-receivables/${base.id}`);
    await screen.findByRole('heading', { name: openingCycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByText(text.status.UNPAID)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('columnheader', { name: text.outstandingLabel }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: messages.customerPayments.title }),
    ).not.toBeInTheDocument();
  });
});
