import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { ManualJournal, ManualJournalLink, Me } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { cycleText, manualJournals } from '../lib/sourceDocuments';
import { admin, signedInAs, without } from '../test/auth';
import { chooseAction, moreActions } from '../test/cycle';
import { typeDate } from '../test/date';
import { manualJournal } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { aside } from '../test/sheet';

const text = messages.manualJournals;
const cycle = cycleText(manualJournals);
const originalId = manualJournal.draft().id;
const reversalId = '0190f1d2-0000-7000-8000-00000000a002';

/** JV/2026/12/0001, dated 10 December 2026. */
const posted = (fields: Partial<ManualJournal> = {}) => manualJournal.posted(fields);

const linkOf = (journal: ManualJournal): ManualJournalLink => ({
  id: journal.id,
  draft_code: journal.draft_code,
  journal_date: journal.journal_date,
  status: journal.status,
  ...(journal.number === undefined ? {} : { number: journal.number }),
});

/** The Draf reversing the posted journal, as the server makes it. */
const reversal = (date = '2027-01-01') =>
  manualJournal.draft({
    id: reversalId,
    draft_code: 'DRAFT-0008',
    journal_date: date,
    description: 'Pembalikan JV/2026/12/0001: Gaji Desember',
    reverses: linkOf(posted()),
  });

/** Serves the journals by id, as they are at the time of the request. */
function serveJournals(journals: () => ManualJournal[], me: Me = admin) {
  server.use(
    signedInAs(me),
    http.get('/api/v1/manual-journals/{manualJournalId}', ({ params, response }) => {
      const found = journals().find((journal) => journal.id === params.manualJournalId);
      return response(200).json(found ?? posted());
    }),
  );
}

async function openDetail(code: string, id = originalId) {
  renderApp(`/finance/manual-journals/${id}`);
  await screen.findByRole('heading', { name: cycle.detailTitle(code) });
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await chooseAction(user, text.reverse);
  return screen.findByRole('dialog', { name: text.reverseTitle('JV/2026/12/0001') });
}

describe('Buat pembalikan', () => {
  it.each([
    ['2026-03-31', '2026-04-01'],
    ['2027-01-31', '2027-02-01'],
    ['2026-12-10', '2027-01-01'],
  ])('mengisi tanggal awal bulan sesudah jurnal %s', async (date, expected) => {
    serveJournals(() => [posted({ journal_date: date })]);
    const user = userEvent.setup();
    await openDetail('JV/2026/12/0001');

    const dialog = await openDialog(user);

    const field = within(dialog).getByLabelText(text.reverseDateLabel);
    expect(field).toHaveValue(formatDate(expected));
    await waitFor(() => {
      expect(field).toHaveFocus();
    });
    expect(
      within(dialog).getByText(text.reverseHelp('JV/2026/12/0001', formatDate(date))),
    ).toBeInTheDocument();
  });

  it('membuat Draf dengan tanggal yang diisi lalu membukanya', async () => {
    const sent: unknown[] = [];
    let journals = [posted()];
    serveJournals(() => journals);
    server.use(
      http.post(
        '/api/v1/manual-journals/{manualJournalId}/reversal',
        async ({ request, response }) => {
          sent.push(await request.json());
          journals = [
            posted({ reversals: [linkOf(reversal('2027-01-05'))] }),
            reversal('2027-01-05'),
          ];
          return response(201).json(reversal('2027-01-05'));
        },
      ),
    );
    const user = userEvent.setup();
    await openDetail('JV/2026/12/0001');
    const dialog = await openDialog(user);

    await typeDate(user, within(dialog).getByLabelText(text.reverseDateLabel), '5/1/2027');
    await user.click(within(dialog).getByRole('button', { name: text.reverseConfirm }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0008') });
    expect(await screen.findByText(cycle.draftSaved)).toBeInTheDocument();
    expect(sent).toEqual([{ journal_date: '2027-01-05' }]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('menolak tanggal yang tidak sesudah tanggal jurnal asal tanpa mengirimnya', async () => {
    serveJournals(() => [posted()]);
    const user = userEvent.setup();
    await openDetail('JV/2026/12/0001');
    const dialog = await openDialog(user);

    await typeDate(user, within(dialog).getByLabelText(text.reverseDateLabel), '10/12/2026');
    await user.click(within(dialog).getByRole('button', { name: text.reverseConfirm }));

    expect(
      await within(dialog).findByText(text.reverseDateNotAfter(formatDate('2026-12-10'))),
    ).toBeInTheDocument();
  });

  it('menyebut pembalikan yang sudah ada dengan tautannya bila didahului orang lain', async () => {
    serveJournals(() => [posted(), reversal()]);
    server.use(
      http.post('/api/v1/manual-journals/{manualJournalId}/reversal', ({ response }) =>
        response.untyped(
          Response.json(
            {
              type: 'about:blank',
              title: 'Conflict',
              status: 409,
              code: 'ACCRUAL_REVERSAL_EXISTS',
              accrual_reversal: { id: reversalId, code: 'DRAFT-0008' },
            },
            { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
          ),
        ),
      ),
    );
    const user = userEvent.setup();
    await openDetail('JV/2026/12/0001');
    const dialog = await openDialog(user);

    await user.click(within(dialog).getByRole('button', { name: text.reverseConfirm }));

    expect(await within(dialog).findByText(text.reverseExists)).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: text.reverseConfirm }),
    ).not.toBeInTheDocument();
    await user.click(
      within(dialog).getByRole('link', { name: text.reverseOpenExisting('DRAFT-0008') }),
    );
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0008') });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([
    ['tanpa izin membuat Jurnal Umum', without(admin, 'manual_journal.create'), posted()],
    ['untuk jurnal yang belum diposting', admin, manualJournal.submitted()],
    ['untuk jurnal yang sudah di-void', admin, manualJournal.voided()],
    ['untuk sebuah pembalikan', admin, posted({ reverses: linkOf(posted()) })],
    ['selama pembalikannya masih berlaku', admin, posted({ reversals: [linkOf(reversal())] })],
  ])('tidak menawarkannya %s', async (_, me, journal) => {
    serveJournals(() => [journal], me);
    const user = userEvent.setup();
    await openDetail(journal.number ?? journal.draft_code);

    expect(await moreActions(user)).not.toContain(text.reverse);
  });

  it('menawarkannya lagi sesudah pembalikannya di-void', async () => {
    serveJournals(() => [
      posted({
        reversals: [{ ...linkOf(reversal()), status: 'VOIDED', number: 'JV/2027/01/0001' }],
      }),
    ]);
    const user = userEvent.setup();
    await openDetail('JV/2026/12/0001');

    expect(await moreActions(user)).toContain(text.reverse);
  });
});

describe('Tautan pembalikan', () => {
  it('menampilkan Dibalik oleh di jurnal asal dan Pembalikan dari di pembalikannya', async () => {
    serveJournals(() => [posted({ reversals: [linkOf(reversal())] }), reversal()]);
    const user = userEvent.setup();
    await openDetail('JV/2026/12/0001');

    const reversedBy = within(aside().getByRole('region', { name: text.reversedByTitle }));
    expect(reversedBy.getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
    await user.click(reversedBy.getByRole('link', { name: 'DRAFT-0008' }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0008') });
    const reverses = within(aside().getByRole('region', { name: text.reversesTitle }));
    expect(reverses.getByRole('link', { name: 'JV/2026/12/0001' })).toBeInTheDocument();
    expect(reverses.getByText(messages.documentStatus.POSTED)).toBeInTheDocument();
    expect(reverses.getByText(text.reversalKeepsLines)).toBeInTheDocument();
  });

  it('menyebut jurnal asal belum dibalik bila semua pembalikannya dibatalkan', async () => {
    serveJournals(() => [posted({ reversals: [{ ...linkOf(reversal()), status: 'VOIDED' }] })]);
    await openDetail('JV/2026/12/0001');

    expect(aside().getByText(text.reversalsVoided)).toBeInTheDocument();
  });

  it('tidak menampilkan Dokumen terkait pada jurnal tanpa pembalikan', async () => {
    serveJournals(() => [posted()]);
    await openDetail('JV/2026/12/0001');

    expect(screen.queryByText(text.reversedByTitle)).not.toBeInTheDocument();
    expect(screen.queryByText(text.reversesTitle)).not.toBeInTheDocument();
  });
});

describe('Void jurnal yang sudah dibalik', () => {
  it.each(['DRAFT', 'SUBMITTED', 'POSTED'] as const)(
    'menyebut pembalikan berstatus %s sebagai penghalangnya',
    async (status) => {
      serveJournals(() => [posted({ reversals: [{ ...linkOf(reversal()), status }] })]);
      const user = userEvent.setup();
      await openDetail('JV/2026/12/0001');

      await chooseAction(user, cycle.void);

      const dialog = await screen.findByRole('dialog', { name: text.voidReversedTitle });
      expect(within(dialog).getByText(text.voidReversedHelp[status])).toBeInTheDocument();
      expect(within(dialog).getByRole('link', { name: 'DRAFT-0008' })).toBeInTheDocument();
    },
  );
});
