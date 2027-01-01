import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { CreditNoteSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { creditNotes, cycleText } from '../lib/sourceDocuments';
import { typeDate } from '../test/date';
import { admin, creditNoteReader, signedInAs, warehouseStaff } from '../test/auth';
import { budi, idr, sinar, noListSummary } from '../test/fixtures';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';
import { openDates, openFilters } from '../test/filters';

const text = messages.creditNotes;
const { refLabel } = messages.documentForm;
const cycle = cycleText(creditNotes);

function summary(
  fields: Partial<CreditNoteSummary> & Pick<CreditNoteSummary, 'id' | 'draft_code'>,
): CreditNoteSummary {
  return {
    returned: false,
    provisional: false,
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

async function openListAs(me = admin, queries: URLSearchParams[] = []) {
  server.use(
    signedInAs(me),
    http.get('/api/v1/credit-notes', ({ request, response }) => {
      queries.push(new URL(request.url).searchParams);
      return response(200).json({ items: [draft, posted], total: 2, summary: noListSummary });
    }),
    http.get('/api/v1/credit-notes/filter-options', ({ response }) =>
      response(200).json({ customers: [budi, sinar] }),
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

    expect(await menuEntry(messages.nav.sales, messages.nav.creditNotes)).toBeInTheDocument();
    const first = within(row('DRAFT-0002'));
    expect(first.getByText('20 Mar 2026')).toBeInTheDocument();
    expect(first.getByText('PT Sinar Jaya')).toBeInTheDocument();
    expect(first.getByText('INV/2026/03/0001')).toBeInTheDocument();
    expect(first.getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
    expect(first.getByRole('cell', { name: '5.550.000,00' })).toBeInTheDocument();
    // Once numbered, a document is known by its number rather than its draft code.
    expect(
      within(row('NK/2026/03/0001')).getByRole('cell', { name: '1.110.000,50' }),
    ).toBeInTheDocument();
    // Nothing posted in this answer, so the foot only counts (#711).
    expect(screen.getByText(text.total(2), { selector: 'span' })).toBeInTheDocument();
  });

  it('menyaring daftar menurut Pelanggan, status, dan rentang tanggal lewat server', async () => {
    const queries: URLSearchParams[] = [];
    await openListAs(admin, queries);
    const user = userEvent.setup();

    await openFilters(user);
    await chooseOption(user, document.body, text.customerLabel, refLabel('BUDI', 'CV Budi'));
    await chooseOption(user, document.body, cycle.statusLabel, messages.documentStatus.POSTED);
    await openDates(user, text.dateLabel);
    await typeDate(user, screen.getByLabelText(text.dateFromLabel), '1/3/2026');
    await typeDate(user, screen.getByLabelText(text.dateToLabel), '31/3/2026');

    await screen.findByText(text.total(2), { selector: 'span' });
    const last = queries.at(-1);
    expect(last?.get('customer_id')).toBe(budi.id);
    expect(last?.get('status')).toBe('POSTED');
    expect(last?.get('date_from')).toBe('2026-03-01');
    expect(last?.get('date_to')).toBe('2026-03-31');
    expect(window.location.search).toContain(`customer_id=${budi.id}`);
  });

  it('tidak tampil bagi User tanpa credit_note.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/sales/credit-notes');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(await menuEntry(messages.nav.sales, messages.nav.creditNotes)).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol buat kepada pemegang credit_note.create', async () => {
    await openListAs(creditNoteReader);

    expect(screen.queryByRole('link', { name: text.create })).not.toBeInTheDocument();
  });
});
