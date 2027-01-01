import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { CustomerPaymentSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { typeDate } from '../test/date';
import { admin, customerPaymentReader, signedInAs, warehouseStaff } from '../test/auth';
import { openDates, openFilters } from '../test/filters';
import { bcaRef, budi, idr, kasKecilRef, sinar, noListSummary } from '../test/fixtures';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';

const text = messages.customerPayments;
const { refLabel } = messages.documentForm;

function summary(
  fields: Partial<CustomerPaymentSummary> & Pick<CustomerPaymentSummary, 'id' | 'draft_code'>,
): CustomerPaymentSummary {
  return {
    returned: false,
    status: 'DRAFT',
    customer: sinar,
    cash_account: bcaRef,
    document_date: '2026-12-10',
    currency: idr,
    cash_received: '1000000',
    total_settled: '1020000',
    ...fields,
  };
}

const draft = summary({ id: '0190f1d2-0000-7000-8000-00000000f101', draft_code: 'DRAFT-0002' });
const posted = summary({
  id: '0190f1d2-0000-7000-8000-00000000f102',
  draft_code: 'DRAFT-0001',
  number: 'PP/KAS/2026/12/0001',
  status: 'POSTED',
  customer: budi,
  cash_account: kasKecilRef,
  document_date: '2026-12-05',
  cash_received: '250000.5',
  total_settled: '250500.5',
});

/** The queries the list asked the server, newest last. */
function serveList(queries: URLSearchParams[]) {
  return [
    http.get('/api/v1/customer-payments', ({ request, response }) => {
      queries.push(new URL(request.url).searchParams);
      return response(200).json({ items: [draft, posted], total: 2, summary: noListSummary });
    }),
    http.get('/api/v1/customer-payments/filter-options', ({ response }) =>
      response(200).json({ customers: [budi, sinar], cash_accounts: [bcaRef, kasKecilRef] }),
    ),
  ];
}

async function openListAs(me = admin, queries: URLSearchParams[] = []) {
  server.use(signedInAs(me), ...serveList(queries));
  renderApp('/sales/customer-payments');
  await screen.findByRole('heading', { name: text.title });
  await screen.findByText('DRAFT-0002');
}

function row(code: string): HTMLElement {
  const tr = screen.getByText(code).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

describe('Daftar Penerimaan Pelanggan', () => {
  it('menampilkan tanggal, Pelanggan, rekening, status, Tunai diterima, dan Total dilunasi, dengan menu di Penjualan', async () => {
    await openListAs();

    expect(await menuEntry(messages.nav.sales, messages.nav.customerPayments)).toBeInTheDocument();
    const first = within(row('DRAFT-0002'));
    expect(first.getByText('10 Des 2026')).toBeInTheDocument();
    expect(first.getByText('PT Sinar Jaya')).toBeInTheDocument();
    expect(first.getByText('Bank BCA Operasional')).toBeInTheDocument();
    expect(first.getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
    expect(first.getByRole('cell', { name: '1.000.000,00' })).toBeInTheDocument();
    // With what was settled without cash, such as PPh 23.
    expect(first.getByRole('cell', { name: '1.020.000,00' })).toBeInTheDocument();
    // Once numbered, a document is known by its number rather than its draft code.
    const done = within(row('PP/KAS/2026/12/0001'));
    expect(done.getByText('CV Budi')).toBeInTheDocument();
    expect(done.getByRole('cell', { name: '250.000,50' })).toBeInTheDocument();
    // Nothing posted in this answer, so the foot only counts (#711).
    expect(screen.getByText(text.total(2), { selector: 'span' })).toBeInTheDocument();
  });

  it('menyaring daftar menurut Pelanggan, rekening, dan rentang tanggal lewat server', async () => {
    const queries: URLSearchParams[] = [];
    await openListAs(admin, queries);
    const user = userEvent.setup();

    await openFilters(user);
    await chooseOption(user, document.body, text.customerLabel, refLabel('BUDI', 'CV Budi'));
    await chooseOption(user, document.body, text.cashAccountLabel, refLabel('KAS', 'Kas Kecil'));
    await openDates(user, text.dateLabel);
    await typeDate(user, screen.getByLabelText(text.dateFromLabel), '1/12/2026');

    await screen.findByText(text.total(2), { selector: 'span' });
    const last = queries.at(-1);
    expect(last?.get('customer_id')).toBe(budi.id);
    expect(last?.get('cash_account_id')).toBe(kasKecilRef.id);
    expect(last?.get('date_from')).toBe('2026-12-01');
    expect(window.location.search).toContain(`customer_id=${budi.id}`);
  });

  it('tidak tampil bagi User tanpa customer_payment.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/sales/customer-payments');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.sales, messages.nav.customerPayments),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol buat kepada pemegang customer_payment.create', async () => {
    await openListAs(customerPaymentReader);

    expect(screen.queryByRole('link', { name: text.create })).not.toBeInTheDocument();
  });
});
