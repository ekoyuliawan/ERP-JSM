import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http as anyRequest, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';
import { signedIn, signedOut } from '../test/auth';
import { salesInvoice } from '../test/documents';
import { visit } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { server } from '../test/server';

const tab = (name: string) => `${name} · ${messages.appName}`;
const cycle = cycleText(salesInvoices);

async function expectTab(name: string) {
  await waitFor(() => {
    expect(document.title).toBe(tab(name));
  });
}

const missing = () =>
  HttpResponse.json(
    { type: 'about:blank', title: 'Not Found', status: 404, code: 'NOT_FOUND' },
    { status: 404 },
  );

describe('judul tab', () => {
  it('menyebut halaman menu, juga setelah berpindah', async () => {
    server.use(
      signedIn,
      anyRequest.get('*/api/v1/sales-invoices*', missing),
      anyRequest.get('*/api/v1/customers*', missing),
    );
    renderApp('/sales/invoices?status=DRAFT');

    await expectTab(messages.nav.salesInvoices);
    await visit(userEvent.setup(), messages.nav.sales, messages.nav.customers);
    await expectTab(messages.nav.customers);
  });

  it('menyebut nomor dokumen yang diposting di detailnya', async () => {
    const posted = salesInvoice.posted();
    server.use(
      signedIn,
      anyRequest.get(`*/api/v1/sales-invoices/${posted.id}`, () => HttpResponse.json(posted)),
    );
    renderApp(`/sales/invoices/${posted.id}`);

    await expectTab(cycle.detailTitle(String(posted.number)));
  });

  it('menyebut kode Draf di detail Draf dan di form ubahnya', async () => {
    const draft = salesInvoice.draft();
    server.use(
      signedIn,
      anyRequest.get(`*/api/v1/sales-invoices/${draft.id}`, () => HttpResponse.json(draft)),
      anyRequest.get('*/api/v1/sales-invoices/form-options', () =>
        HttpResponse.json({
          currency: draft.currency,
          customers: [],
          items: [],
          tax_codes: [],
          cost_centers: [],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${draft.id}`);

    await expectTab(cycle.detailTitle(draft.draft_code));
    await user.click(await screen.findByRole('link', { name: cycle.edit }));
    await expectTab(messages.salesInvoices.editTitle(draft.draft_code));
  });

  it('kembali ke nama halaman saat meninggalkan dokumen', async () => {
    const draft = salesInvoice.draft();
    server.use(
      signedIn,
      anyRequest.get(`*/api/v1/sales-invoices/${draft.id}`, () => HttpResponse.json(draft)),
      anyRequest.get('*/api/v1/sales-invoices*', missing),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${draft.id}`);
    await expectTab(cycle.detailTitle(draft.draft_code));

    const breadcrumb = screen.getByRole('navigation', { name: messages.nav.breadcrumb });
    await user.click(within(breadcrumb).getByRole('link', { name: messages.nav.salesInvoices }));

    await expectTab(messages.nav.salesInvoices);
  });

  it('menyebut halaman masuk', async () => {
    server.use(signedOut);
    renderApp('/login');

    await expectTab(messages.auth.title);
  });

  it('menyebut nomor dokumen di cetakannya', async () => {
    const posted = salesInvoice.posted();
    server.use(
      signedIn,
      anyRequest.get(`*/api/v1/sales-invoices/${posted.id}`, () => HttpResponse.json(posted)),
    );
    renderApp(`/print/sales/invoices/${posted.id}`);

    await expectTab(cycle.detailTitle(String(posted.number)));
  });

  it.each([
    ['/print/sales/invoices/0190f1d2-0000-7000-8000-00000000f001', messages.nav.salesInvoices],
    [
      '/print/finance/trial-balance?date_from=2027-01-01&date_to=2027-01-31',
      messages.reports.trialBalanceTitle,
    ],
  ])('menyebut yang dicetak di %s', async (path, name) => {
    server.use(
      signedIn,
      anyRequest.get('*/api/v1/sales-invoices*', missing),
      anyRequest.get('*/api/v1/reports/*', missing),
    );
    renderApp(path);

    await expectTab(name);
  });
});
