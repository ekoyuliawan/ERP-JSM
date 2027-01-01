import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { CashTransferSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, cashTransferReader, signedInAs, warehouseStaff } from '../test/auth';
import { openFilters } from '../test/filters';
import { bcaRef, idr, kasKecilRef, noListSummary } from '../test/fixtures';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.cashTransfers;

function summary(
  fields: Partial<CashTransferSummary> & Pick<CashTransferSummary, 'id' | 'draft_code'>,
): CashTransferSummary {
  return {
    returned: false,
    status: 'DRAFT',
    source_cash_account: bcaRef,
    destination_cash_account: kasKecilRef,
    document_date: '2026-12-10',
    reference: 'TRF-001',
    currency: idr,
    amount: '1000000',
    ...fields,
  };
}

const draft = summary({ id: '0190f1d2-0000-7000-8000-00000000f001', draft_code: 'DRAFT-0002' });
const posted = summary({
  id: '0190f1d2-0000-7000-8000-00000000f002',
  draft_code: 'DRAFT-0001',
  number: 'TRF/KAS/2026/12/0001',
  status: 'POSTED',
  source_cash_account: kasKecilRef,
  destination_cash_account: bcaRef,
  amount: '250000',
});

function serveList(items: CashTransferSummary[]) {
  const queries: URLSearchParams[] = [];
  server.use(
    http.get('/api/v1/cash-transfers', ({ request, response }) => {
      queries.push(new URL(request.url).searchParams);
      return response(200).json({ items, total: items.length, summary: noListSummary });
    }),
    http.get('/api/v1/cash-transfers/filter-options', ({ response }) =>
      response(200).json({ cash_accounts: [bcaRef, kasKecilRef] }),
    ),
  );
  return queries;
}

async function openListAs(me = admin) {
  server.use(signedInAs(me));
  const queries = serveList([draft, posted]);
  renderApp('/cash-bank/transfers');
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

describe('Daftar Transfer Kas/Bank', () => {
  it('menampilkan tanggal, rekening asal dan tujuan, status, dan nominal, dengan menu di Kas & Bank', async () => {
    await openListAs();

    expect(
      await menuEntry(messages.nav.cashAndBank, messages.nav.cashTransfers),
    ).toBeInTheDocument();
    const first = within(row('DRAFT-0002'));
    expect(first.getByText('10 Des 2026')).toBeInTheDocument();
    expect(first.getByText('Bank BCA Operasional')).toBeInTheDocument();
    expect(first.getByText('Kas Kecil')).toBeInTheDocument();
    expect(first.getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
    expect(first.getByRole('cell', { name: '1.000.000,00' })).toBeInTheDocument();
    // Once numbered, a document is known by its number rather than its draft code.
    const second = within(row('TRF/KAS/2026/12/0001'));
    expect(second.getByRole('cell', { name: '250.000,00' })).toBeInTheDocument();
    // Nothing posted in this answer, so the foot only counts (#711).
    expect(screen.getByText(text.total(2), { selector: 'span' })).toBeInTheDocument();
  });

  it('menyaring per rekening, asal maupun tujuan, dan menyimpannya di URL', async () => {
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

  it('menawarkan penyaringan per rekening kepada pembaca yang tidak boleh membuat Transfer Kas/Bank', async () => {
    await openListAs(cashTransferReader);
    const user = userEvent.setup();

    await openFilters(user);
    await user.click(screen.getByRole('combobox', { name: text.cashAccountLabel }));

    expect(await screen.findByTitle('KAS — Kas Kecil')).toBeInTheDocument();
  });

  it('tidak tampil bagi User tanpa cash_transfer.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/cash-bank/transfers');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.cashAndBank, messages.nav.cashTransfers),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol buat kepada pemegang cash_transfer.create', async () => {
    await openListAs(cashTransferReader);

    expect(screen.queryByRole('link', { name: text.create })).not.toBeInTheDocument();
  });
});
