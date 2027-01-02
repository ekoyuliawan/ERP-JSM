import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { Me, SalesInvoice } from '../lib/api/client';
import { formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { amountText } from '../test/amount';
import { typeDate } from '../test/date';
import { deferred } from '../test/deferred';
import { admin, salesInvoiceReader, signedInAs } from '../test/auth';
import { chooseAction, confirmPosting, moreActions } from '../test/cycle';
import { salesInvoice } from '../test/documents';
import { handoverId, handoverSummary } from '../test/invoiceHandover';
import {
  bpo,
  jasa,
  otherRevenue,
  ppn12,
  receivables,
  reimb,
  revenue,
  noListSummary,
  noHandoverSummary,
} from '../test/fixtures';
import { pagesWithoutData } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { expectRequired } from '../test/required';
import { trailStep } from '../test/trail';
import { answer, expectNoQuestion, leave, unsavedQuestion } from '../test/unsavedChanges';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';

const text = messages.salesInvoices;
const shared = messages.documentForm;
const cycle = cycleText(salesInvoices);
const invoiceId = salesInvoice.draft().id;

/** Two lines whose rounding the page shows exactly as the server worked it out. */
const content: Partial<SalesInvoice> = {
  customer_reference: 'PO-77',
  notes: 'Tagihan Maret',
  lines: [
    {
      line_no: 1,
      item: jasa,
      description: 'Jasa Outsourcing Maret',
      quantity: '2.5',
      unit: 'Orang',
      unit_price: '100001',
      amount: '250002.5',
      tax_code: ppn12,
      dpp_amount: '229168.96',
      ppn_amount: '27500.28',
      revenue_account: revenue,
      cost_center: bpo,
      cancelled: '0',
      incomplete: false,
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
      revenue_account: otherRevenue,
      cancelled: '0',
      incomplete: false,
    },
  ],
  subtotal: '350002.51',
  total_dpp: '229168.96',
  total_ppn: '27500.28',
  total: '377502.79',
};

/** A reviewer who may post Sales Invoices but not submit them. */
const reviewer: Me = {
  ...salesInvoiceReader,
  id: '0190f1d2-7a3b-7c4d-8e5f-6a7b8c9d0e34',
  email: 'pemeriksa@jsm.co.id',
  name: 'Pemeriksa JSM',
  permissions: ['sales_invoice.read', 'sales_invoice.post'],
};

const draft = salesInvoice.draft(content);
const submitted = salesInvoice.submitted(content);
const posted = salesInvoice.posted(content, { postedBy: reviewer });

const serveDraft = http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
  response(200).json(draft),
);

async function openDetailAs(me = admin) {
  server.use(signedInAs(me), serveDraft);
  const user = userEvent.setup();
  renderApp(`/sales/invoices/${invoiceId}`);
  await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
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
  it('menampilkan perkiraan PPh 23 dari server hanya bila Pelanggan Pemotong PPh 23, di luar Total', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(salesInvoice.posted({ ...content, estimated_pph23: '5000.05' })),
      ),
    );
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('INV/2026/03/0001') });

    expect(screen.getByLabelText(text.estimatedPph23Label)).toHaveTextContent('5.000,05');
    expect(screen.getByRole('status', { name: text.totalLabel })).toHaveTextContent('377.502,79');
  });

  it('tidak menampilkan perkiraan PPh 23 untuk Pelanggan yang bukan Pemotong', async () => {
    await openDetailAs();

    expect(screen.queryByLabelText(text.estimatedPph23Label)).not.toBeInTheDocument();
  });

  it('menandai Draf yang belum lengkap, totalnya sementara, dan isian yang kosong', async () => {
    const [first] = salesInvoice.draft().lines;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(
          salesInvoice.draft({
            provisional: true,
            lines: [
              ...(first === undefined ? [] : [first]),
              {
                line_no: 2,
                description: 'Lembur menyusul',
                unit: '',
                incomplete: true,
                cancelled: '0',
              },
            ],
          }),
        ),
      ),
    );
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.getByRole('status', { name: shared.provisionalTotalLabel })).toHaveTextContent(
      '13.320.000,00',
    );
    expect(screen.queryByRole('status', { name: text.totalLabel })).not.toBeInTheDocument();
    const row = lineRow('Lembur menyusul');
    expect(within(row).getByText(shared.incompleteLabel)).toBeInTheDocument();
    expect(within(row).queryByText(text.dppLabel)).not.toBeInTheDocument();
    expect(within(row).getAllByText('–').length).toBeGreaterThanOrEqual(3);
    // Beside its status, and on its line.
    expect(screen.getAllByText(shared.incompleteLabel)).toHaveLength(2);
    expect(screen.getByRole('button', { name: cycle.submit })).not.toHaveClass('ant-btn-primary');
  });

  it('menampilkan seluruh field, baris, dan total sebagaimana dihitung server', async () => {
    await openDetailAs();

    expect(screen.getByText('SINAR — PT Sinar Jaya')).toBeInTheDocument();
    expect(screen.getByText('10 Mar 2026')).toBeInTheDocument();
    expect(screen.getByText('9 Apr 2026')).toBeInTheDocument();
    expect(screen.getByText('PO-77')).toBeInTheDocument();
    expect(screen.getByText('Tagihan Maret')).toBeInTheDocument();
    expect(screen.getByText(text.currencyValue('IDR', '1'))).toBeInTheDocument();
    expect(
      screen.getByText(messages.documentStatus.DRAFT, { selector: '[data-status]' }),
    ).toBeInTheDocument();

    const service = within(lineRow('Jasa Outsourcing Maret'));
    expect(service.getByText('Jasa Outsourcing')).toBeInTheDocument();
    expect(service.getByText('JASA')).toBeInTheDocument();
    expect(service.getByText('2,5')).toBeInTheDocument();
    expect(service.getByText('Orang')).toBeInTheDocument();
    expect(service.getByText(amountText('100.001,00'))).toBeInTheDocument();
    expect(service.getByText(amountText('250.002,50'))).toBeInTheDocument();
    expect(service.getByText('PPN12')).toBeInTheDocument();
    expect(service.getByText('PPN 12%')).toBeInTheDocument();
    expect(service.getByText(amountText('229.168,96'))).toBeInTheDocument();
    expect(service.getByText(amountText('27.500,28'))).toBeInTheDocument();
    expect(
      service.getByText(`${text.revenueAccountLabel}: 4101 — Pendapatan Jasa`),
    ).toBeInTheDocument();
    expect(service.getByText('BPO')).toBeInTheDocument();
    expect(service.getByText('Business Process')).toBeInTheDocument();
    const shipping = within(lineRow('Biaya kirim'));
    expect(shipping.getByText(text.noTax)).toBeInTheDocument();
    expect(shipping.getByText(amountText('33.333,335'))).toBeInTheDocument();
    expect(
      shipping.getByText(`${text.revenueAccountLabel}: 4102 — Pendapatan Lain`),
    ).toBeInTheDocument();

    expect(screen.getByLabelText(text.subtotalLabel)).toHaveTextContent('350.002,51');
    expect(screen.getByLabelText(text.totalDppLabel)).toHaveTextContent('229.168,96');
    expect(screen.getByLabelText(text.totalPpnLabel)).toHaveTextContent('27.500,28');
    expect(screen.getByRole('status', { name: text.totalLabel })).toHaveTextContent('377.502,79');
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
        response(200).json({ items: [], total: 0, summary: noListSummary }),
      ),
      http.get('/api/v1/sales-invoices/filter-options', ({ response }) =>
        response(200).json({ customers: [] }),
      ),
    );
    const user = await openDetailAs();

    expect(screen.getByRole('link', { name: cycle.edit })).toHaveAttribute(
      'href',
      `/sales/invoices/${invoiceId}/edit`,
    );
    await user.click(screen.getByRole('button', { name: cycle.delete }));
    await user.click(await screen.findByRole('button', { name: cycle.confirmDelete }));

    await screen.findByRole('heading', { name: text.title });
    expect(deletes).toEqual([{ id: invoiceId, version: '3' }]);
  });

  it('tidak menawarkan ubah atau hapus kepada User tanpa sales_invoice.create', async () => {
    await openDetailAs(salesInvoiceReader);

    expect(screen.queryByRole('link', { name: cycle.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.delete })).not.toBeInTheDocument();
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

    await user.click(screen.getByRole('button', { name: cycle.submit }));

    expect(
      await screen.findByText(messages.documentStatus.SUBMITTED, { selector: '[data-status]' }),
    ).toBeInTheDocument();
    expect(sent).toEqual([{ id: invoiceId, body: { version: 3 } }]);
    expect(screen.getByText('PT Sinar Jaya')).toBeInTheDocument();
    expect(screen.getByText('Jl. Gatot Subroto 1, Jakarta')).toBeInTheDocument();
    expect(screen.getByText(`${text.billedNpwpLabel} 0012345678901000`)).toBeInTheDocument();
    expect(screen.getByText(`${text.billedNitkuLabel} 0012345678901000000000`)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: cycle.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: cycle.returnToDraft })).toBeInTheDocument();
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

    await user.click(screen.getByRole('button', { name: cycle.submit }));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(cycle.submitRejected)).toBeInTheDocument();
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Pelanggan nonaktif',
      'Baris 1: Barang/Jasa JASA nonaktif',
      'Akun PPN Keluaran belum dipetakan di Pemetaan Akun',
      'Tanggal 2026-03-10 tidak berada di Periode Fiskal yang terbuka',
    ]);
    expect(
      screen.getByText(messages.documentStatus.DRAFT, { selector: '[data-status]' }),
    ).toBeInTheDocument();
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
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: cycle.returnToDraft }));
    const dialog = within(
      await screen.findByRole('dialog', { name: cycle.returnTitle('DRAFT-0001') }),
    );
    expect(dialog.getByText(cycle.returnHelpOnHome(admin.name))).toBeInTheDocument();
    const reason = dialog.getByLabelText(messages.returnForm.reasonLabel);
    expect(reason).toBeRequired();
    await user.type(reason, ' Harga baris 2 belum sesuai PO ');
    await user.click(dialog.getByRole('button', { name: cycle.returnToDraft }));

    expect(
      await screen.findByText(messages.documentStatus.DRAFT, { selector: '[data-status]' }),
    ).toBeInTheDocument();
    expect(sent).toEqual([{ version: 4, reason: 'Harga baris 2 belum sesuai PO' }]);
    expect(screen.queryByText(text.billedCustomerLabel)).not.toBeInTheDocument();
    expect(screen.queryByText('Jl. Gatot Subroto 1, Jakarta')).not.toBeInTheDocument();
  });

  it('tidak menawarkan Ajukan kepada User tanpa sales_invoice.submit', async () => {
    await openDetailAs(salesInvoiceReader);

    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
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

    expect(await screen.findByText(cycle.notFound)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: cycle.backToList })).toHaveAttribute(
      'href',
      '/sales/invoices',
    );
  });

  it('memposting Faktur Diajukan lalu menampilkan nomornya dan Entri Jurnal yang menaut ke Buku Besar', async () => {
    const sent: unknown[] = [];
    server.use(
      // An Akun links to the Buku Besar only for one who may open it.
      signedInAs({ ...reviewer, permissions: [...reviewer.permissions, 'journal_entry.read'] }),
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
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    await confirmPosting(user);

    expect(
      await screen.findByRole('heading', { name: cycle.detailTitle('INV/2026/03/0001') }),
    ).toBeInTheDocument();
    expect(sent).toEqual([{ version: 4 }]);
    expect(
      screen.getByText(messages.documentStatus.POSTED, { selector: '[data-status]' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.post })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.returnToDraft })).not.toBeInTheDocument();
    const entry = screen.getByRole('region', { name: cycle.journalEntryTitle });
    const ledger = new URL(
      within(entry)
        .getByRole('link', { name: shared.refLabel('1201', 'Piutang Usaha') })
        .getAttribute('href') ?? '',
      'http://localhost',
    );
    expect(ledger.pathname).toBe('/finance/general-ledger');
    expect(ledger.searchParams.get('account_id')).toBe(receivables.id);
    expect(ledger.searchParams.get('date_from')).toBe('2026-03-10');
    expect(ledger.searchParams.get('date_to')).toBe('2026-03-10');
  });

  it('menampilkan alasan Faktur Penjualan belum dapat diposting dan membiarkannya Diajukan', async () => {
    const scrolled = vi.fn();
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      scrolled(this);
    });
    const refusal = {
      type: 'about:blank',
      title: 'Unprocessable Entity',
      status: 422,
      code: 'ACCOUNT_NOT_POSTABLE' as const,
      errors: [
        {
          field: 'lines.0.revenue_account_id',
          code: 'ACCOUNT_NOT_POSTABLE' as const,
          message: 'Akun 4101 nonaktif',
        },
      ],
    };
    server.use(
      signedInAs(reviewer),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(submitted),
      ),
      // What refuses the Posting refuses its preview too.
      http.get('/api/v1/sales-invoices/{salesInvoiceId}/journal-preview', ({ response }) =>
        response(422).json(refusal),
      ),
      http.post('/api/v1/sales-invoices/{salesInvoiceId}/post', ({ response }) =>
        response(422).json(refusal),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    await confirmPosting(user);

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(cycle.postRejected)).toBeInTheDocument();
    // The head stays on screen while the page is scrolled, so the page scrolls to the reason.
    expect(scrolled).toHaveBeenCalledWith(alert.closest('[tabindex="-1"]')?.parentElement);
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Baris 1: Akun 4101 nonaktif']);
    expect(
      screen.getByText(messages.documentStatus.SUBMITTED, { selector: '[data-status]' }),
    ).toBeInTheDocument();
  });

  it('tidak menawarkan Posting kepada User tanpa sales_invoice.post', async () => {
    server.use(
      signedInAs(salesInvoiceReader),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(submitted),
      ),
    );
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByRole('button', { name: cycle.post })).not.toBeInTheDocument();
  });

  describe('Void', () => {
    const voided = salesInvoice.voided(content, { postedBy: reviewer });
    const servePosted = http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
      response(200).json(posted),
    );

    async function openVoidDialog(user: ReturnType<typeof userEvent.setup>) {
      const { router } = renderApp(`/sales/invoices/${invoiceId}`);
      await screen.findByRole('heading', { name: cycle.detailTitle('INV/2026/03/0001') });
      await chooseAction(user, cycle.void);
      const dialog = await screen.findByRole('dialog', {
        name: cycle.voidTitle('INV/2026/03/0001'),
      });
      return { dialog, router };
    }

    const reasonOf = (dialog: HTMLElement) =>
      within(dialog).getByLabelText(messages.voidForm.reasonLabel);

    it('bertanya sebelum alasan yang diketik hilang lewat Ctrl K, lalu meneruskannya', async () => {
      server.use(signedInAs(admin), servePosted, pagesWithoutData);
      const user = userEvent.setup();
      const { dialog, router } = await openVoidDialog(user);
      await user.type(reasonOf(dialog), 'Salah harga');

      await user.keyboard('{Control>}k{/Control}');
      await user.keyboard(`${messages.nav.customers}{Enter}`);
      await answer(user, 'stay');

      expect(reasonOf(dialog)).toHaveValue('Salah harga');
      expect(window.location.pathname).toBe(`/sales/invoices/${invoiceId}`);
      leave(router, '/sales/customers');
      await answer(user, 'discard');
      await waitFor(() => {
        expect(window.location.pathname).toBe('/sales/customers');
      });
    });

    it('bertanya sebelum menutup dialog yang alasannya sudah diketik', async () => {
      server.use(signedInAs(admin), servePosted);
      const user = userEvent.setup();
      const { dialog } = await openVoidDialog(user);
      await user.type(reasonOf(dialog), 'Salah harga');
      const cancel = () =>
        user.click(within(dialog).getByRole('button', { name: messages.voidForm.cancel }));

      await cancel();
      await answer(user, 'stay');
      expect(reasonOf(dialog)).toHaveValue('Salah harga');

      await cancel();
      await answer(user, 'discard');
      await waitFor(() => {
        expect(dialog).not.toBeInTheDocument();
      });
    });

    it('tidak bertanya selama hanya berisi tanggal hari ini yang diisikan aplikasi', async () => {
      server.use(signedInAs(admin), servePosted);
      const user = userEvent.setup();
      const { dialog } = await openVoidDialog(user);
      expectRequired(dialog, [messages.voidForm.dateLabel, messages.voidForm.reasonLabel]);
      await user.click(within(dialog).getByLabelText(messages.voidForm.dateLabel));
      await user.tab();

      await user.click(within(dialog).getByRole('button', { name: messages.voidForm.cancel }));

      expectNoQuestion();
      await waitFor(() => {
        expect(dialog).not.toBeInTheDocument();
      });
    });

    it('tidak bertanya sesudah Void berhasil, juga bila perpindahan sempat ditahan', async () => {
      const held = deferred();
      server.use(
        signedInAs(admin),
        servePosted,
        http.post('/api/v1/sales-invoices/{salesInvoiceId}/void', async ({ response }) => {
          await held.promise;
          return response(200).json(voided);
        }),
        pagesWithoutData,
      );
      const user = userEvent.setup();
      const { dialog, router } = await openVoidDialog(user);
      await user.type(reasonOf(dialog), 'Salah harga');
      await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));
      leave(router, '/sales/customers');
      await unsavedQuestion();

      held.resolve();

      await waitFor(() => {
        expect(window.location.pathname).toBe('/sales/customers');
      });
      await waitFor(expectNoQuestion);
    });

    it('mem-void dengan tanggal dan alasan lalu menampilkan Jurnal Pembalik yang menaut ke Buku Besar', async () => {
      const voids: unknown[] = [];
      server.use(
        signedInAs(admin),
        servePosted,
        http.post('/api/v1/sales-invoices/{salesInvoiceId}/void', async ({ request, response }) => {
          voids.push(await request.json());
          return response(200).json(voided);
        }),
      );
      const user = userEvent.setup();
      const { dialog } = await openVoidDialog(user);

      const date = within(dialog).getByLabelText(messages.voidForm.dateLabel);
      await typeDate(user, date, '2/4/2026');
      await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah harga');
      await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

      expect(
        await screen.findByText(messages.documentStatus.VOIDED, { selector: '[data-status]' }),
      ).toBeInTheDocument();
      expect(voids).toEqual([{ version: 5, void_date: '2026-04-02', reason: 'Salah harga' }]);
      const voidStep = trailStep(cycle.voidedLabel);
      expect(voidStep).toHaveTextContent(`${cycle.voidReasonShownLabel}: Salah harga`);
      expect(voidStep).toHaveTextContent(formatDateTime('2026-04-02T02:00:00Z'));
      expect(voidStep).toHaveTextContent(admin.name);
      const reversal = screen.getByRole('region', { name: cycle.reversalTitle });
      const ledger = new URL(
        within(reversal)
          .getByRole('link', { name: shared.refLabel('1201', 'Piutang Usaha') })
          .getAttribute('href') ?? '',
        'http://localhost',
      );
      expect(ledger.searchParams.get('account_id')).toBe(receivables.id);
      expect(ledger.searchParams.get('date_from')).toBe('2026-04-02');
      expect(screen.getByRole('region', { name: cycle.journalEntryTitle })).toBeInTheDocument();
      expect(await moreActions(user)).not.toContain(cycle.void);
    });

    it('menempatkan penolakan tanggal void dari server pada field-nya dan membiarkan faktur Diposting', async () => {
      server.use(
        signedInAs(admin),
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
      const { dialog } = await openVoidDialog(user);

      const date = within(dialog).getByLabelText(messages.voidForm.dateLabel);
      await typeDate(user, date, '31/3/2026');
      await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah harga');
      await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

      expect(
        await within(dialog).findByText(
          'Tanggal 2026-03-31 tidak berada di Periode Fiskal yang terbuka',
        ),
      ).toBeInTheDocument();
      expect(within(dialog).getByLabelText(messages.voidForm.dateLabel)).toHaveAttribute(
        'aria-invalid',
        'true',
      );
      expect(
        screen.getByText(messages.documentStatus.POSTED, { selector: '[data-status]' }),
      ).toBeInTheDocument();
    });

    it('hanya menawarkan Void kepada pemegang sales_invoice.void untuk faktur yang diposting', async () => {
      server.use(signedInAs(reviewer), servePosted);
      const user = userEvent.setup();
      renderApp(`/sales/invoices/${invoiceId}`);
      await screen.findByRole('heading', { name: cycle.detailTitle('INV/2026/03/0001') });

      expect(await moreActions(user)).not.toContain(cycle.void);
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
    await screen.findByRole('heading', { name: cycle.detailTitle('INV/2026/03/0001') });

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
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByRole('link', { name: messages.reports.print })).not.toBeInTheDocument();
  });
});

describe('Tanda Terima di Faktur Penjualan', () => {
  const handover = messages.invoiceHandovers;

  async function openPosted(...items: ReturnType<typeof handoverSummary>[]) {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(posted),
      ),
      http.get('/api/v1/invoice-handovers', ({ response }) =>
        response(200).json({ items, total: items.length, summary: noHandoverSummary }),
      ),
    );
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('INV/2026/03/0001') });
  }

  it('menawarkan Buat Tanda Terima, terisi fakturnya, selama belum ada', async () => {
    await openPosted(handoverSummary({ status: 'CANCELLED' }));

    const create = await screen.findByRole('link', { name: handover.create });
    expect(create).toHaveAttribute(
      'href',
      `/sales/invoice-handovers/new?customer_id=${posted.customer.id}&invoice_id=${invoiceId}`,
    );
  });

  it('menampilkan Tanda Terima dengan status dan tanggal terima, tanpa tombol buat', async () => {
    await openPosted(handoverSummary({ status: 'RECEIVED', received_date: '2026-03-17' }));

    expect(await screen.findByRole('link', { name: 'TTF/2026/03/0001' })).toHaveAttribute(
      'href',
      `/sales/invoice-handovers/${handoverId}`,
    );
    expect(
      screen.getByText(handover.relatedReceived(handover.status.RECEIVED, '17 Mar 2026')),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: handover.create })).not.toBeInTheDocument();
  });
});
