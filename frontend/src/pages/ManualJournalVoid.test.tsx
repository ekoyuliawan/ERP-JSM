import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http as untypedHttp } from 'msw';
import { describe, expect, it } from 'vitest';

import type { JournalEntry, ManualJournal } from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, manualJournalReviewer, signedInAs } from '../test/auth';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.manualJournals;
const idr = { code: 'IDR', minor_unit: 2 };
const cash = { id: '0190f1d2-0000-7000-8000-0000000a1101', code: '1101', name: 'Kas' };
const salaries = { id: '0190f1d2-0000-7000-8000-0000000a6101', code: '6101', name: 'Beban Gaji' };
const journalId = '0190f1d2-0000-7000-8000-00000000a001';
const entryId = '0190f1d2-0000-7000-8000-00000000e001';
const by = { id: admin.id, email: admin.email };

function entry(fields: Partial<JournalEntry>): JournalEntry {
  return {
    id: entryId,
    entry_date: '2026-12-10',
    entry_kind: 'ORIGINAL',
    source_type: 'MANUAL_JOURNAL',
    source_number: 'JV/2026/12/0001',
    description: 'Gaji Desember',
    lines: [
      {
        account: salaries,
        side: 'DEBIT',
        currency_code: 'IDR',
        exchange_rate: '1',
        amount_tx: '1500000.5',
        amount_base: '1500000.5',
      },
      {
        account: cash,
        side: 'CREDIT',
        currency_code: 'IDR',
        exchange_rate: '1',
        amount_tx: '1500000.5',
        amount_base: '1500000.5',
      },
    ],
    ...fields,
  };
}

function posted(fields: Partial<ManualJournal> = {}): ManualJournal {
  return {
    id: journalId,
    draft_code: 'DRAFT-0007',
    number: 'JV/2026/12/0001',
    journal_date: '2026-12-10',
    description: 'Gaji Desember',
    status: 'POSTED',
    currency: idr,
    exchange_rate: '1',
    total_debit: '1500000.5',
    total_credit: '1500000.5',
    lines: [
      { account: salaries, side: 'DEBIT', amount: '1500000.5' },
      { account: cash, side: 'CREDIT', amount: '1500000.5' },
    ],
    version: 5,
    trail: {
      created_at: '2026-12-10T02:00:00Z',
      created_by: by,
      updated_at: '2026-12-11T02:00:00Z',
      updated_by: by,
      submitted_at: '2026-12-11T01:00:00Z',
      submitted_by: by,
      posted_at: '2026-12-11T02:00:00Z',
      posted_by: by,
      journal_entry: entry({}),
    },
    ...fields,
  };
}

/** Voided on 15 December: the reversal swaps every side of the entry. */
function voided(): ManualJournal {
  return posted({
    status: 'VOIDED',
    version: 6,
    trail: {
      ...posted().trail,
      voided_at: '2026-12-15T03:00:00Z',
      voided_by: by,
      void_date: '2026-12-15',
      void_reason: 'Salah Akun',
      reversal_journal_entry: entry({
        id: '0190f1d2-0000-7000-8000-00000000e002',
        entry_date: '2026-12-15',
        entry_kind: 'REVERSAL',
        description: 'Salah Akun',
        reverses_journal_entry_id: entryId,
        lines: entry({}).lines.map((line) => ({
          ...line,
          side: line.side === 'DEBIT' ? 'CREDIT' : 'DEBIT',
        })),
      }),
    },
  });
}

function serveJournal(current: ManualJournal) {
  return http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
    response(200).json(current),
  );
}

const statusTag = { selector: '.ant-tag' };

/** A button that may have been busy before: AntD under jsdom keeps its "loading" icon label. */
function settledButton(name: string): Promise<HTMLElement> {
  return screen.findByRole('button', { name: (accessible) => accessible.endsWith(name) });
}

async function openVoid(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await screen.findByText(text.status.POSTED, statusTag);
  await user.click(screen.getByRole('button', { name: text.void }));
  return screen.findByRole('dialog', { name: text.voidTitle('JV/2026/12/0001') });
}

describe('Void Jurnal Umum', () => {
  it('mem-void dengan tanggal dan alasan lalu menampilkan Jurnal Pembalik bersisi tertukar', async () => {
    let current = posted();
    const voids: unknown[] = [];
    server.use(
      signedInAs(admin),
      http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
        response(200).json(current),
      ),
      http.post('/api/v1/manual-journals/{manualJournalId}/void', async ({ request, response }) => {
        voids.push(await request.json());
        current = voided();
        return response(200).json(current);
      }),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);

    const dialog = await openVoid(user);
    const date = within(dialog).getByLabelText(messages.voidForm.dateLabel);
    // The date starts at today, in the User's own calendar.
    expect(date).toHaveDisplayValue(/^\d{4}-\d{2}-\d{2}$/);
    await user.clear(date);
    await user.type(date, '2026-12-15');
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah Akun');
    await user.click(within(dialog).getByRole('button', { name: text.confirmVoid }));

    expect(await screen.findByText(text.status.VOIDED, statusTag)).toBeInTheDocument();
    expect(voids).toEqual([{ version: 5, void_date: '2026-12-15', reason: 'Salah Akun' }]);
    expect(
      screen.getByText('Salah Akun', { selector: '.ant-descriptions-item-content' }),
    ).toBeInTheDocument();
    expect(screen.getByText('15 Des 2026')).toBeInTheDocument();
    const reversal = screen.getByRole('region', { name: text.reversalTitle });
    const salaryRow = within(reversal).getByText(text.refLabel('6101', 'Beban Gaji')).closest('tr');
    if (salaryRow === null) {
      throw new Error('no reversal line for 6101');
    }
    // No., Akun, Pusat Biaya, Keterangan, Debit, Kredit: the salary is now on the Kredit side.
    expect(
      within(salaryRow)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['1', '6101 — Beban Gaji', '', '', '', '1.500.000,50']);
    expect(screen.getByRole('region', { name: text.journalEntryTitle })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.void })).not.toBeInTheDocument();
  });

  it('meminta alasan sebelum mengirim', async () => {
    const voids: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveJournal(posted()),
      http.post('/api/v1/manual-journals/{manualJournalId}/void', async ({ request, response }) => {
        voids.push(await request.json());
        return response(200).json(voided());
      }),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);

    const dialog = await openVoid(user);
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), '   ');
    await user.click(within(dialog).getByRole('button', { name: text.confirmVoid }));

    expect(await within(dialog).findByText(messages.voidForm.reasonRequired)).toBeInTheDocument();
    expect(voids).toHaveLength(0);
  });

  it('menempatkan penolakan tanggal void dari server pada field-nya', async () => {
    server.use(
      signedInAs(admin),
      serveJournal(posted()),
      http.post('/api/v1/manual-journals/{manualJournalId}/void', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'FISCAL_PERIOD_CLOSED',
          errors: [
            {
              field: 'void_date',
              code: 'FISCAL_PERIOD_CLOSED',
              message: 'tanggal 2026-12-15 tidak berada di Periode Fiskal yang terbuka',
            },
          ],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);

    const dialog = await openVoid(user);
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah Akun');
    await user.click(within(dialog).getByRole('button', { name: text.confirmVoid }));

    await waitFor(() => {
      expect(
        within(dialog).getByLabelText(messages.voidForm.dateLabel),
      ).toHaveAccessibleDescription(
        'tanggal 2026-12-15 tidak berada di Periode Fiskal yang terbuka',
      );
    });
    expect(screen.getByText(text.status.POSTED, statusTag)).toBeInTheDocument();
  });

  it('melaporkan konflik bila Jurnal Umum sudah berubah sebelum di-void', async () => {
    server.use(
      signedInAs(admin),
      serveJournal(posted()),
      http.post('/api/v1/manual-journals/{manualJournalId}/void', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);

    const dialog = await openVoid(user);
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah Akun');
    await user.click(within(dialog).getByRole('button', { name: text.confirmVoid }));

    expect(await within(dialog).findByText(text.conflict)).toBeInTheDocument();
    expect(await settledButton(text.confirmVoid)).toBeInTheDocument();
  });

  it('menampilkan penolakan server yang bukan konflik versi sebagai penolakan beserta alasannya', async () => {
    server.use(
      signedInAs(admin),
      serveJournal(posted()),
      http.post('/api/v1/manual-journals/{manualJournalId}/void', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'JOURNAL_ENTRY_NOT_REVERSIBLE',
          detail: 'entri jurnal ini sudah dibalik',
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);

    const dialog = await openVoid(user);
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah Akun');
    await user.click(within(dialog).getByRole('button', { name: text.confirmVoid }));

    expect(await within(dialog).findByText(messages.rejected)).toBeInTheDocument();
    expect(within(dialog).getByText('entri jurnal ini sudah dibalik')).toBeInTheDocument();
    expect(within(dialog).queryByText(text.conflict)).not.toBeInTheDocument();
  });

  it('menampilkan 409 berkode yang belum dikenal frontend sebagai penolakan, bukan konflik versi', async () => {
    server.use(
      signedInAs(admin),
      serveJournal(posted()),
      // Untyped on purpose: a server newer than this frontend answers with a code the
      // contract it was built from does not have yet.
      untypedHttp.post(`${window.location.origin}/api/v1/manual-journals/:id/void`, () =>
        HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Conflict',
            status: 409,
            code: 'ALLOCATION_EXCEEDS_BALANCE',
            detail: 'alokasi melebihi sisa tagihan',
          },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);

    const dialog = await openVoid(user);
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah Akun');
    await user.click(within(dialog).getByRole('button', { name: text.confirmVoid }));

    expect(await within(dialog).findByText(messages.rejected)).toBeInTheDocument();
    expect(within(dialog).getByText('alokasi melebihi sisa tagihan')).toBeInTheDocument();
    expect(within(dialog).queryByText(text.conflict)).not.toBeInTheDocument();
  });

  it('hanya menawarkan Void kepada pemegang manual_journal.void untuk Jurnal Umum yang diposting', async () => {
    server.use(signedInAs(manualJournalReviewer), serveJournal(posted()));
    const { unmount } = renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByText(text.status.POSTED, statusTag);
    expect(screen.queryByRole('button', { name: text.void })).not.toBeInTheDocument();
    unmount();

    server.use(signedInAs(admin), serveJournal(voided()));
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByText(text.status.VOIDED, statusTag);
    expect(screen.queryByRole('button', { name: text.void })).not.toBeInTheDocument();
  });
});
