import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { SalesInvoice } from '../lib/api/client';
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
  created_at: '2026-03-10T02:00:00Z',
  created_by: { id: admin.id, email: admin.email },
  updated_at: '2026-03-10T03:00:00Z',
  updated_by: { id: admin.id, email: admin.email },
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
});
