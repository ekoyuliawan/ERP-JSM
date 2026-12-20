import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { CreditNoteSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, creditNoteReader, signedInAs, warehouseStaff } from '../test/auth';
import { idr, sinar } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.creditNotes;

function summary(
  fields: Partial<CreditNoteSummary> & Pick<CreditNoteSummary, 'id' | 'draft_code'>,
): CreditNoteSummary {
  return {
    status: 'DRAFT',
    customer: sinar,
    sales_invoice: {
      id: '0190f1d2-0000-7000-8000-00000000f001',
      number: 'INV/2026/03/0001',
      invoice_date: '2026-03-10',
    },
    document_date: '2026-03-20',
    currency: idr,
    total: '5550000',
    ...fields,
  };
}

const draft = summary({ id: '0190f1d2-0000-7000-8000-00000000f201', draft_code: 'DRAFT-0002' });
const posted = summary({
  id: '0190f1d2-0000-7000-8000-00000000f202',
  draft_code: 'DRAFT-0001',
  number: 'NK/2026/03/0001',
  status: 'POSTED',
  total: '1110000.5',
});

async function openListAs(me = admin) {
  server.use(
    signedInAs(me),
    http.get('/api/v1/credit-notes', ({ response }) =>
      response(200).json({ items: [draft, posted], total: 2 }),
    ),
  );
  renderApp('/sales/credit-notes');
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

describe('Daftar Nota Kredit', () => {
  it('menampilkan tanggal, Pelanggan, faktur, status, dan total, dengan menu di Penjualan', async () => {
    await openListAs();

    expect(screen.getByRole('link', { name: messages.nav.creditNotes })).toBeInTheDocument();
    const first = within(row('DRAFT-0002'));
    expect(first.getByText('20 Mar 2026')).toBeInTheDocument();
    expect(first.getByText('SINAR — PT Sinar Jaya')).toBeInTheDocument();
    expect(first.getByText('INV/2026/03/0001')).toBeInTheDocument();
    expect(first.getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
    expect(first.getByText('5.550.000,00')).toBeInTheDocument();
    // Once numbered, a document is known by its number rather than its draft code.
    expect(within(row('NK/2026/03/0001')).getByText('1.110.000,50')).toBeInTheDocument();
    expect(screen.getByText(text.total(2))).toBeInTheDocument();
  });

  it('tidak tampil bagi User tanpa credit_note.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/sales/credit-notes');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: messages.nav.creditNotes })).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol buat kepada pemegang credit_note.create', async () => {
    await openListAs(creditNoteReader);

    expect(screen.queryByRole('link', { name: text.create })).not.toBeInTheDocument();
  });
});
