import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { ManualJournal, Me } from '../lib/api/client';
import { formatDate, formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { cycleText, manualJournals } from '../lib/sourceDocuments';
import { amountText } from '../test/amount';
import { admin, manualJournalReviewer, permissionDenied, signedInAs, without } from '../test/auth';
import { chooseAction, confirmPosting, moreActions } from '../test/cycle';
import { manualJournal } from '../test/documents';
import { bpo, cash, salaries } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { aside, figure } from '../test/sheet';

const text = messages.manualJournals;
const shared = messages.documentForm;
const cycle = cycleText(manualJournals);
const documentId = manualJournal.draft().id;

async function openDetail(journal: ManualJournal) {
  server.use(
    signedInAs(admin),
    http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
      response(200).json(journal),
    ),
  );
  renderApp(`/finance/manual-journals/${documentId}`);
  await screen.findByRole('heading', {
    name: cycle.detailTitle(journal.number ?? journal.draft_code),
  });
}

function lineRow(account: string): HTMLElement {
  const tr = screen.getByText(account).closest('tr');
  if (tr === null) {
    throw new Error(`no line ${account}`);
  }
  return tr;
}

describe('Detail Jurnal Umum', () => {
  it('memuat Total Debit dan Total Kredit sebagai angka kunci', async () => {
    await openDetail(manualJournal.draft({ total_credit: '1000000' }));

    expect(figure(text.totalDebitLabel)).toHaveTextContent('1.500.000,50');
    expect(figure(text.totalCreditLabel)).toHaveTextContent('1.000.000,00');
  });

  it('mencoret kedua total dokumen yang Dibatalkan', async () => {
    await openDetail(manualJournal.voided());

    for (const label of [text.totalDebitLabel, text.totalCreditLabel]) {
      const total = figure(label);
      expect(total).not.toBeNull();
      expect(within(total ?? document.body).getByRole('deletion')).toHaveTextContent(
        '1.500.000,50',
      );
    }
  });

  it('menampilkan data, setiap baris pada sisinya, dan kedua totalnya', async () => {
    await openDetail(manualJournal.draft({ external_reference: 'PAYROLL-12' }));

    expect(screen.getByText(formatDate('2026-12-10'))).toBeInTheDocument();
    expect(screen.getByText('Gaji Desember')).toBeInTheDocument();
    expect(screen.getByText('PAYROLL-12')).toBeInTheDocument();
    expect(screen.getByText(text.currencyValue('IDR', '1'))).toBeInTheDocument();
    const salary = within(lineRow(shared.refLabel(salaries.code, salaries.name)));
    // The memo reads like the Pusat Biaya's code.
    expect(salary.getByText(bpo.code)).toBeInTheDocument();
    expect(salary.getByText(shared.refLabel(bpo.code, bpo.name))).toBeInTheDocument();
    expect(salary.getAllByText(amountText('1.500.000,50'))).toHaveLength(1);
    const paid = within(lineRow(shared.refLabel(cash.code, cash.name)));
    expect(paid.getByText(amountText('1.500.000,50'))).toBeInTheDocument();
    expect(screen.getByRole('status', { name: text.totalDebitLabel })).toHaveTextContent(
      '1.500.000,50',
    );
    expect(screen.getByRole('status', { name: text.totalCreditLabel })).toHaveTextContent(
      '1.500.000,50',
    );
  });

  it('memuat Entri Jurnal dan Jurnal Pembalik di bawah baris, Jejak Dokumen di samping', async () => {
    await openDetail(manualJournal.voided());

    const column = screen.getByRole('complementary');
    for (const name of [cycle.journalEntryTitle, cycle.reversalTitle]) {
      expect(column).not.toContainElement(screen.getByRole('region', { name }));
    }
    expect(aside().getByRole('region', { name: cycle.trailTitle })).toBeInTheDocument();
  });

  it('melipat Entri Jurnal, yang mengulang barisnya, dan membukanya saat diminta', async () => {
    await openDetail(manualJournal.posted());
    const entry = within(screen.getByRole('region', { name: cycle.journalEntryTitle }));
    const toggle = entry.getByRole('button', { name: messages.journalEntry.showLines });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(entry.queryAllByRole('table')).toHaveLength(0);
    // The Buku Besar is one press away all the same.
    expect(entry.getByRole('link', { name: cycle.ledgerLink })).toBeInTheDocument();

    await userEvent.setup().click(toggle);

    expect(entry.getAllByRole('table')).not.toHaveLength(0);
    expect(entry.getByRole('button', { name: messages.journalEntry.hideLines })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('mencetak baris Entri Jurnal yang terlipat di layar, tanpa tombolnya', async () => {
    await openDetail(manualJournal.posted());
    const entry = within(screen.getByRole('region', { name: cycle.journalEntryTitle }));

    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });

    expect(entry.getAllByRole('table')).not.toHaveLength(0);
    expect(
      entry.queryByRole('button', { name: messages.journalEntry.showLines }),
    ).not.toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
  });
});

describe('Detail Jurnal Umum bertanda', () => {
  const reversal = (status: 'DRAFT' | 'POSTED') => ({
    id: '0190f1d2-0000-7000-8000-00000000a009',
    draft_code: 'DRAFT-0009',
    journal_date: '2027-01-01',
    status,
  });

  it('menyebut bahwa jurnalnya perlu dibalik, juga selagi pembalikannya masih Draf', async () => {
    await openDetail(
      manualJournal.draft({ reverse_next_month: true, reversals: [reversal('DRAFT')] }),
    );

    expect(screen.getByText(text.reverseNextMonthLabel)).toBeInTheDocument();
  });

  it('menyebut sudah dibalik begitu pembalikannya diposting', async () => {
    await openDetail(
      manualJournal.draft({ reverse_next_month: true, reversals: [reversal('POSTED')] }),
    );

    expect(screen.getByText(text.reverseNextMonthDone)).toBeInTheDocument();
    expect(screen.queryByText(text.reverseNextMonthLabel)).not.toBeInTheDocument();
  });

  it('menyebut belum dibalik begitu jurnalnya diposting', async () => {
    await openDetail({
      ...manualJournal.posted({}, { submittedBy: admin, postedBy: admin }),
      reverse_next_month: true,
    });

    expect(screen.getByText(text.reverseNextMonthWaiting)).toBeInTheDocument();
  });

  it('tidak menyebut apa pun bila tidak bertanda', async () => {
    await openDetail(manualJournal.draft());

    expect(screen.queryByText(text.reverseNextMonthHeading)).not.toBeInTheDocument();
  });
});

describe('Hapus tanda Perlu dibalik', () => {
  /** JV/2026/12/0001, posted and marked: Belum dibalik. */
  const marked = (fields: Partial<ManualJournal> = {}) =>
    manualJournal.posted({ reverse_next_month: true, ...fields });
  const removed = (): ManualJournal => ({
    ...marked({ reverse_next_month: false }),
    reversal_mark_removed_at: '2027-01-02T03:04:00Z',
    reversal_mark_removed_by: { ...marked().trail.created_by, name: 'Budi Santoso' },
  });
  const reversal = (status: 'DRAFT' | 'POSTED') => ({
    id: '0190f1d2-0000-7000-8000-00000000a009',
    draft_code: 'DRAFT-0009',
    journal_date: '2027-01-01',
    status,
  });

  /** Opens the journal, which the server holds as `journals.at(-1)` at each request. */
  async function openJournal(journals: ManualJournal[], me: Me = admin) {
    server.use(
      signedInAs(me),
      http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
        response(200).json(journals.at(-1) ?? marked()),
      ),
    );
    renderApp(`/finance/manual-journals/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('JV/2026/12/0001') });
  }

  async function ask(user: ReturnType<typeof userEvent.setup>) {
    await chooseAction(user, text.removeMark);
    return screen.findByRole('dialog', { name: text.removeMarkTitle('JV/2026/12/0001') });
  }

  const refuse = (status: 403 | 409 | 500, body: object) =>
    http.post('/api/v1/manual-journals/{manualJournalId}/remove-reversal-mark', ({ response }) =>
      response.untyped(
        Response.json(body, { status, headers: { 'Content-Type': 'application/problem+json' } }),
      ),
    );

  it.each([
    ['selagi belum dibalik', admin, marked()],
    ['selagi pembalikannya masih Draf', admin, marked({ reversals: [reversal('DRAFT')] })],
    ['kepada pemegang hak Posting yang tidak boleh membuat', manualJournalReviewer, marked()],
  ])('menawarkannya %s', async (_, me, journal) => {
    const user = userEvent.setup();
    await openJournal([journal], me);

    expect(await moreActions(user)).toContain(text.removeMark);
  });

  it.each([
    ['tanpa hak Posting', without(admin, 'manual_journal.post'), marked()],
    ['sesudah dibalik', admin, marked({ reversals: [reversal('POSTED')] })],
    ['untuk jurnal tanpa tanda', admin, manualJournal.posted()],
    ['sesudah tandanya dihapus', admin, removed()],
  ])('tidak menawarkannya %s', async (_, me, journal) => {
    const user = userEvent.setup();
    await openJournal([journal], me);

    expect(await moreActions(user)).not.toContain(text.removeMark);
  });

  it('bertanya dulu, dengan Batal yang berfokus dan tidak mengirim apa pun', async () => {
    const user = userEvent.setup();
    await openJournal([marked()]);

    const dialog = await ask(user);

    expect(within(dialog).getByText(text.removeMarkHelp)).toBeInTheDocument();
    // Which journal is meant, as the number alone does not tell.
    for (const value of [formatDate('2026-12-10'), 'Gaji Desember', '1.500.000,50']) {
      expect(within(dialog).getByText(value)).toBeInTheDocument();
    }
    const cancel = within(dialog).getByRole('button', { name: cycle.cancel });
    await waitFor(() => {
      expect(cancel).toHaveFocus();
    });
    await user.click(cancel);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: cycle.moreActions })).toHaveFocus();
  });

  it('menghapus tanda lalu menyebutnya di fakta Pembalikan dan Jejak Dokumen', async () => {
    const journals = [marked()];
    server.use(
      http.post(
        '/api/v1/manual-journals/{manualJournalId}/remove-reversal-mark',
        ({ response }) => {
          journals.push(removed());
          return response(200).json(removed());
        },
      ),
    );
    const user = userEvent.setup();
    await openJournal(journals);
    const dialog = await ask(user);

    await user.click(within(dialog).getByRole('button', { name: text.removeMarkConfirm }));

    const done = await screen.findByText(text.markRemovedDone);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(done.closest('[data-message]')).toHaveFocus();
    });
    expect(await screen.findByText(text.markRemoved)).toBeInTheDocument();
    expect(screen.queryByText(text.reverseNextMonthWaiting)).not.toBeInTheDocument();
    const trail = within(aside().getByRole('region', { name: cycle.trailTitle }));
    const step = trail.getByText(text.markRemovedStep).closest('li');
    expect(step).toHaveTextContent('Budi Santoso');
    expect(step).toHaveTextContent(formatDateTime('2027-01-02T03:04:00Z'));
    // Removing a mark is no change of the journal.
    expect(trail.queryByText(cycle.updatedLabel)).not.toBeInTheDocument();
  });

  it.each([
    [409, { type: 'about:blank', title: 'Conflict', status: 409, code: 'VERSION_CONFLICT' }],
    [403, permissionDenied],
  ] as const)('menyebut mengapa ditolak (%s) tanpa menawarkan lagi', async (status, body) => {
    server.use(refuse(status, body));
    const user = userEvent.setup();
    await openJournal([marked()]);
    const dialog = await ask(user);

    await user.click(within(dialog).getByRole('button', { name: text.removeMarkConfirm }));

    const said = status === 409 ? text.removeMarkConflict : messages.noPermission;
    expect(await within(dialog).findByText(said)).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: text.removeMarkConfirm }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(text.markRemovedDone)).not.toBeInTheDocument();
  });

  it('tidak membiarkan kegagalan sebelumnya di samping pesan berhasil', async () => {
    const journals = [manualJournal.submitted({ reverse_next_month: true })];
    server.use(
      http.post('/api/v1/manual-journals/{manualJournalId}/post', ({ response }) => {
        // Someone else posted it first.
        journals.push(marked());
        return response.untyped(
          Response.json(
            { type: 'about:blank', title: 'Conflict', status: 409, code: 'VERSION_CONFLICT' },
            { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
          ),
        );
      }),
      http.post(
        '/api/v1/manual-journals/{manualJournalId}/remove-reversal-mark',
        ({ response }) => {
          journals.push(removed());
          return response(200).json(removed());
        },
      ),
    );
    server.use(
      signedInAs(admin),
      http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
        response(200).json(journals.at(-1) ?? marked()),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${documentId}`);
    await confirmPosting(user);
    await screen.findByText(cycle.conflictReloaded);
    await screen.findByRole('heading', { name: cycle.detailTitle('JV/2026/12/0001') });

    const dialog = await ask(user);
    await user.click(within(dialog).getByRole('button', { name: text.removeMarkConfirm }));

    await screen.findByText(text.markRemovedDone);
    expect(screen.queryByText(cycle.conflictReloaded)).not.toBeInTheDocument();
  });

  it('menyebut kegagalan dan bisa dicoba lagi', async () => {
    server.use(refuse(500, { type: 'about:blank', title: 'Error', status: 500 }));
    const user = userEvent.setup();
    await openJournal([marked()]);
    const dialog = await ask(user);

    await user.click(within(dialog).getByRole('button', { name: text.removeMarkConfirm }));

    expect(await within(dialog).findByText(text.removeMarkFailed)).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: text.removeMarkConfirm }),
    ).toBeInTheDocument();
  });
});
