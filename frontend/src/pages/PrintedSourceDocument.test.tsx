import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { messages } from '../lib/messages';
import { admin, signedInAs, without } from '../test/auth';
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

describe('Cetak beberapa dokumen sekaligus', () => {
  // Posting gives the fixture's own number, so each is renamed after it.
  const first = {
    ...salesInvoice.posted({ id: '0190f1d2-0000-7000-8000-00000000f021' }),
    number: 'INV/2026/04/0021',
  };
  const second = {
    ...salesInvoice.voided({ id: '0190f1d2-0000-7000-8000-00000000f022' }),
    number: 'INV/2026/04/0022',
  };
  const batch = (ids: string[]) =>
    `/print/documents?type=SALES_INVOICE&ids=${encodeURIComponent(JSON.stringify(ids))}`;

  function serve() {
    server.use(
      signedInAs(admin),
      http.get(`${window.location.origin}/api/v1/sales-invoices/:id`, ({ params }) =>
        HttpResponse.json([first, second].find(({ id }) => id === params.id)),
      ),
    );
  }

  it('memuat cetakan tiap dokumen di satu halaman, masing-masing di lembar baru, dengan satu Cetak', async () => {
    serve();
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const user = userEvent.setup();
    renderApp(batch([first.id, second.id]));

    expect(await screen.findByText('INV/2026/04/0021')).toBeInTheDocument();
    expect(await screen.findByText('INV/2026/04/0022')).toBeInTheDocument();
    expect(screen.getAllByText(messages.salesInvoicePrint.title)).toHaveLength(2);
    // Cetak waits for every document.
    await user.click(await screen.findByRole('button', { name: messages.reports.print }));
    expect(print).toHaveBeenCalledOnce();

    const css = Array.from(document.querySelectorAll('style'), (style) => style.textContent).join();
    expect(css).toMatch(/break-before: page/);
    // The pages a browser counts are those of the whole batch, which no document should carry.
    expect(css).not.toContain(messages.reports.printPageNumber);
    expect(document.title).toContain(messages.documentList.printTitle(2, 'Faktur Penjualan'));
    print.mockRestore();
  });

  it('tidak menawarkan Cetak kepada yang tidak boleh membaca dokumennya', async () => {
    serve();
    server.use(signedInAs(without(admin, 'sales_invoice.read')));
    renderApp(batch([first.id, second.id]));

    expect(await screen.findByText(messages.forbidden.title)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.reports.print })).not.toBeInTheDocument();
  });

  it('memberi tiap cetakan id-nya sendiri, supaya judul bagian tidak tertukar', async () => {
    server.use(
      signedInAs(admin),
      http.get(`${window.location.origin}/api/v1/customer-payments/:id`, ({ params }) =>
        HttpResponse.json(customerPayment.posted({ id: String(params.id) })),
      ),
    );
    renderApp(
      `/print/documents?type=CUSTOMER_PAYMENT&ids=${encodeURIComponent(JSON.stringify([first.id, second.id]))}`,
    );

    await screen.findByRole('button', { name: messages.reports.print });
    await waitFor(() => {
      expect(
        screen.getAllByRole('region', { name: messages.customerPaymentPrint.totalsTitle }),
      ).toHaveLength(2);
    });
    const ids = Array.from(document.querySelectorAll('[id]'), ({ id }) => id);
    expect(ids).toEqual([...new Set(ids)]);
  });

  it('tidak mencetak apa pun dari alamat yang tidak menyebut dokumen', async () => {
    serve();
    renderApp('/print/documents?type=SALES_INVOICE&ids=abc');

    expect(await screen.findByText(messages.documentList.printNothing)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.reports.print })).not.toBeInTheDocument();
  });
});
