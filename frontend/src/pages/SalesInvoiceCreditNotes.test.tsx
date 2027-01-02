import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type {
  CancellableLine,
  CreditNoteFormOptions,
  SalesInvoice,
  Settlement,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';
import { amountText } from '../test/amount';
import { admin, salesInvoiceReader, signedInAs } from '../test/auth';
import { chooseAction, moreActions } from '../test/cycle';
import { salesInvoice } from '../test/documents';
import { bpo, idr, jasa, ppn12, revenue, sinar } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.creditNotes;
const shared = messages.documentForm;
const invoiceCycle = cycleText(salesInvoices);
const invoiceId = salesInvoice.draft().id;
const creditNoteId = '0190f1d2-0000-7000-8000-00000000f301';

/** The invoice after one Nota Kredit of 2.240.000 (2.000.000 of line 1 and its PPN) was posted, 1.240.000 of it still owed. */
const cut: Settlement = {
  outstanding: '11080000',
  status: 'PARTIAL',
  payments: [],
  credit_notes: [
    {
      credit_note_id: creditNoteId,
      number: 'NK/2026/03/0001',
      document_date: '2026-03-20',
      total: '2240000',
      reduction: '1240000',
    },
  ],
};
const untouched: Settlement = {
  outstanding: '13320000',
  status: 'UNPAID',
  payments: [],
  credit_notes: [],
};

function withCancelled(cancelled: string): Partial<SalesInvoice> {
  const [line] = salesInvoice.draft().lines;
  return { lines: line === undefined ? [] : [{ ...line, cancelled }] };
}

function serveInvoice(invoice: SalesInvoice) {
  return http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
    response(200).json(invoice),
  );
}

async function openInvoice(invoice: SalesInvoice, me = admin) {
  server.use(signedInAs(me), serveInvoice(invoice));
  const user = userEvent.setup();
  renderApp(`/sales/invoices/${invoiceId}`);
  await screen.findByRole('heading', {
    name: invoiceCycle.detailTitle(invoice.number ?? invoice.draft_code),
  });
  return user;
}

const buttonName = text.create;

describe('Faktur Penjualan dan Nota Kredit yang merujuknya', () => {
  it('menampilkan Nota Kredit yang membatalkannya sebagai tautan dan nilai dibatalkan per baris', async () => {
    await openInvoice(salesInvoice.posted({ ...withCancelled('2000000'), settlement: cut }));

    const section = within(screen.getByRole('region', { name: text.title }));
    const link = section.getByRole('link', { name: 'NK/2026/03/0001' });
    expect(link).toHaveAttribute('href', `/sales/credit-notes/${creditNoteId}`);
    expect(link.closest('li')).toHaveTextContent('20 Mar 20262.240.000,00');
    // Of its 2.240.000 only 1.240.000 was still owed; the rest became Kredit Pelanggan.
    expect(link.closest('li')).toHaveTextContent(
      messages.settlement.reducedInvoice('1.240.000,00'),
    );

    expect(
      screen.getByRole('columnheader', { name: messages.salesInvoices.cancelledLabel }),
    ).toBeInTheDocument();
    expect(screen.getByText(amountText('2.000.000,00'))).toBeInTheDocument();
  });

  it('tidak menambah kolom dan daftar Nota Kredit selama belum ada yang diposting', async () => {
    await openInvoice(salesInvoice.posted({ ...withCancelled('0'), settlement: untouched }));

    expect(
      screen.queryByRole('columnheader', { name: messages.salesInvoices.cancelledLabel }),
    ).not.toBeInTheDocument();
    const section = within(screen.getByRole('region', { name: text.title }));
    expect(section.getByText(messages.settlement.noCreditNotes)).toBeInTheDocument();
  });
});

describe('Tombol Buat Nota Kredit di Faktur Penjualan', () => {
  it('ditawarkan untuk faktur Diposting yang masih bersisa kepada yang berizin credit_note.create', async () => {
    const user = await openInvoice(salesInvoice.posted({ settlement: untouched }));

    expect(await moreActions(user)).toContain(buttonName);
  });

  it('tidak ditawarkan untuk faktur yang bukan Diposting', async () => {
    const user = await openInvoice(salesInvoice.draft());

    expect(await moreActions(user)).not.toContain(buttonName);
    expect(screen.queryByRole('button', { name: buttonName })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: buttonName })).not.toBeInTheDocument();
  });

  it('tidak ditawarkan tanpa izin credit_note.create', async () => {
    const user = await openInvoice(
      salesInvoice.posted({ settlement: untouched }),
      salesInvoiceReader,
    );

    expect(await moreActions(user)).not.toContain(buttonName);
    expect(screen.queryByRole('button', { name: buttonName })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: buttonName })).not.toBeInTheDocument();
  });

  it('ditawarkan untuk faktur lunas yang barisnya masih bersisa, karena kelebihannya menjadi Kredit Pelanggan', async () => {
    const user = await openInvoice(
      salesInvoice.posted({
        ...withCancelled('0'),
        settlement: { ...untouched, outstanding: '0', status: 'PAID' },
      }),
    );

    expect(await moreActions(user)).toContain(buttonName);
  });

  it('tidak ditawarkan untuk faktur yang setiap barisnya sudah dibatalkan seluruhnya', async () => {
    const [line] = salesInvoice.posted().lines;
    const user = await openInvoice(
      salesInvoice.posted({
        lines: line === undefined ? [] : [{ ...line, cancelled: line.amount ?? '0' }],
        settlement: { ...untouched, outstanding: '0', status: 'PAID' },
      }),
    );

    expect(await moreActions(user)).not.toContain(buttonName);
    expect(screen.queryByRole('button', { name: buttonName })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: buttonName })).not.toBeInTheDocument();
  });
});

const options: CreditNoteFormOptions = {
  currency: idr,
  invoices: [
    {
      id: invoiceId,
      number: 'INV/2026/03/0001',
      invoice_date: '2026-03-10',
      customer: sinar,
      total: '13320000',
      outstanding: '13320000',
      pph23_withheld_left: '0',
      deposit_pph23_withheld_left: '0',
      ppn_collected_by_customer: false,
      tax: { total_ppn: '1320000' },
    },
  ],
};
const taxedLine: CancellableLine = {
  invoice_line_no: 1,
  item: jasa,
  description: 'Jasa Outsourcing Maret',
  tax_code: { ...ppn12, dpp_numerator: 11, dpp_denominator: 12, ppn_rate: '0.12', pph23_rate: '0' },
  amount: '12000000',
  cancelled: '2000000',
  dpp_left: '9166667',
  ppn_left: '1100000',
  revenue_account: revenue,
  cost_center: bpo,
};
const plainLine: CancellableLine = {
  invoice_line_no: 2,
  item: jasa,
  description: 'Biaya administrasi',
  amount: '1000000',
  cancelled: '0',
  dpp_left: '0',
  ppn_left: '0',
  revenue_account: revenue,
};

const serveForm = (offered: CreditNoteFormOptions) => [
  http.get('/api/v1/credit-notes/form-options', ({ response }) => response(200).json(offered)),
  http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
    response(200).json({ items: [taxedLine, plainLine] }),
  ),
];

function amountOf(line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(text.amountLabel, line) });
}

describe('Form Nota Kredit yang dibuka dari Faktur Penjualan', () => {
  it('terisi dengan faktur dan sisa setiap barisnya', async () => {
    server.use(
      signedInAs(admin),
      serveInvoice(salesInvoice.posted({ settlement: untouched })),
      ...serveForm(options),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', { name: invoiceCycle.detailTitle('INV/2026/03/0001') });
    await chooseAction(user, buttonName);

    await screen.findByRole('heading', { name: text.newTitle });
    // The title shows while the form loads; it is in once it can be saved.
    await screen.findByRole('button', { name: shared.save });
    expect(window.location.search).toBe(`?sales_invoice_id=${invoiceId}`);
    expect(await screen.findByTitle(/INV\/2026\/03\/0001/)).toBeInTheDocument();
    await waitFor(() => {
      expect(amountOf(1)).toHaveValue('10.000.000,00');
    });
    expect(amountOf(2)).toHaveValue('1.000.000,00');
    expect(screen.getByLabelText(text.totalLabel)).toHaveTextContent('12.100.000,00');
  });

  it('ditolak tanpa izin credit_note.create sebelum baris faktur dan pilihan form diminta', async () => {
    const asked: string[] = [];
    server.use(
      signedInAs(salesInvoiceReader),
      http.get('/api/v1/credit-notes/form-options', ({ response }) => {
        asked.push('form-options');
        return response(200).json(options);
      }),
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) => {
        asked.push('invoice-lines');
        return response(200).json({ items: [taxedLine, plainLine] });
      }),
    );
    renderApp(`/sales/credit-notes/new?sales_invoice_id=${invoiceId}`);

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(asked).toEqual([]);
  });

  it('dibuka kosong bila fakturnya tidak lagi ditawarkan', async () => {
    server.use(signedInAs(admin), ...serveForm({ currency: idr, invoices: [] }));
    renderApp(`/sales/credit-notes/new?sales_invoice_id=${invoiceId}`);

    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });
    expect(await screen.findByText(text.chooseInvoice)).toBeInTheDocument();
    expect(
      screen.queryByRole('textbox', { name: shared.inLine(text.amountLabel, 1) }),
    ).not.toBeInTheDocument();
  });

  it('terisi dengan sisa terkini, bukan sisa yang tersimpan sejak form dibuka sebelumnya', async () => {
    server.use(
      signedInAs(admin),
      serveInvoice(salesInvoice.posted({ settlement: untouched })),
      ...serveForm(options),
    );
    const { router } = renderApp(`/sales/credit-notes/new?sales_invoice_id=${invoiceId}`);
    await waitFor(() => {
      expect(amountOf(1)).toHaveValue('10.000.000,00');
    });

    // A Nota Kredit posted meanwhile cancelled 5.000.000 more of line 1.
    await router.navigate({
      to: '/sales/invoices/$salesInvoiceId',
      params: { salesInvoiceId: invoiceId },
    });
    await screen.findByRole('heading', { name: invoiceCycle.detailTitle('INV/2026/03/0001') });
    server.use(
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
        response(200).json({
          items: [
            { ...taxedLine, cancelled: '7000000', dpp_left: '4583333', ppn_left: '550000' },
            plainLine,
          ],
        }),
      ),
    );
    await router.navigate({
      to: '/sales/credit-notes/new',
      search: { sales_invoice_id: invoiceId },
    });

    await waitFor(() => {
      expect(amountOf(1)).toHaveValue('5.000.000,00');
    });
  });

  it('memuat baris faktur yang baru bila alamatnya berpindah ke faktur lain', async () => {
    const otherId = '0190f1d2-0000-7000-8000-00000000f002';
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/form-options', ({ response }) =>
        response(200).json({
          ...options,
          invoices: options.invoices.flatMap((offered) => [offered, { ...offered, id: otherId }]),
        }),
      ),
      http.get('/api/v1/credit-notes/invoice-lines', ({ request, response }) => {
        const asked = new URL(request.url).searchParams.get('sales_invoice_id');
        return response(200).json({ items: asked === otherId ? [plainLine] : [taxedLine] });
      }),
    );
    const { router } = renderApp(`/sales/credit-notes/new?sales_invoice_id=${invoiceId}`);
    await waitFor(() => {
      expect(amountOf(1)).toHaveValue('10.000.000,00');
    });

    await router.navigate({
      to: '/sales/credit-notes/new',
      search: { sales_invoice_id: otherId },
    });

    await waitFor(() => {
      expect(amountOf(1)).toHaveValue('1.000.000,00');
    });
  });

  it('dibuka kosong bila yang diberikan bukan id faktur', async () => {
    server.use(signedInAs(admin), ...serveForm(options));
    renderApp('/sales/credit-notes/new?sales_invoice_id=bukan-id');

    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });
    expect(await screen.findByText(text.chooseInvoice)).toBeInTheDocument();
  });

  it('memilih fakturnya dan menampilkan barisnya untuk dicentang bila baris faktur baru terbaca kemudian', async () => {
    const user = userEvent.setup();
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
        response(404).json({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          code: 'NOT_FOUND',
        }),
      ),
      ...serveForm(options),
    );
    renderApp(`/sales/credit-notes/new?sales_invoice_id=${invoiceId}`);

    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });
    expect(await screen.findByTitle(/INV\/2026\/03\/0001/)).toBeInTheDocument();
    expect(await screen.findByText(text.invoiceLinesFailed)).toBeInTheDocument();
    expect(
      screen.queryByRole('textbox', { name: shared.inLine(text.amountLabel, 1) }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: text.pickAllLabel })).toBeDisabled();

    server.use(
      http.get('/api/v1/credit-notes/invoice-lines', ({ response }) =>
        response(200).json({ items: [taxedLine, plainLine] }),
      ),
    );
    await user.click(screen.getByRole('button', { name: messages.retry }));
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: text.pickAllLabel })).toBeEnabled();
    });
    await user.click(screen.getByRole('checkbox', { name: text.pickAllLabel }));

    expect(amountOf(1)).toHaveValue('10.000.000,00');
  });
});
