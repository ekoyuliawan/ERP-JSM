import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { Me, SalesInvoice } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, salesInvoiceReader, signedInAs } from '../test/auth';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.salesInvoices;
const idr = { code: 'IDR', minor_unit: 2 };
const sinar = { id: '0190f1d2-0000-7000-8000-0000000c0001', code: 'SINAR', name: 'PT Sinar Jaya' };
const ppn12 = { id: '0190f1d2-0000-7000-8000-0000000d0012', code: 'PPN12', name: 'PPN 12%' };
const jasa = { id: '0190f1d2-0000-7000-8000-0000000b0001', code: 'JASA', name: 'Jasa Outsourcing' };
const reimb = { id: '0190f1d2-0000-7000-8000-0000000b0002', code: 'REIMB', name: 'Reimbursement' };
const bpo = { id: '0190f1d2-0000-7000-8000-00000000c001', code: 'BPO', name: 'Business Process' };
const revenue = {
  id: '0190f1d2-0000-7000-8000-0000000a4101',
  code: '4101',
  name: 'Pendapatan Jasa',
};
const other = { id: '0190f1d2-0000-7000-8000-0000000a4102', code: '4102', name: 'Pendapatan Lain' };
const invoiceId = '0190f1d2-0000-7000-8000-00000000f001';

const draft: SalesInvoice = {
  id: invoiceId,
  draft_code: 'DRAFT-0001',
  status: 'DRAFT',
  customer: sinar,
  invoice_date: '2026-03-10',
  due_date: '2026-04-09',
  customer_reference: 'PO-77',
  notes: 'Tagihan Maret',
  currency: idr,
  exchange_rate: '1',
  lines: [
    {
      line_no: 1,
      item: jasa,
      description: 'Jasa Outsourcing Maret',
      quantity: '2.5',
      unit: 'Orang',
      unit_price: '100001',
      amount: '250002.5',
      tax_code: { ...ppn12, is_active: true },
      dpp_amount: '229168.96',
      ppn_amount: '27500.28',
      revenue_account: revenue,
      cost_center: bpo,
    },
    {
      line_no: 2,
      item: reimb,
      description: 'Biaya kirim',
      quantity: '3',
      unit: 'Paket',
      unit_price: '33333.335',
      amount: '100000.01',
      dpp_amount: '0',
      ppn_amount: '0',
      revenue_account: other,
    },
  ],
  subtotal: '350002.51',
  total_dpp: '229168.96',
  total_ppn: '27500.28',
  total: '377502.79',
  version: 3,
  trail: {
    created_at: '2026-03-10T02:00:00Z',
    created_by: { id: admin.id, email: admin.email },
    updated_at: '2026-03-10T03:00:00Z',
    updated_by: { id: admin.id, email: admin.email },
  },
};

const submitted: SalesInvoice = {
  ...draft,
  status: 'SUBMITTED',
  version: 4,
  billed_customer: {
    name: 'PT Sinar Jaya',
    npwp: '0012345678901000',
    nitku: '0012345678901000000000',
    billing_address: 'Jl. Gatot Subroto 1, Jakarta',
  },
  trail: {
    ...draft.trail,
    submitted_at: '2026-03-11T02:00:00Z',
    submitted_by: { id: admin.id, email: admin.email },
  },
};

/** A reviewer who may post Sales Invoices but not submit them. */
const reviewer: Me = {
  ...salesInvoiceReader,
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e34',
  email: 'pemeriksa@jsm.co.id',
  permissions: ['sales_invoice.read', 'sales_invoice.post'],
};

const receivables = {
  id: '0190f1d2-0000-7000-8000-0000000a1201',
  code: '1201',
  name: 'Piutang Usaha',
};
const posted: SalesInvoice = {
  ...submitted,
  number: 'INV/2026/03/0001',
  status: 'POSTED',
  version: 5,
  trail: {
    ...submitted.trail,
    posted_at: '2026-03-12T02:00:00Z',
    posted_by: { id: reviewer.id, email: reviewer.email },
    journal_entry: {
      id: '0190f1d2-0000-7000-8000-00000000e001',
      entry_date: '2026-03-10',
      entry_kind: 'ORIGINAL',
      source_type: 'SALES_INVOICE',
      source_number: 'INV/2026/03/0001',
      description: 'Faktur Penjualan INV/2026/03/0001 - PT Sinar Jaya',
      lines: [
        {
          account: receivables,
          side: 'DEBIT',
          currency_code: 'IDR',
          exchange_rate: '1',
          amount_tx: '377502.79',
          amount_base: '377502.79',
          memo: 'PO-77',
        },
        {
          account: revenue,
          side: 'CREDIT',
          currency_code: 'IDR',
          exchange_rate: '1',
          amount_tx: '350002.51',
          amount_base: '350002.51',
          cost_center: bpo,
          memo: 'Jasa Outsourcing Maret',
        },
      ],
    },
  },
};

const serveDraft = http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
  response(200).json(draft),
);

async function openDetailAs(me = admin) {
  server.use(signedInAs(me), serveDraft);
  const user = userEvent.setup();
  renderApp(`/sales/invoices/${invoiceId}`);
  await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0001') });
  return user;
}

function lineRow(description: string): HTMLElement {
  const tr = screen.getByText(description).closest('tr');
  if (tr === null) {
    throw new Error(`no line ${description}`);
  }
  return tr;
}

describe('Detail Faktur Penjualan', () => {
  it('menampilkan seluruh field, baris, dan total sebagaimana dihitung server', async () => {
    await openDetailAs();

    expect(screen.getByText('SINAR — PT Sinar Jaya')).toBeInTheDocument();
    expect(screen.getByText('10 Mar 2026')).toBeInTheDocument();
    expect(screen.getByText('9 Apr 2026')).toBeInTheDocument();
    expect(screen.getByText('PO-77')).toBeInTheDocument();
    expect(screen.getByText('Tagihan Maret')).toBeInTheDocument();
    expect(screen.getByText(text.currencyValue('IDR', '1'))).toBeInTheDocument();
    expect(screen.getByText(text.status.DRAFT, { selector: '.ant-tag' })).toBeInTheDocument();

    const service = within(lineRow('Jasa Outsourcing Maret'));
    expect(service.getByText('JASA — Jasa Outsourcing')).toBeInTheDocument();
    expect(service.getByText('2,5')).toBeInTheDocument();
    expect(service.getByText('Orang')).toBeInTheDocument();
    expect(service.getByText('100.001,00')).toBeInTheDocument();
    expect(service.getByText('250.002,50')).toBeInTheDocument();
    expect(service.getByText('PPN12 — PPN 12%')).toBeInTheDocument();
    expect(service.getByText('229.168,96')).toBeInTheDocument();
    expect(service.getByText('27.500,28')).toBeInTheDocument();
    expect(service.getByText('4101 — Pendapatan Jasa')).toBeInTheDocument();
    expect(service.getByText('BPO — Business Process')).toBeInTheDocument();
    const shipping = within(lineRow('Biaya kirim'));
    expect(shipping.getByText(text.noTax)).toBeInTheDocument();
    expect(shipping.getByText('33.333,335')).toBeInTheDocument();
    expect(shipping.getByText('4102 — Pendapatan Lain')).toBeInTheDocument();

    expect(screen.getByLabelText(text.subtotalLabel)).toHaveTextContent('350.002,51');
    expect(screen.getByLabelText(text.totalDppLabel)).toHaveTextContent('229.168,96');
    expect(screen.getByLabelText(text.totalPpnLabel)).toHaveTextContent('27.500,28');
    expect(screen.getByLabelText(text.totalLabel)).toHaveTextContent('377.502,79');
  });

  it('menghapus Draf dengan versi yang dibuka lalu kembali ke daftar', async () => {
    const deletes: { id: string; version: string | null }[] = [];
    server.use(
      http.delete('/api/v1/sales-invoices/{salesInvoiceId}', ({ request, params, response }) => {
        deletes.push({
          id: params.salesInvoiceId,
          version: new URL(request.url).searchParams.get('version'),
        });
        return response(204).empty();
      }),
      http.get('/api/v1/sales-invoices', ({ response }) =>
        response(200).json({ items: [], total: 0 }),
      ),
      http.get('/api/v1/sales-invoices/filter-options', ({ response }) =>
        response(200).json({ customers: [] }),
      ),
    );
    const user = await openDetailAs();

    expect(screen.getByRole('link', { name: text.edit })).toHaveAttribute(
      'href',
      `/sales/invoices/${invoiceId}/edit`,
    );
    await user.click(screen.getByRole('button', { name: text.delete }));
    await user.click(await screen.findByRole('button', { name: text.confirmDelete }));

    await screen.findByRole('heading', { name: text.title });
    expect(deletes).toEqual([{ id: invoiceId, version: '3' }]);
  });

  it('tidak menawarkan ubah atau hapus kepada User tanpa sales_invoice.create', async () => {
    await openDetailAs(salesInvoiceReader);

    expect(screen.queryByRole('link', { name: text.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.delete })).not.toBeInTheDocument();
  });

  it('mengajukan Draf dengan versi yang dibuka lalu menampilkan Pelanggan yang dibekukan', async () => {
    const sent: { id: string; body: unknown }[] = [];
    server.use(
      http.post(
        '/api/v1/sales-invoices/{salesInvoiceId}/submit',
        async ({ request, params, response }) => {
          sent.push({ id: params.salesInvoiceId, body: await request.json() });
          return response(200).json(submitted);
        },
      ),
    );
    const user = await openDetailAs();

    await user.click(screen.getByRole('button', { name: text.submit }));

    expect(
      await screen.findByText(text.status.SUBMITTED, { selector: '.ant-tag' }),
    ).toBeInTheDocument();
    expect(sent).toEqual([{ id: invoiceId, body: { version: 3 } }]);
    expect(screen.getByText('PT Sinar Jaya')).toBeInTheDocument();
    expect(screen.getByText('Jl. Gatot Subroto 1, Jakarta')).toBeInTheDocument();
    expect(screen.getByText('0012345678901000')).toBeInTheDocument();
    expect(screen.getByText('0012345678901000000000')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: text.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.submit })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: text.returnToDraft })).toBeInTheDocument();
  });

  it('menampilkan sekaligus semua alasan Faktur Penjualan belum dapat diajukan', async () => {
    server.use(
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/submit', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'ACCOUNT_MAPPING_MISSING',
          errors: [
            { field: 'customer_id', message: 'Pelanggan nonaktif' },
            { field: 'lines.0.item_id', message: 'Barang/Jasa JASA nonaktif' },
            {
              field: 'account_mappings.PPN_OUT',
              code: 'ACCOUNT_MAPPING_MISSING',
              message: 'Akun PPN Keluaran belum dipetakan di Pemetaan Akun',
            },
            {
              field: 'invoice_date',
              code: 'FISCAL_PERIOD_CLOSED',
              message: 'tanggal 2026-03-10 tidak berada di Periode Fiskal yang terbuka',
            },
          ],
        }),
      ),
    );
    const user = await openDetailAs();

    await user.click(screen.getByRole('button', { name: text.submit }));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(text.submitRejected)).toBeInTheDocument();
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Pelanggan nonaktif',
      'Baris 1: Barang/Jasa JASA nonaktif',
      'Akun PPN Keluaran belum dipetakan di Pemetaan Akun',
      'tanggal 2026-03-10 tidak berada di Periode Fiskal yang terbuka',
    ]);
    expect(screen.getByText(text.status.DRAFT, { selector: '.ant-tag' })).toBeInTheDocument();
  });

  it('mengembalikan Faktur Diajukan ke Draf oleh pemeriksa yang hanya boleh memposting', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(reviewer),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(submitted),
      ),
      http.post(
        '/api/v1/sales-invoices/{salesInvoiceId}/return-to-draft',
        async ({ request, response }) => {
          sent.push(await request.json());
          return response(200).json({ ...draft, version: 5 });
        },
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0001') });
    expect(screen.queryByRole('button', { name: text.submit })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: text.returnToDraft }));

    expect(
      await screen.findByText(text.status.DRAFT, { selector: '.ant-tag' }),
    ).toBeInTheDocument();
    expect(sent).toEqual([{ version: 4 }]);
    expect(screen.queryByText('PT Sinar Jaya')).not.toBeInTheDocument();
  });

  it('tidak menawarkan Ajukan kepada User tanpa sales_invoice.submit', async () => {
    await openDetailAs(salesInvoiceReader);

    expect(screen.queryByRole('button', { name: text.submit })).not.toBeInTheDocument();
  });

  it('memberi tahu bila Faktur Penjualan tidak ditemukan dan menautkan kembali ke daftar', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(404).json({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          code: 'NOT_FOUND',
        }),
      ),
    );
    renderApp(`/sales/invoices/${invoiceId}`);

    expect(await screen.findByText(text.notFound)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: text.backToList })).toHaveAttribute(
      'href',
      '/sales/invoices',
    );
  });

  it('memposting Faktur Diajukan lalu menampilkan nomornya dan Entri Jurnal yang menaut ke Buku Besar', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(reviewer),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(submitted),
      ),
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/post', async ({ request, response }) => {
        sent.push(await request.json());
        return response(200).json(posted);
      }),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0001') });

    await user.click(screen.getByRole('button', { name: text.post }));

    expect(
      await screen.findByRole('heading', { name: text.detailTitle('INV/2026/03/0001') }),
    ).toBeInTheDocument();
    expect(sent).toEqual([{ version: 4 }]);
    expect(screen.getByText(text.status.POSTED, { selector: '.ant-tag' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.post })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.returnToDraft })).not.toBeInTheDocument();
    const entry = screen.getByRole('region', { name: text.journalEntryTitle });
    const ledger = new URL(
      within(entry)
        .getByRole('link', { name: text.refLabel('1201', 'Piutang Usaha') })
        .getAttribute('href') ?? '',
      'http://localhost',
    );
    expect(ledger.pathname).toBe('/finance/general-ledger');
    expect(ledger.searchParams.get('account_id')).toBe(receivables.id);
    expect(ledger.searchParams.get('date_from')).toBe('2026-03-10');
    expect(ledger.searchParams.get('date_to')).toBe('2026-03-10');
  });

  it('menampilkan alasan Faktur Penjualan belum dapat diposting dan membiarkannya Diajukan', async () => {
    server.use(
      signedInAs(reviewer),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(submitted),
      ),
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/post', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'ACCOUNT_NOT_POSTABLE',
          errors: [
            {
              field: 'lines.0.revenue_account_id',
              code: 'ACCOUNT_NOT_POSTABLE',
              message: 'Akun 4101 nonaktif',
            },
          ],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0001') });

    await user.click(screen.getByRole('button', { name: text.post }));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(text.postRejected)).toBeInTheDocument();
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Baris 1: Akun 4101 nonaktif']);
    expect(screen.getByText(text.status.SUBMITTED, { selector: '.ant-tag' })).toBeInTheDocument();
  });

  it('tidak menawarkan Posting kepada User tanpa sales_invoice.post', async () => {
    server.use(
      signedInAs(salesInvoiceReader),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(submitted),
      ),
    );
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0001') });

    expect(screen.queryByRole('button', { name: text.post })).not.toBeInTheDocument();
  });

  describe('Void', () => {
    /** May void Sales Invoices as well as read them. */
    const voider: Me = {
      ...salesInvoiceReader,
      id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e35',
      email: 'akuntan@jsm.co.id',
      permissions: ['sales_invoice.read', 'sales_invoice.void'],
    };
    const voided: SalesInvoice = {
      ...posted,
      status: 'VOIDED',
      version: 6,
      trail: {
        ...posted.trail,
        voided_at: '2026-04-02T02:00:00Z',
        voided_by: { id: voider.id, email: voider.email },
        void_date: '2026-04-02',
        void_reason: 'Salah harga',
        reversal_journal_entry: {
          id: '0190f1d2-0000-7000-8000-00000000e002',
          entry_date: '2026-04-02',
          entry_kind: 'REVERSAL',
          source_type: 'SALES_INVOICE',
          source_number: 'INV/2026/03/0001',
          description: 'Salah harga',
          reverses_journal_entry_id: '0190f1d2-0000-7000-8000-00000000e001',
          lines: [
            {
              account: receivables,
              side: 'CREDIT',
              currency_code: 'IDR',
              exchange_rate: '1',
              amount_tx: '377502.79',
              amount_base: '377502.79',
              memo: 'PO-77',
            },
            {
              account: revenue,
              side: 'DEBIT',
              currency_code: 'IDR',
              exchange_rate: '1',
              amount_tx: '350002.51',
              amount_base: '350002.51',
              cost_center: bpo,
              memo: 'Jasa Outsourcing Maret',
            },
          ],
        },
      },
    };
    const servePosted = http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
      response(200).json(posted),
    );

    async function openVoidDialog(user: ReturnType<typeof userEvent.setup>) {
      renderApp(`/sales/invoices/${invoiceId}`);
      await screen.findByRole('heading', { name: text.detailTitle('INV/2026/03/0001') });
      await user.click(screen.getByRole('button', { name: text.void }));
      return screen.findByRole('dialog', { name: text.voidTitle('INV/2026/03/0001') });
    }

    it('mem-void dengan tanggal dan alasan lalu menampilkan Jurnal Pembalik yang menaut ke Buku Besar', async () => {
      const voids: unknown[] = [];
      server.use(
        signedInAs(voider),
        servePosted,
        http.post('/api/v1/sales-invoices/{salesInvoiceId}/void', async ({ request, response }) => {
          voids.push(await request.json());
          return response(200).json(voided);
        }),
      );
      const user = userEvent.setup();
      const dialog = await openVoidDialog(user);

      const date = within(dialog).getByLabelText(messages.voidForm.dateLabel);
      await user.clear(date);
      await user.type(date, '2026-04-02');
      await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah harga');
      await user.click(within(dialog).getByRole('button', { name: text.confirmVoid }));

      expect(
        await screen.findByText(text.status.VOIDED, { selector: '.ant-tag' }),
      ).toBeInTheDocument();
      expect(voids).toEqual([{ version: 5, void_date: '2026-04-02', reason: 'Salah harga' }]);
      expect(
        screen.getByText('Salah harga', { selector: '.ant-descriptions-item-content' }),
      ).toBeInTheDocument();
      expect(screen.getByText(/oleh akuntan@jsm\.co\.id/)).toBeInTheDocument();
      const reversal = screen.getByRole('region', { name: text.reversalTitle });
      const ledger = new URL(
        within(reversal)
          .getByRole('link', { name: text.refLabel('1201', 'Piutang Usaha') })
          .getAttribute('href') ?? '',
        'http://localhost',
      );
      expect(ledger.searchParams.get('account_id')).toBe(receivables.id);
      expect(ledger.searchParams.get('date_from')).toBe('2026-04-02');
      expect(screen.getByRole('region', { name: text.journalEntryTitle })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: text.void })).not.toBeInTheDocument();
    });

    it('menempatkan penolakan tanggal void dari server pada field-nya dan membiarkan faktur Diposting', async () => {
      server.use(
        signedInAs(voider),
        servePosted,
        http.post('/api/v1/sales-invoices/{salesInvoiceId}/void', ({ response }) =>
          response(422).json({
            type: 'about:blank',
            title: 'Unprocessable Entity',
            status: 422,
            code: 'FISCAL_PERIOD_CLOSED',
            errors: [
              {
                field: 'void_date',
                code: 'FISCAL_PERIOD_CLOSED',
                message: 'tanggal 2026-03-31 tidak berada di Periode Fiskal yang terbuka',
              },
            ],
          }),
        ),
      );
      const user = userEvent.setup();
      const dialog = await openVoidDialog(user);

      const date = within(dialog).getByLabelText(messages.voidForm.dateLabel);
      await user.clear(date);
      await user.type(date, '2026-03-31');
      await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah harga');
      await user.click(within(dialog).getByRole('button', { name: text.confirmVoid }));

      expect(
        await within(dialog).findByText(
          'tanggal 2026-03-31 tidak berada di Periode Fiskal yang terbuka',
        ),
      ).toBeInTheDocument();
      expect(within(dialog).getByLabelText(messages.voidForm.dateLabel)).toHaveAttribute(
        'aria-invalid',
        'true',
      );
      expect(screen.getByText(text.status.POSTED, { selector: '.ant-tag' })).toBeInTheDocument();
    });

    it('hanya menawarkan Void kepada pemegang sales_invoice.void untuk faktur yang diposting', async () => {
      server.use(signedInAs(reviewer), servePosted);
      renderApp(`/sales/invoices/${invoiceId}`);
      await screen.findByRole('heading', { name: text.detailTitle('INV/2026/03/0001') });

      expect(screen.queryByRole('button', { name: text.void })).not.toBeInTheDocument();
    });
  });

  it('menawarkan Cetak di tab baru untuk Faktur yang diposting, tidak untuk yang diajukan', async () => {
    server.use(
      signedInAs(salesInvoiceReader),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(posted),
      ),
    );
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', { name: text.detailTitle('INV/2026/03/0001') });

    const print = screen.getByRole('link', { name: messages.reports.print });
    expect(print).toHaveAttribute('href', `/print/sales/invoices/${invoiceId}`);
    expect(print).toHaveAttribute('target', '_blank');
  });

  it('tidak menawarkan Cetak untuk Faktur yang belum diposting', async () => {
    server.use(
      signedInAs(salesInvoiceReader),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(submitted),
      ),
    );
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0001') });

    expect(screen.queryByRole('link', { name: messages.reports.print })).not.toBeInTheDocument();
  });
});
