import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { CustomerRefundSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { typeDate } from '../test/date';
import { admin, customerRefundReader, signedInAs, warehouseStaff } from '../test/auth';
import { openDates, openFilters } from '../test/filters';
import { bcaRef, budi, idr, kasKecilRef, sinar, noListSummary } from '../test/fixtures';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';

const text = messages.customerRefunds;
const { refLabel } = messages.documentForm;

function summary(
  fields: Partial<CustomerRefundSummary> & Pick<CustomerRefundSummary, 'id' | 'draft_code'>,
): CustomerRefundSummary {
  return {
    returned: false,
    status: 'DRAFT',
    customer: sinar,
    cash_account: bcaRef,
    document_date: '2026-12-10',
    currency: idr,
    amount: '500000',
    ...fields,
  };
}

const draft = summary({ id: '0190f1d2-0000-7000-8000-00000000f301', draft_code: 'DRAFT-0002' });
const posted = summary({
  id: '0190f1d2-0000-7000-8000-00000000f302',
  draft_code: 'DRAFT-0001',
  number: 'PDP/KAS/2026/12/0001',
  status: 'POSTED',
  customer: budi,
  cash_account: kasKecilRef,
  document_date: '2026-12-05',
  amount: '250000.5',
});

/** The queries the list asked the server, newest last. */
function serveList(queries: URLSearchParams[]) {
  return [
    http.get('/api/v1/customer-refunds', ({ request, response }) => {
      queries.push(new URL(request.url).searchParams);
      return response(200).json({ items: [draft, posted], total: 2, summary: noListSummary });
    }),
    http.get('/api/v1/customer-refunds/filter-options', ({ response }) =>
      response(200).json({ customers: [budi, sinar], cash_accounts: [bcaRef, kasKecilRef] }),
    ),
  ];
}

async function openListAs(me = admin, queries: URLSearchParams[] = []) {
  server.use(signedInAs(me), ...serveList(queries));
  renderApp('/sales/customer-refunds');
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

describe('Daftar Pengembalian Dana Pelanggan', () => {
  it('menampilkan tanggal, Pelanggan, rekening, status, dan nominal, dengan menu di Penjualan', async () => {
    await openListAs();

    expect(await menuEntry(messages.nav.sales, messages.nav.customerRefunds)).toBeInTheDocument();
    const first = within(row('DRAFT-0002'));
    expect(first.getByText('10 Des 2026')).toBeInTheDocument();
    expect(first.getByText('PT Sinar Jaya')).toBeInTheDocument();
    expect(first.getByText('Bank BCA Operasional')).toBeInTheDocument();
    expect(first.getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
    expect(first.getByRole('cell', { name: '500.000,00' })).toBeInTheDocument();
    // Once numbered, a document is known by its number rather than its draft code.
    const done = within(row('PDP/KAS/2026/12/0001'));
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

    await waitFor(() => {
      expect(queries.at(-1)?.get('date_from')).toBe('2026-12-01');
    });
    const last = queries.at(-1);
    expect(last?.get('customer_id')).toBe(budi.id);
    expect(last?.get('cash_account_id')).toBe(kasKecilRef.id);
    expect(new URLSearchParams(window.location.search).get('customer_id')).toBe(budi.id);
  });

  it('tidak tampil bagi User tanpa customer_refund.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/sales/customer-refunds');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.sales, messages.nav.customerRefunds),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol buat kepada pemegang customer_refund.create', async () => {
    await openListAs(customerRefundReader);

    expect(screen.queryByRole('link', { name: text.create })).not.toBeInTheDocument();
  });
});
