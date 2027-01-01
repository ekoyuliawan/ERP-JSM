import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http as untypedHttp } from 'msw';
import { describe, expect, it } from 'vitest';

import type { ManualJournal } from '../lib/api/client';
import { formatDate, today } from '../lib/dates';
import { messages } from '../lib/messages';
import { typeDate } from '../test/date';
import { admin, manualJournalReviewer, signedInAs, without } from '../test/auth';
import { chooseAction, moreActions } from '../test/cycle';
import { manualJournal } from '../test/documents';
import { cash, salaries } from '../test/fixtures';
import { deferred } from '../test/deferred';
import { expectFocusedMessage } from '../test/focus';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { trailStep } from '../test/trail';
import { cycleText, manualJournals } from '../lib/sourceDocuments';

const shared = messages.documentForm;
const cycle = cycleText(manualJournals);
const journalId = manualJournal.draft().id;
/** Lines without a Cost Center or memo, so a reversal row shows only its Account and side. */
const plain: Partial<ManualJournal> = {
  lines: [
    {
      incomplete: false,
      account: salaries,
      account_type: 'EXPENSE',
      side: 'DEBIT',
      amount: '1500000.5',
    },
    {
      incomplete: false,
      account: cash,
      account_type: 'ASSET',
      side: 'CREDIT',
      amount: '1500000.5',
    },
  ],
};
const posted = () => manualJournal.posted(plain);
/** Voided on 15 December: the reversal swaps every side of the entry. */
const voided = () => manualJournal.voided(plain);

function serveJournal(current: ManualJournal) {
  return http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
    response(200).json(current),
  );
}

const statusLabel = { selector: '[data-status]' };

async function openVoid(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await screen.findByText(messages.documentStatus.POSTED, statusLabel);
  await chooseAction(user, cycle.void);
  return screen.findByRole('dialog', { name: cycle.voidTitle('JV/2026/12/0001') });
}

describe('Void Jurnal Umum', () => {
  it('membuka dialog dengan fokus di Tanggal void', async () => {
    server.use(signedInAs(admin), serveJournal(posted()));
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);

    const dialog = await openVoid(user);

    await waitFor(() => {
      expect(within(dialog).getByLabelText(messages.voidForm.dateLabel)).toHaveFocus();
    });
  });

  // The day it opened with stayed in front of the one typed, and Tab stopped at a button that
  // empties it, which the first space of the reason then pressed (#540).
  it('mengganti Tanggal void dengan yang diketik, lalu Tab langsung ke Alasan', async () => {
    server.use(signedInAs(admin), serveJournal(posted()));
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);
    const dialog = await openVoid(user);
    const date = within(dialog).getByLabelText(messages.voidForm.dateLabel);
    await waitFor(() => {
      expect(date).toHaveFocus();
    });

    await user.keyboard('15122026');
    await user.tab();

    expect(date).toHaveValue('15 Des 2026');
    expect(within(dialog).getByLabelText(messages.voidForm.reasonLabel)).toHaveFocus();
  });

  it('menutup kalender dengan Enter tanpa mengirim dialog', async () => {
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
    const reason = within(dialog).getByLabelText(messages.voidForm.reasonLabel);
    await user.type(reason, 'Salah');

    await user.click(within(dialog).getByLabelText(messages.voidForm.dateLabel));
    await screen.findByTitle(today());
    await user.keyboard('{Enter}');
    await user.type(reason, ' Akun');
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    await waitFor(() => {
      expect(voids).toEqual([{ version: 5, void_date: today(), reason: 'Salah Akun' }]);
    });
  });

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
    expect(date).toHaveDisplayValue(formatDate(today()));
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah Akun');
    // The Enter that accepts the typed date sends nothing, though the reason is already in.
    await typeDate(user, date, '15/12/2026');
    expect(voids).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    expect(
      await screen.findByText(messages.documentStatus.VOIDED, statusLabel),
    ).toBeInTheDocument();
    expect(voids).toEqual([{ version: 5, void_date: '2026-12-15', reason: 'Salah Akun' }]);
    const step = trailStep(cycle.voidedLabel);
    expect(step).toHaveTextContent(`${cycle.voidReasonShownLabel}: Salah Akun`);
    expect(step).toHaveTextContent(`${cycle.voidDateLabel}: 15 Des 2026`);
    const reversal = screen.getByRole('region', { name: cycle.reversalTitle });
    const salaryRow = within(reversal)
      .getByText(shared.refLabel('6101', 'Beban Gaji'))
      .closest('tr');
    // Nothing under Debit and the amount under Kredit: the salary is now on that side.
    const [, , debit, credit] = within(
      salaryRow ?? expect.fail('the salary has a row'),
    ).getAllByRole('cell');
    expect([debit?.textContent, credit?.textContent]).toEqual(['–', '1.500.000,50']);
    expect(screen.getByRole('region', { name: cycle.journalEntryTitle })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.void })).not.toBeInTheDocument();
    expect(await moreActions(user)).not.toContain(cycle.void);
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
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    expect(await within(dialog).findByText(messages.voidForm.reasonRequired)).toBeInTheDocument();
    expect(voids).toHaveLength(0);
  });

  it('memfokuskan pesan bila Void ditolak karena jurnalnya sudah berubah', async () => {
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

    // By keyboard, and refused twice: each time the message takes the focus again.
    for (let attempt = 0; attempt < 2; attempt++) {
      within(dialog)
        .getByRole('button', { name: (name) => name.endsWith(cycle.confirmVoid) })
        .focus();
      await user.keyboard('{Enter}');
      await expectFocusedMessage(cycle.conflict);
    }
  });

  it('tidak merebut fokus dari yang dituju User selagi Void berjalan', async () => {
    const answered = deferred();
    server.use(
      signedInAs(admin),
      serveJournal(posted()),
      http.post('/api/v1/manual-journals/{manualJournalId}/void', async ({ response }) => {
        await answered.promise;
        return response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);
    const dialog = await openVoid(user);
    const reason = within(dialog).getByLabelText(messages.voidForm.reasonLabel);
    await user.type(reason, 'Salah Akun');
    within(dialog).getByRole('button', { name: cycle.confirmVoid }).focus();
    await user.keyboard('{Enter}');

    const elsewhere = within(dialog).getByRole('button', { name: cycle.cancel });
    elsewhere.focus();
    answered.resolve();

    expect(await within(dialog).findByText(cycle.conflict)).toBeInTheDocument();
    expect(elsewhere).toHaveFocus();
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
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    await waitFor(() => {
      expect(
        within(dialog).getByLabelText(messages.voidForm.dateLabel),
      ).toHaveAccessibleDescription(
        'Tanggal 2026-12-15 tidak berada di Periode Fiskal yang terbuka',
      );
    });
    expect(screen.getByText(messages.documentStatus.POSTED, statusLabel)).toBeInTheDocument();
  });

  it.each([
    { who: 'boleh membaca rekonsiliasi', me: admin, links: 1 },
    {
      who: 'tanpa izin baca rekonsiliasi',
      me: without(admin, 'bank_reconciliation.read'),
      links: 0,
    },
  ])(
    'menampilkan penolakan karena baris jurnal tercocokkan, dengan $links tautan: $who',
    async ({ me, links }) => {
      const reconciliationId = '0190f1d2-1111-7000-8000-000000000001';
      server.use(
        signedInAs(me),
        serveJournal(posted()),
        http.post('/api/v1/manual-journals/{manualJournalId}/void', ({ response }) =>
          response(422).json({
            type: 'about:blank',
            title: 'Unprocessable Entity',
            status: 422,
            code: 'DOCUMENT_RECONCILED',
            errors: [
              {
                field: 'bank_reconciliation',
                code: 'DOCUMENT_RECONCILED',
                message:
                  'sudah tercocokkan di Rekonsiliasi Bank Kas Kecil tanggal 2026-03-31; buka kembali rekonsiliasinya lebih dulu',
                reconciliation_id: reconciliationId,
              },
            ],
          }),
        ),
      );
      const user = userEvent.setup();
      renderApp(`/finance/manual-journals/${journalId}`);

      const dialog = await openVoid(user);
      await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah Akun');
      await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

      expect(
        await within(dialog).findByText(/Rekonsiliasi Bank Kas Kecil tanggal 2026-03-31/),
      ).toBeInTheDocument();
      const found = within(dialog).queryAllByRole('link', {
        name: messages.bankReconciliations.view,
      });
      expect(found).toHaveLength(links);
      for (const link of found) {
        expect(link).toHaveAttribute('href', `/cash-bank/reconciliations/${reconciliationId}`);
      }
      expect(within(dialog).queryByText(cycle.conflict)).not.toBeInTheDocument();
      expect(screen.getByText(messages.documentStatus.POSTED, statusLabel)).toBeInTheDocument();
    },
  );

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
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    expect(await within(dialog).findByText(cycle.conflict)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: cycle.confirmVoid })).toBeInTheDocument();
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
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    expect(await within(dialog).findByText(messages.rejected)).toBeInTheDocument();
    expect(within(dialog).getByText('Entri jurnal ini sudah dibalik')).toBeInTheDocument();
    expect(within(dialog).queryByText(cycle.conflict)).not.toBeInTheDocument();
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
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    expect(await within(dialog).findByText(messages.rejected)).toBeInTheDocument();
    expect(within(dialog).getByText('Alokasi melebihi sisa tagihan')).toBeInTheDocument();
    expect(within(dialog).queryByText(cycle.conflict)).not.toBeInTheDocument();
  });

  it('hanya menawarkan Void kepada pemegang manual_journal.void untuk Jurnal Umum yang diposting', async () => {
    const user = userEvent.setup();
    server.use(signedInAs(manualJournalReviewer), serveJournal(posted()));
    const { unmount } = renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByText(messages.documentStatus.POSTED, statusLabel);
    expect(screen.queryByRole('button', { name: cycle.void })).not.toBeInTheDocument();
    expect(await moreActions(user)).not.toContain(cycle.void);
    unmount();

    server.use(signedInAs(admin), serveJournal(voided()));
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByText(messages.documentStatus.VOIDED, statusLabel);
    expect(screen.queryByRole('button', { name: cycle.void })).not.toBeInTheDocument();
    expect(await moreActions(user)).not.toContain(cycle.void);
  });
});
