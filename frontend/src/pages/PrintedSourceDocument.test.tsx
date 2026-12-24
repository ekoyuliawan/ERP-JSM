import { screen } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { describe, expect, it } from 'vitest';

import { admin, signedInAs } from '../test/auth';
import {
  cashDisbursement,
  cashReceipt,
  creditNote,
  customerPayment,
  salesInvoice,
} from '../test/documents';
import { renderApp } from '../test/renderApp';
import { server } from '../test/server';

/** The Source Documents with a print of their own, and where each is printed and read. */
const prints = [
  {
    label: 'Faktur Penjualan',
    page: '/print/sales/invoices',
    api: '/api/v1/sales-invoices',
    draft: () => salesInvoice.draft(),
  },
  {
    label: 'Penerimaan Pelanggan',
    page: '/print/sales/customer-payments',
    api: '/api/v1/customer-payments',
    draft: () => customerPayment.draft(),
  },
  {
    label: 'Nota Kredit',
    page: '/print/sales/credit-notes',
    api: '/api/v1/credit-notes',
    draft: () => creditNote.draft(),
  },
  {
    label: 'Kas Keluar',
    page: '/print/cash-bank/disbursements',
    api: '/api/v1/cash-disbursements',
    draft: () => cashDisbursement.draft(),
  },
  {
    label: 'Kas Masuk',
    page: '/print/cash-bank/receipts',
    api: '/api/v1/cash-receipts',
    draft: () => cashReceipt.draft(),
  },
];

describe.each(prints)('Cetak $label yang tidak bisa dicetak', ({ label, page, api, draft }) => {
  const { id } = draft();
  // Untyped on purpose: one handler serves the same read of every Source Document.
  const answer = (status: number, body: object) =>
    http.get(`${window.location.origin}${api}/:id`, () => HttpResponse.json(body, { status }));

  it('mengatakan dokumennya tidak ditemukan dan mungkin Draf yang sudah dihapus', async () => {
    server.use(
      signedInAs(admin),
      answer(404, { type: 'about:blank', title: 'Not Found', status: 404, code: 'NOT_FOUND' }),
    );
    renderApp(`${page}/${id}`);

    expect(
      await screen.findByText(`${label} tidak ditemukan. Bila masih Draf, mungkin sudah dihapus.`),
    ).toBeInTheDocument();
  });

  it('menyebut hanya yang sudah diposting atau dibatalkan yang dapat dicetak', async () => {
    server.use(signedInAs(admin), answer(200, draft()));
    renderApp(`${page}/${id}`);

    expect(
      await screen.findByText(
        `Hanya ${label} yang sudah diposting atau dibatalkan yang dapat dicetak.`,
      ),
    ).toBeInTheDocument();
  });
});
