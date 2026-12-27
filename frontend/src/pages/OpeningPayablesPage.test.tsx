import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { OpeningPayableSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, openingPayableReader, signedInAs, warehouseStaff } from '../test/auth';
import { idr } from '../test/fixtures';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.openingPayables;

function summary(
  fields: Partial<OpeningPayableSummary> & Pick<OpeningPayableSummary, 'id' | 'draft_code'>,
): OpeningPayableSummary {
  return {
    status: 'DRAFT',
    document_date: '2026-01-01',
    currency: idr,
    total: '18320000.5',
    line_count: 2,
    ...fields,
  };
}

const golive = summary({ id: '0190f1d2-0000-7000-8000-00000000d201', draft_code: 'DRAFT-0002' });
const posted = summary({
  id: '0190f1d2-0000-7000-8000-00000000d202',
  draft_code: 'DRAFT-0001',
  number: 'SAU/2026/0001',
  status: 'POSTED',
  total: '100000',
  line_count: 1,
});

async function openListAs(me = admin) {
  server.use(
    signedInAs(me),
    http.get('/api/v1/opening-payables', ({ response }) =>
      response(200).json({ items: [golive, posted], total: 2 }),
    ),
  );
  renderApp('/purchasing/opening-payables');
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

describe('Daftar Saldo Awal Utang', () => {
  it('menampilkan tanggal, jumlah tagihan, status, dan total, dengan menu di Pembelian', async () => {
    await openListAs();

    expect(
      await menuEntry(messages.nav.purchasing, messages.nav.openingPayables),
    ).toBeInTheDocument();
    const draft = within(row('DRAFT-0002'));
    expect(draft.getByText('1 Jan 2026')).toBeInTheDocument();
    expect(draft.getByText('2')).toBeInTheDocument();
    expect(draft.getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
    expect(draft.getByRole('cell', { name: '18.320.000,50' })).toBeInTheDocument();
    const done = within(row('SAU/2026/0001'));
    expect(done.getByRole('cell', { name: '100.000,00' })).toBeInTheDocument();
    expect(screen.getByText(text.total(2))).toBeInTheDocument();
  });

  it('tidak tampil bagi User tanpa opening_payable.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/purchasing/opening-payables');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.purchasing, messages.nav.openingPayables),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol buat kepada pemegang opening_payable.create', async () => {
    await openListAs(openingPayableReader);

    expect(screen.queryByRole('link', { name: text.create })).not.toBeInTheDocument();
  });
});
