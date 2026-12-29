import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { APBillSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { amountText } from '../test/amount';
import { admin, signedInAs } from '../test/auth';
import { apBill } from '../test/documents';
import { mitra } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';
import { chooseQueue, openFilters } from '../test/filters';

const text = messages.apBills;

const summary = (): APBillSummary => {
  const bill = apBill.draft();
  return {
    id: bill.id,
    draft_code: bill.draft_code,
    status: bill.status,
    vendor: bill.vendor,
    vendor_bill_number: bill.vendor_bill_number,
    bill_date: bill.bill_date,
    posting_date: bill.posting_date,
    due_date: bill.due_date,
    currency: bill.currency,
    total: bill.total,
    awaiting_tax_invoice: false,
  };
};

describe('Daftar Tagihan Vendor', () => {
  it('menampilkan nomor tagihan Vendor dan memfilter menurut Vendor', async () => {
    const vendors: (string | null)[] = [];
    server.use(
      signedInAs(admin),
      http.get('/api/v1/ap-bills', ({ request, response }) => {
        vendors.push(new URL(request.url).searchParams.get('vendor_id'));
        return response(200).json({ items: [summary()], total: 1 });
      }),
      http.get('/api/v1/ap-bills/filter-options', () => HttpResponse.json({ vendors: [mitra] })),
    );
    const user = userEvent.setup();
    renderApp('/purchasing/bills');

    const row = (await screen.findByText('DRAFT-0001')).closest('tr');
    if (row === null) {
      throw new Error('no row of the bill');
    }
    expect(within(row).getByText('INV/2026/031')).toBeInTheDocument();
    expect(within(row).getByText('12 Mar 2026')).toBeInTheDocument();
    expect(within(row).getByText(amountText('11.100.000,00'))).toBeInTheDocument();

    await openFilters(user);
    await chooseOption(user, document.body, text.vendorLabel, 'MT-01 — PT Mitra Teknik');

    await expect.poll(() => vendors.at(-1)).toBe(mitra.id);
  });

  it('menampilkan Faktur Pajak tiap tagihan dan menyaring yang belum diterima', async () => {
    const recorded: (string | null)[] = [];
    server.use(
      signedInAs(admin),
      http.get('/api/v1/ap-bills', ({ request, response }) => {
        recorded.push(new URL(request.url).searchParams.get('tax_invoice_recorded'));
        return response(200).json({
          items: [
            { ...summary(), tax_invoice_number: '04002600000012345' },
            {
              ...summary(),
              id: '0190f1d2-0000-7000-8000-00000000b002',
              draft_code: 'DRAFT-0002',
              status: 'POSTED',
              awaiting_tax_invoice: true,
            },
          ],
          total: 2,
        });
      }),
      http.get('/api/v1/ap-bills/filter-options', () => HttpResponse.json({ vendors: [mitra] })),
    );
    const user = userEvent.setup();
    renderApp('/purchasing/bills');

    const rowOf = async (code: string) => {
      const row = (await screen.findByText(code)).closest('tr');
      if (row === null) {
        throw new Error('no row of the bill');
      }
      return within(row);
    };
    expect((await rowOf('DRAFT-0001')).getByText('04002600000012345')).toBeInTheDocument();
    expect((await rowOf('DRAFT-0002')).getByText(text.taxInvoiceMissing)).toBeInTheDocument();

    await chooseQueue(user, messages.documentList.missingTaxInvoiceQueue);

    await expect.poll(() => recorded.at(-1)).toBe('false');
    expect(window.location.search).toContain('tax_invoice_recorded=missing');
  });

  it('menampilkan status pelunasan dan Sisa tagihan yang diposting, dan menyaring menurut Pelunasan', async () => {
    const asked: (string | null)[] = [];
    server.use(
      signedInAs(admin),
      http.get('/api/v1/ap-bills', ({ request, response }) => {
        asked.push(new URL(request.url).searchParams.get('settlement_status'));
        return response(200).json({
          items: [
            {
              ...summary(),
              status: 'POSTED',
              number: 'TV/2026/03/0001',
              outstanding: '100000',
              settlement_status: 'PARTIAL',
            },
          ],
          total: 1,
        });
      }),
      http.get('/api/v1/ap-bills/filter-options', () => HttpResponse.json({ vendors: [mitra] })),
    );
    const user = userEvent.setup();
    renderApp('/purchasing/bills');

    const row = (await screen.findByText('TV/2026/03/0001')).closest('tr');
    if (row === null) {
      throw new Error('no row of the bill');
    }
    expect(within(row).getByText(messages.settlement.status.PARTIAL)).toBeInTheDocument();
    expect(within(row).getByText(amountText('100.000,00'))).toBeInTheDocument();

    await openFilters(user);
    await chooseOption(
      user,
      document.body,
      messages.statusFilter.label,
      messages.settlement.status.UNPAID,
    );

    await expect.poll(() => asked.at(-1)).toBe('UNPAID');
  });
});
