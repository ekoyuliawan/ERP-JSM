import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { OpeningReceivableSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, openingReceivableReader, signedInAs, warehouseStaff } from '../test/auth';
import { idr, noListSummary } from '../test/fixtures';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.openingReceivables;

function summary(
  fields: Partial<OpeningReceivableSummary> & Pick<OpeningReceivableSummary, 'id' | 'draft_code'>,
): OpeningReceivableSummary {
  return {
    returned: false,
    status: 'DRAFT',
    document_date: '2026-01-01',
    currency: idr,
    total: '18320000.5',
    line_count: 2,
    ...fields,
  };
}

const golive = summary({ id: '0190f1d2-0000-7000-8000-00000000d001', draft_code: 'DRAFT-0002' });
const posted = summary({
  id: '0190f1d2-0000-7000-8000-00000000d002',
  draft_code: 'DRAFT-0001',
  number: 'SAP/2026/0001',
  status: 'POSTED',
  total: '100000',
  line_count: 1,
});

async function openListAs(me = admin) {
  server.use(
    signedInAs(me),
    http.get('/api/v1/opening-receivables', ({ response }) =>
      response(200).json({ items: [golive, posted], total: 2, summary: noListSummary }),
    ),
  );
  renderApp('/sales/opening-receivables');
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

describe('Daftar Saldo Awal Piutang', () => {
  it('menampilkan tanggal, jumlah faktur, status, dan total, dengan menu di Penjualan', async () => {
    await openListAs();

    expect(
      await menuEntry(messages.nav.sales, messages.nav.openingReceivables),
    ).toBeInTheDocument();
    const draft = within(row('DRAFT-0002'));
    expect(draft.getByText('1 Jan 2026')).toBeInTheDocument();
    expect(draft.getByText('2')).toBeInTheDocument();
    expect(draft.getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
    expect(draft.getByRole('cell', { name: '18.320.000,50' })).toBeInTheDocument();
    // Once numbered, a document is known by its number rather than its draft code.
    const done = within(row('SAP/2026/0001'));
    expect(done.getByRole('cell', { name: '100.000,00' })).toBeInTheDocument();
    // Nothing posted in this answer, so the foot only counts (#711).
    expect(screen.getByText(text.total(2), { selector: 'span' })).toBeInTheDocument();
  });

  it('tidak tampil bagi User tanpa opening_receivable.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/sales/opening-receivables');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.sales, messages.nav.openingReceivables),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol buat kepada pemegang opening_receivable.create', async () => {
    await openListAs(openingReceivableReader);

    expect(screen.queryByRole('link', { name: text.create })).not.toBeInTheDocument();
  });
});
