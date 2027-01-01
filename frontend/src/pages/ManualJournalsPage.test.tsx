import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { ManualJournalSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { typeDate } from '../test/date';
import { admin, manualJournalReader, signedInAs, warehouseStaff } from '../test/auth';
import { idr, noListSummary } from '../test/fixtures';
import { menuEntry } from '../test/menu';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { openDates, openFilters } from '../test/filters';
import { cycleText, manualJournals } from '../lib/sourceDocuments';

const text = messages.manualJournals;
const cycle = cycleText(manualJournals);

function summary(
  fields: Partial<ManualJournalSummary> & Pick<ManualJournalSummary, 'id' | 'draft_code'>,
): ManualJournalSummary {
  return {
    journal_date: '2026-12-10',
    description: 'Gaji Desember',
    status: 'DRAFT',
    returned: false,
    provisional: false,
    currency: idr,
    total_debit: '1500000.5',
    total_credit: '1000000',
    ...fields,
  };
}

const salaries = summary({ id: '0190f1d2-0000-7000-8000-00000000a001', draft_code: 'DRAFT-0002' });
const rent = summary({
  id: '0190f1d2-0000-7000-8000-00000000a002',
  draft_code: 'DRAFT-0001',
  journal_date: '2026-12-01',
  description: 'Sewa kantor',
  total_debit: '0',
  total_credit: '0',
});

function serveList(items: ManualJournalSummary[], total = items.length) {
  const queries: URLSearchParams[] = [];
  const handler = http.get('/api/v1/manual-journals', ({ request, response }) => {
    queries.push(new URL(request.url).searchParams);
    return response(200).json({ items, total, summary: noListSummary });
  });
  return { handler, queries };
}

async function openListAs(
  me = admin,
  path = '/finance/manual-journals',
  items = [salaries, rent],
  total?: number,
) {
  const list = serveList(items, total);
  server.use(signedInAs(me), list.handler);
  const user = userEvent.setup();
  renderApp(path);
  await screen.findByRole('heading', { name: text.title });
  // The filters show at once; the rows once the list arrives.
  const first = items[0];
  if (first !== undefined) {
    await screen.findByText(first.draft_code);
  }
  return { user, queries: list.queries };
}

function row(code: string): HTMLElement {
  const tr = screen.getByText(code).closest('tr');
  if (tr === null) {
    throw new Error(`no row for ${code}`);
  }
  return tr;
}

function lastQuery(queries: URLSearchParams[]): Record<string, string> {
  const last = queries.at(-1);
  if (last === undefined) {
    throw new Error('no list request');
  }
  return Object.fromEntries(last.entries());
}

describe('Daftar Jurnal Umum', () => {
  it('menampilkan Jurnal Umum dengan status dan totalnya dalam format id-ID di menu Keuangan', async () => {
    const { queries } = await openListAs();

    expect(await menuEntry(messages.nav.finance, messages.nav.manualJournals)).toBeInTheDocument();
    const draft = within(row('DRAFT-0002'));
    expect(draft.getByText('Gaji Desember')).toBeInTheDocument();
    expect(draft.getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
    expect(draft.getByRole('cell', { name: '1.500.000,50' })).toBeInTheDocument();
    expect(draft.getByRole('cell', { name: '1.000.000,00' })).toBeInTheDocument();
    expect(draft.getByText('10 Des 2026')).toBeInTheDocument();
    expect(screen.getByText(text.total(2))).toBeInTheDocument();
    expect(lastQuery(queries)).toEqual({ page: '1', page_size: '50' });
  });

  it('menampilkan nomor resmi untuk Jurnal Umum yang sudah diposting', async () => {
    const postedRent = summary({ ...rent, status: 'POSTED', number: 'JV/2026/12/0001' });
    await openListAs(admin, '/finance/manual-journals', [salaries, postedRent]);

    const posted = within(row('JV/2026/12/0001'));
    expect(posted.getByRole('link', { name: 'JV/2026/12/0001' })).toBeInTheDocument();
    expect(posted.getByText(messages.documentStatus.POSTED)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'DRAFT-0001' })).not.toBeInTheDocument();
  });

  it('tidak tampil bagi User tanpa manual_journal.read, dan rutenya menampilkan 403', async () => {
    server.use(signedInAs(warehouseStaff));
    renderApp('/finance/manual-journals');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
    expect(
      await menuEntry(messages.nav.finance, messages.nav.manualJournals),
    ).not.toBeInTheDocument();
  });

  it('hanya menampilkan tombol buat kepada pemegang manual_journal.create', async () => {
    await openListAs(manualJournalReader);

    expect(within(row('DRAFT-0002')).getByText('Gaji Desember')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: text.create })).not.toBeInTheDocument();
  });

  it('menyimpan halaman, filter status, dan rentang tanggal di URL', async () => {
    const { user, queries } = await openListAs(admin, '/finance/manual-journals', [salaries], 120);

    await user.click(within(screen.getByTitle('2')).getByRole('button'));
    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({ page: '2', page_size: '50' });
    });

    // A different filter has different pages, so it starts from the first.
    await openFilters(user);
    await user.click(screen.getByRole('combobox', { name: cycle.statusLabel }));
    await user.click(await screen.findByTitle(messages.documentStatus.DRAFT));
    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({ page: '1', page_size: '50', status: 'DRAFT' });
    });

    await openDates(user, text.dateLabel);
    await typeDate(user, screen.getByLabelText(text.dateFromLabel), '1/12/2026');
    await typeDate(user, screen.getByLabelText(text.dateToLabel), '31/12/2026');
    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({
        page: '1',
        page_size: '50',
        status: 'DRAFT',
        date_from: '2026-12-01',
        date_to: '2026-12-31',
      });
    });
    expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({
      status: 'DRAFT',
      date_from: '2026-12-01',
      date_to: '2026-12-31',
    });
  });

  it('membuka filter yang tersimpan di URL dan mengabaikan nilai yang tidak sah', async () => {
    const { queries } = await openListAs(
      admin,
      '/finance/manual-journals?page=2&status=POSTED&date_from=2026-12-01&date_to=kemarin',
      [],
    );

    await waitFor(() => {
      expect(lastQuery(queries)).toEqual({
        page: '2',
        page_size: '50',
        status: 'POSTED',
        date_from: '2026-12-01',
      });
    });
    expect(screen.getByText(text.emptyFiltered)).toBeInTheDocument();
  });

  it('menolak rentang tanggal yang terbalik tanpa memanggil server', async () => {
    const list = serveList([salaries]);
    server.use(signedInAs(admin), list.handler);
    renderApp('/finance/manual-journals?date_from=2026-12-31&date_to=2026-12-01');

    expect(await screen.findByText(messages.documentForm.invalidRange)).toBeInTheDocument();
    expect(screen.queryByText('DRAFT-0002')).not.toBeInTheDocument();
    const queries = list.queries;
    expect(queries).toHaveLength(0);
  });
});

describe('Antrean Belum dibalik', () => {
  it('menghitungnya di tab, dan meminta antrean itu dengan batas tanggalnya', async () => {
    const queries: URLSearchParams[] = [];
    server.use(
      signedInAs(admin),
      http.get('/api/v1/manual-journals', ({ request, response }) => {
        queries.push(new URL(request.url).searchParams);
        return response(200).json({
          items: [salaries],
          total: 1,
          summary: { ...noListSummary, queues: { ...noListSummary.queues, unreversed: 3 } },
        });
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/manual-journals?date_to=2026-11-30');

    const tab = await screen.findByRole('radio', {
      name: new RegExp(`${messages.documentList.unreversedQueue}.*3`),
    });
    await user.click(tab.closest('label') ?? tab);

    await waitFor(() => {
      expect(queries.at(-1)?.get('queue')).toBe('UNREVERSED');
    });
    expect(queries.at(-1)?.get('date_to')).toBe('2026-11-30');
  });
});
