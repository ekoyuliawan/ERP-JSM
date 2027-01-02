import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ManualJournal,
  ManualJournalFormOptions,
  ManualJournalInput,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, manualJournals } from '../lib/sourceDocuments';
import { admin, manualJournalReader, permissionDenied, signedInAs } from '../test/auth';
import { chooseAction } from '../test/cycle';
import { manualJournal } from '../test/documents';
import { bpo, cash, idr, rent, salaries } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { answer, expectNoQuestion, unloadPrevented } from '../test/unsavedChanges';

const text = messages.manualJournals;
const shared = messages.documentForm;
const cycle = cycleText(manualJournals);

const formOptions: ManualJournalFormOptions = {
  currency: idr,
  accounts: [cash, salaries, rent],
  cost_centers: [bpo],
};

/** December's journal, posted: what a monthly entry is copied from. */
const december = manualJournal.posted({
  journal_date: '2026-12-10',
  description: 'Amortisasi sewa Desember 2026',
  external_reference: 'MEMO-12/2026',
  lines: [
    {
      incomplete: false,
      account: rent,
      account_type: 'EXPENSE',
      side: 'DEBIT',
      amount: '1500000.5',
      cost_center: bpo,
      memo: 'Sewa bulan DESEMBER',
    },
    {
      incomplete: false,
      account: cash,
      account_type: 'ASSET',
      side: 'CREDIT',
      amount: '1500000.5',
      memo: 'Kontrak Desember 2025',
    },
  ],
});

const serveOptions = (offered: ManualJournalFormOptions = formOptions) =>
  http.get('/api/v1/manual-journals/form-options', ({ response }) => response(200).json(offered));

const serveJournal = (current: ManualJournal) =>
  http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
    response(200).json(current),
  );

const copyPath = (id: string) => `/finance/manual-journals/new?copy_of=${id}`;

async function openCopy(source: ManualJournal = december) {
  const user = userEvent.setup();
  renderApp(copyPath(source.id));
  await screen.findByRole('button', { name: shared.save });
  return user;
}

const memo = (line: number) =>
  screen.getByRole('textbox', { name: shared.inLine(text.memoLabel, line) });
const description = () => screen.getByRole('textbox', { name: text.descriptionLabel });
const notice = (source: ManualJournal = december) =>
  screen.getByRole('region', { name: text.copiedFrom(source.number ?? source.draft_code) });

// Today is in the January after the journals copied here were made.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 5, 10, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Salin jurnal', () => {
  it('membuka jurnal baru dari halaman jurnal, bertanggal hari ini, dan menyimpan hanya saat diminta', async () => {
    const bodies: ManualJournalInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions(),
      serveJournal(december),
      http.post('/api/v1/manual-journals', async ({ request, response }) => {
        bodies.push(await request.json());
        // The fixtures share one id: from here on it is the Draf just saved that is read.
        server.use(serveJournal(manualJournal.draft()));
        return response(201).json(manualJournal.draft());
      }),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${december.id}`);
    await screen.findByRole('heading', { name: cycle.detailTitle(december.number ?? '') });

    await chooseAction(user, text.copy);

    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });
    expect(window.location.pathname + window.location.search).toBe(copyPath(december.id));
    expect(screen.getByLabelText(text.dateLabel)).toHaveValue('5 Jan 2027');
    expect(description()).toHaveValue('Amortisasi sewa Januari 2027');
    expect(screen.getByLabelText(text.referenceLabel)).toHaveValue('');
    expect(memo(1)).toHaveValue('Sewa bulan JANUARI');
    expect(memo(2)).toHaveValue('Kontrak Desember 2025');
    await user.click(within(notice()).getByRole('button', { name: shared.copyDetails }));
    const said = within(notice());
    for (const change of [
      shared.copiedUnsaved,
      text.copiedDate('5 Jan 2027'),
      text.copiedReferenceCleared('MEMO-12/2026'),
      text.copiedDescriptionMonth('Desember 2026', 'Januari 2027'),
      text.copiedMemoMonth('1', 'Desember 2026', 'Januari 2027'),
    ]) {
      // The panel may still be coming in.
      await waitFor(() => {
        expect(said.getByText(change)).toBeVisible();
      });
    }
    expect(said.queryByText(text.copiedEmptied)).not.toBeInTheDocument();
    expect(bodies).toEqual([]);

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0007') });
    expectNoQuestion();
    expect(bodies).toEqual([
      {
        journal_date: '2027-01-05',
        description: 'Amortisasi sewa Januari 2027',
        lines: [
          {
            account_id: rent.id,
            side: 'DEBIT',
            amount: '1500000.5',
            cost_center_id: bpo.id,
            memo: 'Sewa bulan JANUARI',
          },
          {
            account_id: cash.id,
            side: 'CREDIT',
            amount: '1500000.5',
            memo: 'Kontrak Desember 2025',
          },
        ],
      },
    ]);
  });

  it.each([
    ['Draf', manualJournal.draft()],
    ['Diajukan', manualJournal.submitted()],
    ['Dibatalkan', manualJournal.voided()],
  ])('menawarkan salinan pada jurnal %s', async (_, source) => {
    server.use(signedInAs(admin), serveOptions(), serveJournal(source));
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${source.id}`);
    await screen.findByRole('heading', {
      name: cycle.detailTitle(source.number ?? source.draft_code),
    });

    await chooseAction(user, text.copy);

    await screen.findByRole('heading', { name: text.newTitle });
  });

  it('mengosongkan Akun dan Pusat Biaya yang tidak ditawarkan lagi dan menyebut barisnya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions({ ...formOptions, accounts: [cash, salaries], cost_centers: [] }),
      serveJournal(december),
    );
    await openCopy();

    for (const label of [text.accountLabel, text.costCenterLabel]) {
      const field = screen
        .getByRole('combobox', { name: shared.inLine(label, 1) })
        .closest('.ant-select');
      expect(field).not.toHaveTextContent(/Beban Sewa|BPO/);
    }
    expect(screen.getByRole('textbox', { name: shared.inLine(text.amountLabel, 1) })).toHaveValue(
      '1.500.000,50',
    );
    const said = within(notice());
    expect(said.getByText(text.copiedEmptied)).toBeVisible();
    expect(said.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      text.copiedEmptiedLines(text.accountLabel, shared.refLabel(rent.code, rent.name), '1'),
      text.copiedEmptiedLines(text.costCenterLabel, shared.refLabel(bpo.code, bpo.name), '1'),
    ]);
  });

  it('menyalin Draf yang belum lengkap dengan isian kosongnya tetap kosong', async () => {
    const unfinished = manualJournal.draft({
      description: '',
      provisional: true,
      lines: [{ incomplete: true, account: cash, account_type: 'ASSET', side: 'CREDIT' }],
    });
    server.use(signedInAs(admin), serveOptions(), serveJournal(unfinished));
    await openCopy(unfinished);

    expect(description()).toHaveValue('');
    expect(screen.getByRole('textbox', { name: shared.inLine(text.amountLabel, 1) })).toHaveValue(
      '',
    );
    expect(memo(1)).toHaveValue('');
    expect(within(notice(unfinished)).queryByText(text.copiedEmptied)).not.toBeInTheDocument();
  });

  it('tidak menawarkan salinan tanpa izin membuat Jurnal Umum', async () => {
    server.use(signedInAs(manualJournalReader), serveJournal(december));
    renderApp(`/finance/manual-journals/${december.id}`);
    await screen.findByRole('heading', { name: cycle.detailTitle(december.number ?? '') });

    expect(screen.queryByRole('button', { name: cycle.moreActions })).not.toBeInTheDocument();
  });

  it('menampilkan 403 pada alamat salinan tanpa izin membuat Jurnal Umum', async () => {
    server.use(signedInAs(manualJournalReader));
    renderApp(copyPath(december.id));

    expect(await screen.findByText(messages.forbidden.description)).toBeVisible();
  });

  it('membuka form kosong bila copy_of bukan id', async () => {
    server.use(signedInAs(admin), serveOptions());
    renderApp(copyPath('bukan-id'));
    await screen.findByRole('button', { name: shared.save });

    expect(description()).toHaveValue('');
    expect(screen.queryByText(shared.copiedUnsaved)).not.toBeInTheDocument();
  });

  it('mengatakan bila jurnal yang akan disalin tidak ditemukan', async () => {
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
        response(404).json({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          code: 'NOT_FOUND',
        }),
      ),
    );
    renderApp(copyPath(december.id));

    expect(await screen.findByText(text.sourceNotFound)).toBeVisible();
    expect(screen.getByRole('link', { name: cycle.backToList })).toBeVisible();
  });

  it('mengatakan bila jurnal yang akan disalin gagal dimuat, dan memuatnya lagi', async () => {
    let failing = true;
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
        failing
          ? response.untyped(new HttpResponse(null, { status: 500 }))
          : response(200).json(december),
      ),
    );
    const user = userEvent.setup();
    renderApp(copyPath(december.id));
    expect(await screen.findByText(text.sourceLoadFailed)).toBeVisible();

    failing = false;
    await user.click(screen.getByRole('button', { name: messages.retry }));

    await screen.findByRole('button', { name: shared.save });
    expect(description()).toHaveValue('Amortisasi sewa Januari 2027');
  });

  it('menampilkan 403 bila jurnal yang akan disalin tidak boleh dibaca', async () => {
    server.use(
      signedInAs(admin),
      serveOptions(),
      http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
        response.untyped(HttpResponse.json(permissionDenied, { status: 403 })),
      ),
    );
    renderApp(copyPath(december.id));

    expect(await screen.findByText(messages.forbidden.description)).toBeVisible();
  });

  it('bertanya sebelum salinan yang belum disimpan ditinggalkan', async () => {
    server.use(signedInAs(admin), serveOptions(), serveJournal(december));
    const user = await openCopy();
    expect(unloadPrevented()).toBe(true);

    await user.click(screen.getByRole('link', { name: cycle.cancel }));
    await answer(user, 'stay');

    expect(description()).toHaveValue('Amortisasi sewa Januari 2027');
  });
});

describe('Salin jurnal yang bertanda', () => {
  it('membawa tanda Perlu dibalik bulan berikutnya', async () => {
    const marked = { ...december, reverse_next_month: true };
    server.use(signedInAs(admin), serveOptions(), serveJournal(marked));

    await openCopy(marked);

    expect(screen.getByRole('checkbox', { name: text.reverseNextMonthLabel })).toBeChecked();
  });
});
