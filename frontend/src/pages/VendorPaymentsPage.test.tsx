import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { VendorPaymentSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, signedInAs, warehouseStaff } from '../test/auth';
import { chooseQueue, openFilters } from '../test/filters';
import { bcaRef, idr, kasKecilRef, mitra, noListSummary } from '../test/fixtures';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';

const text = messages.vendorPayments;
const { refLabel } = messages.documentForm;

const posted: VendorPaymentSummary = {
  id: '0190f1d2-0000-7000-8000-00000000b101',
  draft_code: 'DRAFT-0001',
  number: 'PV/BCA/2026/03/0001',
  status: 'POSTED',
  returned: false,
  vendor: mitra,
  cash_account: bcaRef,
  document_date: '2026-03-20',
  currency: idr,
  total_cash: '10900000',
};

async function openList(queries: URLSearchParams[] = []) {
  server.use(
    signedInAs(admin),
    http.get('/api/v1/vendor-payments', ({ request, response }) => {
      queries.push(new URL(request.url).searchParams);
      return response(200).json({
        items: [posted],
        total: 1,
        summary: {
          ...noListSummary,
          queues: { ...noListSummary.queues, all: 9, submitted: 2 },
          posted: { count: 7, total: '76300000', outstanding: '0' },
        },
      });
    }),
    http.get('/api/v1/vendor-payments/filter-options', ({ response }) =>
      response(200).json({ vendors: [mitra], cash_accounts: [bcaRef, kasKecilRef] }),
    ),
  );
  renderApp('/purchasing/payments');
  await screen.findByText('PV/BCA/2026/03/0001');
}

describe('Daftar Pembayaran Vendor', () => {
  it('menampilkan tanggal, Vendor, rekening, dan Total Tunai, dengan menu di Pembelian', async () => {
    await openList();

    expect(
      await menuEntry(messages.nav.purchasing, messages.nav.vendorPayments),
    ).toBeInTheDocument();
    const row = screen.getByText('PV/BCA/2026/03/0001').closest('tr');
    if (row === null) {
      throw new Error('no row');
    }
    expect(within(row).getByText('20 Mar 2026')).toBeInTheDocument();
    expect(within(row).getByText('PT Mitra Teknik')).toBeInTheDocument();
    expect(within(row).getByText('Bank BCA Operasional')).toBeInTheDocument();
    expect(within(row).getByRole('cell', { name: '10.900.000,00' })).toBeInTheDocument();
  });

  it('menyaring daftar menurut Vendor dan rekening lewat server', async () => {
    const queries: URLSearchParams[] = [];
    await openList(queries);
    const user = userEvent.setup();

    await openFilters(user);
    await chooseOption(user, document.body, text.vendorLabel, refLabel('MT-01', 'PT Mitra Teknik'));
    await chooseOption(user, document.body, text.cashAccountLabel, refLabel('KAS', 'Kas Kecil'));

    await waitFor(() => {
      expect(queries.at(-1)?.get('cash_account_id')).toBe(kasKecilRef.id);
    });
    expect(queries.at(-1)?.get('vendor_id')).toBe(mitra.id);
  });

  it('menampilkan antrean dan Total Tunai yang diposting, lalu mengirim antrean, cari, dan urutan', async () => {
    const queries: URLSearchParams[] = [];
    await openList(queries);
    const user = userEvent.setup();
    const list = messages.documentList;
    const last = () => Object.fromEntries(queries.at(-1) ?? []);

    await screen.findByRole('radio', { name: `${list.allQueue} 9` });
    expect(screen.getByRole('radio', { name: `${list.submittedQueue} 2` })).toBeInTheDocument();
    expect(
      screen.queryByRole('radio', { name: new RegExp(list.openQueue) }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(text.posted(7)).parentElement).toHaveTextContent(
      `${list.totals} ${text.totalCashLabel} 76.300.000,00`,
    );

    await chooseQueue(user, list.submittedQueue);
    await waitFor(() => {
      expect(last()).toEqual({ page: '1', page_size: '50', queue: 'SUBMITTED' });
    });
    await user.click(screen.getByRole('columnheader', { name: text.totalCashLabel }));
    await waitFor(() => {
      expect(last()).toMatchObject({ sort: '-total' });
    });
    await user.type(screen.getByRole('searchbox', { name: list.searchLabel(text.title) }), 'trf');
    await waitFor(() => {
      expect(last()).toMatchObject({ search: 'trf' });
    });
  });

  it('tidak tampil bagi User tanpa vendor_payment.read', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/purchasing/payments');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
  });
});
