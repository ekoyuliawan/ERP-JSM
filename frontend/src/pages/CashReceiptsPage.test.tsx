import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { CashReceiptSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, cashReceiptReader, signedInAs, warehouseStaff } from '../test/auth';
import { openFilters } from '../test/filters';
import { bcaRef, idr, kasKecilRef, noListSummary } from '../test/fixtures';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.cashReceipts;

function summary(
  fields: Partial<CashReceiptSummary> & Pick<CashReceiptSummary, 'id' | 'draft_code'>,
): CashReceiptSummary {
  return {
    returned: false,
    provisional: false,
    status: 'DRAFT',
    cash_account: bcaRef,
    document_date: '2026-12-10',
    payer: 'Bank BCA',
    currency: idr,
    net_total: '200000',
    ...fields,
  };
}

const draft = summary({ id: '0190f1d2-0000-7000-8000-00000000f001', draft_code: 'DRAFT-0002' });
const posted = summary({
  id: '0190f1d2-0000-7000-8000-00000000f002',
  draft_code: 'DRAFT-0001',
  number: 'BKM/KAS/2026/12/0001',
  status: 'POSTED',
  cash_account: kasKecilRef,
  net_total: '250000',
});

function serveList(items: CashReceiptSummary[]) {
  const queries: URLSearchParams[] = [];
  server.use(
    http.get('/api/v1/cash-receipts', ({ request, response }) => {
      queries.push(new URL(request.url).searchParams);
      return response(200).json({ items, total: items.length, summary: noListSummary });
    }),
    http.get('/api/v1/cash-receipts/filter-options', ({ response }) =>
      response(200).json({ cash_accounts: [bcaRef, kasKecilRef] }),
    ),
  );
  return queries;
}

async function openListAs(me = admin) {
  server.use(signedInAs(me));
  const queries = serveList([draft, posted]);
  renderApp('/cash-bank/receipts');
  await screen.findByRole('heading', { name: text.title });
  await screen.findByText('DRAFT-0002');
  return queries;
}

function row(code: string): HTMLElement {
  const tr = screen.getByText(code).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

describe('Daftar Kas Masuk', () => {
  it('menampilkan tanggal, rekening, pemberi, status, dan total bersih, dengan menu di Kas & Bank', async () => {
    await openListAs();

    expect(
      await menuEntry(messages.nav.cashAndBank, messages.nav.cashReceipts),
    ).toBeInTheDocument();
    const first = within(row('DRAFT-0002'));
    expect(first.getByText('10 Des 2026')).toBeInTheDocument();
    expect(first.getByText('Bank BCA Operasional')).toBeInTheDocument();
    expect(first.getByText('Bank BCA')).toBeInTheDocument();
    expect(first.getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
    expect(first.getByRole('cell', { name: '200.000,00' })).toBeInTheDocument();
    // Once numbered, a document is known by its number rather than its draft code.
    const second = within(row('BKM/KAS/2026/12/0001'));
    expect(second.getByText('Kas Kecil')).toBeInTheDocument();
    expect(second.getByRole('cell', { name: '250.000,00' })).toBeInTheDocument();
    // Nothing posted in this answer, so the foot only counts (#711).
    expect(screen.getByText(text.total(2), { selector: 'span' })).toBeInTheDocument();
  });

  it('menyaring per Rekening Kas/Bank dan menyimpannya di URL', async () => {
    const queries = await openListAs();
    const user = userEvent.setup();

    await openFilters(user);
    await user.click(screen.getByRole('combobox', { name: text.cashAccountLabel }));
    await user.click(await screen.findByTitle('BCA — Bank BCA Operasional'));

    await waitFor(() => {
      expect(queries.at(-1)?.get('cash_account_id')).toBe(bcaRef.id);
    });
    expect(new URLSearchParams(window.location.search).get('cash_account_id')).toBe(bcaRef.id);
  });

  it('menawarkan penyaringan per rekening kepada pembaca yang tidak boleh membuat Kas Masuk', async () => {
    await openListAs(cashReceiptReader);
    const user = userEvent.setup();

    await openFilters(user);
    await user.click(screen.getByRole('combobox', { name: text.cashAccountLabel }));

    expect(await screen.findByTitle('KAS — Kas Kecil')).toBeInTheDocument();
  });

  it('tidak tampil bagi User tanpa cash_receipt.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/cash-bank/receipts');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.cashAndBank, messages.nav.cashReceipts),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol buat kepada pemegang cash_receipt.create', async () => {
    await openListAs(cashReceiptReader);

    expect(screen.queryByRole('link', { name: text.create })).not.toBeInTheDocument();
  });
});
