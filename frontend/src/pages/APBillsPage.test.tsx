import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type { APBillSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { amountText } from '../test/amount';
import { admin, signedInAs } from '../test/auth';
import { apBill } from '../test/documents';
import { mitra, noListSummary } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';
import { chooseQueue, openFilters } from '../test/filters';

const text = messages.apBills;

const summary = (): APBillSummary => {
  const bill = apBill.draft();
  return {
    provisional: false,
    id: bill.id,
    draft_code: bill.draft_code,
    status: bill.status,
    returned: false,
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
        return response(200).json({ items: [summary()], total: 1, summary: noListSummary });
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
        recorded.push(new URL(request.url).searchParams.get('queue'));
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
          summary: noListSummary,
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

    await expect.poll(() => recorded.at(-1)).toBe('NO_TAX_INVOICE');
    expect(window.location.search).toContain('queue=NO_TAX_INVOICE');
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
          summary: noListSummary,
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

describe.each([
  ['/purchasing/bills', '/api/v1/ap-bills', messages.apBills],
  ['/purchasing/deposits', '/api/v1/vendor-deposits', messages.vendorDeposits],
] as const)('Cari, urut, antrean, dan total di %s', (page, api, words) => {
  const list = messages.documentList;

  it('menampilkan jumlah antrean dan kaki, lalu mengirim antrean, cari, dan urutan ke server', async () => {
    const queries: URLSearchParams[] = [];
    server.use(
      signedInAs(admin),
      http.get(api, ({ request, response }) => {
        queries.push(new URL(request.url).searchParams);
        return response(200).json({
          items: [{ ...summary(), status: 'POSTED', outstanding: '11100000', days_overdue: 33 }],
          total: 1,
          summary: {
            queues: { all: 67, open: 25, overdue: 5, submitted: 4, no_tax_invoice: 10 },
            posted: { count: 59, total: '6993943500', outstanding: '4193901500' },
          },
        });
      }),
    );
    const user = userEvent.setup();
    renderApp(page);
    const last = () => Object.fromEntries(queries.at(-1) ?? []);

    await screen.findByRole('radio', { name: `${list.allQueue} 67` });
    for (const name of [
      `${list.openQueue} 25`,
      `${list.overdueQueue} 5`,
      `${list.submittedQueue} 4`,
      `${list.missingTaxInvoiceQueue} 10`,
    ]) {
      expect(screen.getByRole('radio', { name })).toBeInTheDocument();
    }
    const foot = screen.getByText(words.posted(59)).parentElement;
    expect(foot).toHaveTextContent(`${list.totals} ${words.totalLabel} 6.993.943.500,00`);
    expect(foot).toHaveTextContent(
      `${list.totals} ${messages.settlement.outstandingColumn} 4.193.901.500,00`,
    );

    await chooseQueue(user, list.overdueQueue);
    await waitFor(() => {
      expect(last()).toEqual({ page: '1', page_size: '50', queue: 'OVERDUE', sort: 'due_date' });
    });
    expect(await screen.findByRole('cell', { name: list.days(33) })).toBeInTheDocument();

    await user.click(screen.getByRole('columnheader', { name: words.vendorLabel }));
    await waitFor(() => {
      expect(last()).toMatchObject({ queue: 'OVERDUE', sort: 'vendor' });
    });

    await user.type(
      screen.getByRole('searchbox', { name: list.searchLabel(words.title) }),
      'mitra',
    );
    await waitFor(() => {
      expect(last()).toMatchObject({ search: 'mitra' });
    });
  });
});
