import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { admin, signedInAs, signedOut } from '../test/auth';
import { salesInvoice } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const id = '0190f1d2-0000-7000-8000-000000000001';
const failed = () => new HttpResponse(null, { status: 500 });
const reports = messages.reports;

// Every print page, with the heading it keeps when what it prints cannot be loaded (#252).
const documents = [
  {
    path: `/print/sales/invoices/${id}`,
    api: '/api/v1/sales-invoices/{salesInvoiceId}',
    title: messages.salesInvoicePrint.title,
    message: messages.salesInvoicePrint.loadFailed,
  },
  {
    path: `/print/sales/customer-payments/${id}`,
    api: '/api/v1/customer-payments/{customerPaymentId}',
    title: messages.customerPaymentPrint.title,
    message: messages.customerPaymentPrint.loadFailed,
  },
  {
    path: `/print/sales/credit-notes/${id}`,
    api: '/api/v1/credit-notes/{creditNoteId}',
    title: messages.creditNotePrint.title,
    message: messages.creditNotePrint.loadFailed,
  },
  {
    path: `/print/cash-bank/disbursements/${id}`,
    api: '/api/v1/cash-disbursements/{cashDisbursementId}',
    title: messages.cashDisbursementPrint.title,
    message: messages.cashDisbursementPrint.loadFailed,
  },
  {
    path: `/print/cash-bank/receipts/${id}`,
    api: '/api/v1/cash-receipts/{cashReceiptId}',
    title: messages.cashReceiptPrint.title,
    message: messages.cashReceiptPrint.loadFailed,
  },
  {
    path: `/print/cash-bank/reconciliations/${id}`,
    api: '/api/v1/bank-reconciliations/{bankReconciliationId}',
    title: messages.bankReconciliations.printTitle,
    message: messages.bankReconciliations.loadFailed,
  },
  {
    path: '/print/finance/trial-balance',
    api: '/api/v1/reports/trial-balance',
    title: reports.trialBalanceTitle,
    message: reports.loadFailed,
  },
  {
    path: '/print/finance/general-ledger?account_id=0190f1d2-0000-7000-8000-0000000a1101',
    api: '/api/v1/reports/general-ledger',
    title: reports.generalLedgerTitle,
    message: reports.loadFailed,
  },
  {
    path: '/print/finance/profit-and-loss',
    api: '/api/v1/reports/profit-and-loss',
    title: reports.profitAndLossTitle,
    message: reports.loadFailed,
  },
  {
    path: '/print/finance/balance-sheet',
    api: '/api/v1/reports/balance-sheet',
    title: reports.balanceSheetTitle,
    message: reports.loadFailed,
  },
  {
    path: '/print/sales/receivables-aging',
    api: '/api/v1/reports/receivables-aging',
    title: messages.receivablesAging.title,
    message: reports.loadFailed,
  },
  {
    path: '/print/sales/unreceived-withholding-certificates',
    api: '/api/v1/reports/unreceived-withholding-certificates',
    title: messages.withholdingCertificates.reportTitle,
    message: messages.withholdingCertificates.reportLoadFailed,
  },
] as const;

describe('Halaman cetak yang gagal dimuat', () => {
  it.each(documents)('$path tetap berjudul dan menawarkan Coba lagi', async (page) => {
    let requests = 0;
    server.use(
      signedInAs(admin),
      http.get(page.api, ({ response }) => {
        requests += 1;
        return response.untyped(failed());
      }),
    );
    const user = userEvent.setup();
    renderApp(page.path);

    expect(await screen.findByText(page.message)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: page.title })).toBeInTheDocument();
    const before = requests;
    await user.click(screen.getByRole('button', { name: messages.retry }));

    await screen.findByText(page.message);
    expect(requests).toBeGreaterThan(before);
  });

  // The reports, whose Cetak stands over the page whatever it holds.
  it.each(documents.slice(6))('$path tidak menawarkan Cetak yang hidup', async (page) => {
    server.use(
      signedInAs(admin),
      http.get(page.api, ({ response }) => response.untyped(failed())),
    );
    renderApp(page.path);

    await screen.findByText(page.message);
    expect(screen.getByRole('button', { name: reports.print })).toBeDisabled();
  });

  it.each(documents)('$path juga bila sesi tidak bisa dibaca', async (page) => {
    let requests = 0;
    server.use(
      http.get('/api/v1/me', ({ response }) => {
        requests += 1;
        return response.untyped(failed());
      }),
    );
    const user = userEvent.setup();
    renderApp(page.path);

    expect(await screen.findByText(messages.printLoadFailed)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    const before = requests;
    await user.click(screen.getByRole('button', { name: messages.retry }));

    await screen.findByText(messages.printLoadFailed);
    expect(requests).toBeGreaterThan(before);
  });

  // The voucher prints, which share one loader, and the reconciliation's, which has its own.
  it.each(documents.slice(0, 6))('$path berjudul selagi memuat', async (page) => {
    server.use(
      signedInAs(admin),
      http.get(page.api, async ({ response }) => {
        await delay('infinite');
        return response.untyped(failed());
      }),
    );
    renderApp(page.path);

    expect(await screen.findByRole('heading', { level: 1, name: page.title })).toBeInTheDocument();
  });

  it('tidak sempat menampilkan pesan gagal bila sesinya sudah berakhir', async () => {
    server.use(signedOut);
    let shown = false;
    const watcher = new MutationObserver(() => {
      shown ||= screen.queryByText(messages.printLoadFailed) !== null;
    });
    watcher.observe(document.body, { childList: true, subtree: true });
    renderApp('/print/finance/trial-balance');

    expect(await screen.findByLabelText(messages.auth.emailLabel)).toBeInTheDocument();
    watcher.disconnect();
    expect(shown).toBe(false);
  });

  it('berjudul selagi sesi dibaca', async () => {
    server.use(
      http.get('/api/v1/me', async ({ response }) => {
        await delay('infinite');
        return response.untyped(failed());
      }),
    );
    renderApp('/print/finance/trial-balance');

    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
  });

  it('tidak menawarkan Coba lagi untuk dokumen yang tidak ada', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response.untyped(new HttpResponse(null, { status: 404 })),
      ),
    );
    renderApp(`/print/sales/invoices/${id}`);

    expect(await screen.findByText(messages.salesInvoicePrint.notFound)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: messages.salesInvoicePrint.title }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: messages.retry })).not.toBeInTheDocument();
  });

  it('mencetak sesudah Coba lagi berhasil, dengan fokus tetap di isi halaman', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response.untyped(failed()),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/print/sales/invoices/${id}`);
    const retry = await screen.findByRole('button', { name: messages.retry });

    server.use(
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
        response(200).json(salesInvoice.posted()),
      ),
    );
    await user.click(retry);

    expect(await screen.findByRole('button', { name: messages.reports.print })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveFocus();
  });
});
