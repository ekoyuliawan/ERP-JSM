import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type {
  ErrorCode,
  ManualJournal,
  ManualJournalFormOptions,
  ManualJournalInput,
  Me,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import {
  admin,
  manualJournalReader,
  manualJournalReviewer,
  manualJournalSubmitter,
  signedInAs,
} from '../test/auth';
import { typeDate } from '../test/date';
import { amountText } from '../test/amount';
import { confirmPosting } from '../test/cycle';
import { manualJournal } from '../test/documents';
import { bpo, cash, idr, revenue, salaries, noListSummary } from '../test/fixtures';
import { expectOneLineCell } from '../test/lineText';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { trailStep } from '../test/trail';
import { cycleText, manualJournals } from '../lib/sourceDocuments';

const text = messages.manualJournals;
const shared = messages.documentForm;
const cycle = cycleText(manualJournals);
const formOptions: ManualJournalFormOptions = {
  currency: idr,
  accounts: [cash, revenue],
  cost_centers: [bpo],
};

const journalId = manualJournal.draft().id;

/** As a Draf may be: Kas credits only 1.000.000 of the 1.500.000,50 Gaji. */
const unbalanced: Partial<ManualJournal> = {
  total_credit: '1000000',
  lines: [
    {
      incomplete: false,
      account: salaries,
      account_type: 'EXPENSE',
      side: 'DEBIT',
      amount: '1500000.5',
      cost_center: bpo,
      memo: 'BPO',
    },
    { incomplete: false, account: cash, account_type: 'ASSET', side: 'CREDIT', amount: '1000000' },
  ],
};

function journal(fields: Partial<ManualJournal> = {}): ManualJournal {
  return manualJournal.draft({ ...unbalanced, ...fields });
}

const serveOptions = http.get('/api/v1/manual-journals/form-options', ({ response }) =>
  response(200).json(formOptions),
);

function serveJournal(current: ManualJournal) {
  return http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
    response(200).json(current),
  );
}

const serveEmptyList = http.get('/api/v1/manual-journals', ({ response }) =>
  response(200).json({ items: [], total: 0, summary: noListSummary }),
);

function field(label: string, line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(label, line) });
}

async function choose(user: ReturnType<typeof userEvent.setup>, label: string, option: string) {
  await user.click(screen.getByRole('combobox', { name: label }));
  // Earlier dropdowns stay in the DOM and a chosen value carries its title too, so the
  // option clicked is the one in the dropdown just opened.
  const options = (await screen.findAllByTitle(option)).filter((element) =>
    element.classList.contains('ant-select-item-option'),
  );
  const target = options.at(-1);
  if (target === undefined) {
    throw new Error(`no option ${option}`);
  }
  await user.click(target);
}

function rejected(errors: { field: string; code: ErrorCode; message: string }[]) {
  return {
    type: 'about:blank',
    title: 'Unprocessable Entity',
    status: 422,
    code: errors[0]?.code ?? 'VALIDATION_FAILED',
    errors,
  };
}

function submitted(by: Me, fields: Partial<ManualJournal> = {}) {
  return manualJournal.submitted({ ...unbalanced, ...fields }, { submittedBy: by });
}

/** The journal, balanced, posted by the reviewer: numbered, with the Journal Entry it wrote. */
function posted(): ManualJournal {
  return manualJournal.posted(
    {},
    { submittedBy: manualJournalSubmitter, postedBy: manualJournalReviewer },
  );
}

/** The status shown in its label, apart from the same word labelling when it was submitted. */
const statusLabel = { selector: '[data-status]' };

function total(label: string): string | null {
  return screen.getByLabelText(label).textContent;
}

describe('Form Jurnal Umum', () => {
  it('menaruh baris di kisi berkepala kolom, total di bilah bawah, dan menandai isian wajib', async () => {
    server.use(signedInAs(admin), serveOptions);
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('button', { name: shared.save });

    const grid = screen.getByRole('table', { name: shared.linesTitle });
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((column) => column.textContent),
    ).toEqual([
      shared.lineNumberLabel,
      text.accountLabel,
      text.sideLabel,
      text.amountLabel,
      text.costCenterLabel,
      text.memoLabel,
    ]);
    const bar = screen.getByRole('group', { name: shared.barLabel });
    for (const label of [text.totalDebitLabel, text.totalCreditLabel, text.differenceLabel]) {
      expect(within(bar).getByLabelText(label)).toHaveTextContent('0,00');
    }
    expect(within(bar).getByText(text.unbalanced)).toBeInTheDocument();
    for (const required of [
      screen.getByLabelText(text.dateLabel),
      screen.getByLabelText(text.descriptionLabel),
      screen.getByRole('combobox', { name: shared.inLine(text.accountLabel, 1) }),
      screen.getByRole('combobox', { name: shared.inLine(text.sideLabel, 1) }),
      field(text.amountLabel, 1),
    ]) {
      expect(required).toBeRequired();
    }
    expect(screen.getByLabelText(text.referenceLabel)).not.toBeRequired();
    expect(field(text.memoLabel, 1)).not.toBeRequired();
  });

  it('menjadikan Memo baris satu isian yang bisa turun baris', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('button', { name: shared.save });
    // A new journal starts with two lines.
    await user.click(screen.getByRole('button', { name: shared.removeLine(2) }));

    await expectOneLineCell(
      user,
      (line) => field(text.memoLabel, line),
      () => screen.getByRole('combobox', { name: shared.inLine(text.accountLabel, 2) }),
    );
  });

  it('berpindah, menghapus, dan mengurungkan baris dengan pintasan kisi', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('button', { name: shared.save });

    await choose(user, shared.inLine(text.accountLabel, 1), shared.refLabel('1101', 'Kas'));
    await choose(user, shared.inLine(text.accountLabel, 2), shared.refLabel('1101', 'Kas'));
    await user.type(field(text.amountLabel, 1), '3');
    await user.type(field(text.amountLabel, 2), '4');
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(field(text.amountLabel, 1)).toHaveFocus();

    await user.keyboard('{Alt>}{Delete}{/Alt}');
    expect(screen.getByLabelText(text.totalCreditLabel)).toHaveTextContent('4,00');
    expect(screen.getByLabelText(text.totalDebitLabel)).toHaveTextContent('0,00');
    await user.keyboard('{Control>}z{/Control}');
    expect(screen.getByLabelText(text.totalDebitLabel)).toHaveTextContent('3,00');
  });

  it('menyimpan draf yang belum seimbang dengan total berjalan dan nominal persis', async () => {
    const bodies: ManualJournalInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/manual-journals', async ({ request, response }) => {
        const body = await request.json();
        bodies.push(body);
        return response(201).json(journal({ total_credit: '1000000' }));
      }),
      serveJournal(journal()),
    );
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('heading', { name: text.newTitle });
    // The title shows while the form loads; it is in once it can be saved.
    await screen.findByRole('button', { name: shared.save });

    const date = screen.getByLabelText(text.dateLabel);
    await typeDate(user, date, '10/12/2026');
    await user.type(screen.getByLabelText(text.descriptionLabel), 'Gaji Desember');

    await choose(
      user,
      shared.inLine(text.accountLabel, 1),
      shared.refLabel('4101', 'Pendapatan Jasa'),
    );
    await user.type(field(text.amountLabel, 1), '1500000,5');
    await choose(
      user,
      shared.inLine(text.costCenterLabel, 1),
      shared.refLabel('BPO', 'Business Process'),
    );
    await choose(user, shared.inLine(text.accountLabel, 2), shared.refLabel('1101', 'Kas'));
    await user.type(field(text.amountLabel, 2), '1.000.000');
    await user.tab();

    // Typed amounts are shown back the id-ID way.
    expect(field(text.amountLabel, 1)).toHaveValue('1.500.000,50');
    expect(total(text.totalDebitLabel)).toBe('1.500.000,50');
    expect(total(text.totalCreditLabel)).toBe('1.000.000,00');
    expect(total(text.differenceLabel)).toBe('500.000,50');
    expect(screen.getByText(text.heavier(text.side.DEBIT))).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0007') });
    expect(bodies).toEqual([
      {
        journal_date: '2026-12-10',
        description: 'Gaji Desember',
        lines: [
          { account_id: revenue.id, side: 'DEBIT', amount: '1500000.5', cost_center_id: bpo.id },
          { account_id: cash.id, side: 'CREDIT', amount: '1000000' },
        ],
      },
    ]);
  });

  it('menandai baris seimbang begitu total Debit sama dengan total Kredit', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await choose(user, shared.inLine(text.accountLabel, 1), shared.refLabel('1101', 'Kas'));
    await choose(user, shared.inLine(text.accountLabel, 2), shared.refLabel('1101', 'Kas'));
    await user.type(field(text.amountLabel, 1), '0,1');
    await user.type(field(text.amountLabel, 2), '0,35');
    await user.tab();

    // The difference says which side is heavier, in the bar, in sight without scrolling.
    const bar = screen.getByRole('group', { name: shared.barLabel });
    expect(total(text.differenceLabel)).toBe('0,25');
    expect(within(bar).getByText(text.heavier(text.side.CREDIT))).toBeInTheDocument();

    await user.clear(field(text.amountLabel, 2));
    await user.type(field(text.amountLabel, 2), '0,1');
    await user.tab();

    expect(total(text.differenceLabel)).toBe('0,00');
    expect(screen.getByText(text.balanced)).toBeInTheDocument();
  });

  it('menyimpan jurnal tanpa Deskripsi dengan baris belum lengkap, dan menyebut yang kurang di bilah', async () => {
    const bodies: ManualJournalInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/manual-journals', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(journal());
      }),
      serveJournal(journal()),
    );
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await typeDate(user, screen.getByLabelText(text.dateLabel), '10/12/2026');
    // Line 2 is left with nothing on it, which the Draf does not keep.
    await user.type(field(text.amountLabel, 1), '750000');

    const bar = screen.getByRole('group', { name: shared.barLabel });
    expect(
      within(bar).getByText(`${text.descriptionMissing}; ${shared.incompleteLines([1])}`),
    ).toBeInTheDocument();
    expect(within(bar).getByText(shared.draftStillSaves)).toBeInTheDocument();
    expect(total(text.provisionalTotalDebitLabel)).toBe('0,00');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0007') });
    expect(bodies).toEqual([
      {
        journal_date: '2026-12-10',
        description: '',
        lines: [{ side: 'DEBIT', amount: '750000' }],
      },
    ]);
  });

  it('menolak nominal yang tidak sah per baris sebelum dikirim', async () => {
    let posted = false;
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/manual-journals', ({ response }) => {
        posted = true;
        return response(201).json(journal());
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await user.type(screen.getByLabelText(text.descriptionLabel), 'Koreksi');
    await user.type(field(text.amountLabel, 1), '10,505');
    await user.type(field(text.amountLabel, 2), '0');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(field(text.amountLabel, 1)).toHaveAccessibleDescription(text.amountDecimals(2, 'IDR'));
    });
    expect(field(text.amountLabel, 2)).toHaveAccessibleDescription(text.amountPositive);
    expect(posted).toBe(false);
  });

  it('menempatkan galat server pada baris dan kolom yang disebutnya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/manual-journals', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [
            { field: 'lines.1.account_id', message: 'Akun tidak ditemukan' },
            { field: 'lines.0.memo', message: 'paling banyak 500 karakter' },
          ],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await user.type(screen.getByLabelText(text.descriptionLabel), 'Koreksi');
    await choose(user, shared.inLine(text.accountLabel, 1), shared.refLabel('1101', 'Kas'));
    await choose(
      user,
      shared.inLine(text.accountLabel, 2),
      shared.refLabel('4101', 'Pendapatan Jasa'),
    );
    await user.type(field(text.amountLabel, 1), '5');
    await user.type(field(text.amountLabel, 2), '5');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', { name: shared.inLine(text.accountLabel, 2) }),
      ).toHaveAccessibleDescription('4101 — Pendapatan Jasa Akun tidak ditemukan');
    });
    expect(field(text.memoLabel, 1)).toHaveAccessibleDescription('Paling banyak 500 karakter');
  });

  it('menyimpan lalu mengajukan, dan menempatkan penolakan Posting Engine pada barisnya', async () => {
    const creates: unknown[] = [];
    const puts: unknown[] = [];
    const submits: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveJournal(submitted(admin, { version: 3 })),
      http.post('/api/v1/manual-journals', async ({ request, response }) => {
        creates.push(await request.json());
        return response(201).json(journal({ version: 1 }));
      }),
      http.put('/api/v1/manual-journals/{manualJournalId}', async ({ request, response }) => {
        puts.push(await request.json());
        return response(200).json(journal({ version: 2 }));
      }),
      http.post(
        '/api/v1/manual-journals/{manualJournalId}/submit',
        async ({ request, response }) => {
          submits.push(await request.json());
          if (submits.length === 1) {
            return response(422).json(
              rejected([
                {
                  field: 'lines.0.cost_center_id',
                  code: 'DIMENSION_REQUIRED',
                  message: 'Akun 1101 mewajibkan Pusat Biaya',
                },
                {
                  field: 'lines',
                  code: 'JOURNAL_UNBALANCED',
                  message: 'total Debit tidak sama dengan total Kredit',
                },
              ]),
            );
          }
          return response(200).json(submitted(admin, { version: 3 }));
        },
      ),
    );
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await user.type(screen.getByLabelText(text.descriptionLabel), 'Koreksi');
    await choose(user, shared.inLine(text.accountLabel, 1), shared.refLabel('1101', 'Kas'));
    await choose(
      user,
      shared.inLine(text.accountLabel, 2),
      shared.refLabel('4101', 'Pendapatan Jasa'),
    );
    await user.type(field(text.amountLabel, 1), '5');
    await user.type(field(text.amountLabel, 2), '4');
    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', { name: shared.inLine(text.costCenterLabel, 1) }),
      ).toHaveAccessibleDescription('Akun 1101 mewajibkan Pusat Biaya');
    });
    expect(screen.getByText('Total Debit tidak sama dengan total Kredit')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: text.newTitle })).toBeInTheDocument();

    // The draft is saved already, so trying again updates it instead of creating another.
    await user.click(await screen.findByRole('button', { name: shared.saveAndSubmit }));
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0007') });
    expect(creates).toHaveLength(1);
    expect(puts).toEqual([expect.objectContaining({ version: 1 })]);
    expect(submits).toEqual([{ version: 1 }, { version: 2 }]);
  });

  it('menempatkan penolakan akun kontrol Piutang Usaha pada Akun barisnya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveJournal(journal({ version: 1 })),
      http.post('/api/v1/manual-journals', ({ response }) =>
        response(201).json(journal({ version: 1 })),
      ),
      http.post('/api/v1/manual-journals/{manualJournalId}/submit', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'lines.1.account_id',
              code: 'CONTROL_ACCOUNT',
              message:
                'Akun 4101 adalah akun kontrol Piutang Usaha; hanya Faktur Penjualan yang dapat mempostingnya',
            },
          ]),
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await user.type(screen.getByLabelText(text.descriptionLabel), 'Pelunasan');
    await choose(user, shared.inLine(text.accountLabel, 1), shared.refLabel('1101', 'Kas'));
    await choose(
      user,
      shared.inLine(text.accountLabel, 2),
      shared.refLabel('4101', 'Pendapatan Jasa'),
    );
    await user.type(field(text.amountLabel, 1), '5');
    await user.type(field(text.amountLabel, 2), '5');
    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', { name: shared.inLine(text.accountLabel, 2) }),
      ).toHaveAccessibleDescription(
        '4101 — Pendapatan Jasa Akun 4101 adalah akun kontrol Piutang Usaha; hanya Faktur Penjualan yang dapat mempostingnya',
      );
    });
  });

  it('hanya menawarkan simpan dan ajukan kepada pemegang manual_journal.submit', async () => {
    server.use(
      signedInAs({ ...manualJournalSubmitter, permissions: ['manual_journal.create'] }),
      serveOptions,
    );
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    expect(screen.getByRole('button', { name: shared.save })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: shared.saveAndSubmit })).not.toBeInTheDocument();
  });

  it('menambah dan menghapus baris', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await user.type(field(text.amountLabel, 3), '7');
    await user.click(screen.getByRole('button', { name: shared.removeLine(1) }));

    expect(screen.queryByRole('textbox', { name: shared.inLine(text.amountLabel, 3) })).toBeNull();
    expect(field(text.amountLabel, 2)).toHaveValue('7,00');
  });

  it('mengubah draf dengan version yang dibuka dan melaporkan konflik', async () => {
    const puts: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveJournal(journal()),
      http.put('/api/v1/manual-journals/{manualJournalId}', async ({ request, response }) => {
        puts.push(await request.json());
        return response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}/edit`);
    await screen.findByRole('heading', { name: text.editTitle('DRAFT-0007') });
    await screen.findByRole('button', { name: shared.save });

    // The draft's own lines show, including an account no longer offered (6101).
    expect(screen.getByLabelText(text.descriptionLabel)).toHaveValue('Gaji Desember');
    expect(field(text.amountLabel, 1)).toHaveValue('1.500.000,50');
    expect(screen.getByTitle(shared.refLabel('6101', 'Beban Gaji'))).toBeInTheDocument();
    expect(field(text.memoLabel, 1)).toHaveValue('BPO');
    // That account stays on its own line only: no other line may pick it.
    await user.click(screen.getByRole('combobox', { name: shared.inLine(text.accountLabel, 2) }));
    const offered = (await screen.findAllByTitle(shared.refLabel('1101', 'Kas'))).filter(
      (element) => element.classList.contains('ant-select-item-option'),
    );
    expect(offered).toHaveLength(1);
    expect(
      screen
        .queryAllByTitle(shared.refLabel('6101', 'Beban Gaji'))
        .filter((element) => element.classList.contains('ant-select-item-option')),
    ).toHaveLength(0);
    await user.keyboard('{Escape}');

    await user.clear(screen.getByLabelText(text.descriptionLabel));
    await user.type(screen.getByLabelText(text.descriptionLabel), 'Gaji Desember (revisi)');
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(cycle.changedByOther)).toBeInTheDocument();
    expect(puts).toEqual([
      {
        journal_date: '2026-12-10',
        description: 'Gaji Desember (revisi)',
        version: 3,
        lines: [
          {
            account_id: salaries.id,
            side: 'DEBIT',
            amount: '1500000.5',
            cost_center_id: bpo.id,
            memo: 'BPO',
          },
          { account_id: cash.id, side: 'CREDIT', amount: '1000000' },
        ],
      },
    ]);
  });

  it('tidak membuka form ubah untuk Jurnal Umum yang bukan Draf', async () => {
    server.use(signedInAs(admin), serveOptions, serveJournal(manualJournal.posted()));
    renderApp(`/finance/manual-journals/${journalId}/edit`);

    expect(await screen.findByText(text.notDraft)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: shared.save })).not.toBeInTheDocument();
  });

  it('menautkan kembali ke daftar Jurnal Umum bila form tidak dapat dibuka', async () => {
    server.use(signedInAs(admin), serveOptions, serveJournal(manualJournal.posted()));
    renderApp(`/finance/manual-journals/${journalId}/edit`);

    expect(await screen.findByRole('link', { name: cycle.backToList })).toHaveAttribute(
      'href',
      '/finance/manual-journals',
    );
  });

  it('menolak rute buat dan ubah bagi User tanpa manual_journal.create', async () => {
    server.use(signedInAs(manualJournalReader), serveOptions);
    renderApp('/finance/manual-journals/new');

    expect(await screen.findByText(messages.forbidden.description)).toBeInTheDocument();
  });
});

describe('Detail Jurnal Umum', () => {
  it('menampilkan header, baris, dan totalnya', async () => {
    server.use(signedInAs(admin), serveJournal(journal()));
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0007') });

    expect(screen.getByText(text.currencyValue('IDR', '1'))).toBeInTheDocument();
    expect(screen.getByText(messages.documentStatus.DRAFT, statusLabel)).toBeInTheDocument();
    const salaryRow = screen.getByText(shared.refLabel('6101', 'Beban Gaji')).closest('tr');
    if (salaryRow === null) {
      throw new Error('no salary line');
    }
    // The memo reads like the Pusat Biaya's code, which stands with its name in one line.
    expect(within(salaryRow).getByText('BPO')).toBeInTheDocument();
    expect(within(salaryRow).getByText('BPO — Business Process')).toBeInTheDocument();
    expect(within(salaryRow).getAllByText(amountText('1.500.000,50'))).toHaveLength(1);
    // Kas credits 1.000.000 on its line, which is also the total.
    expect(screen.getByRole('status', { name: text.totalDebitLabel })).toHaveTextContent(
      '1.500.000,50',
    );
    expect(screen.getByRole('status', { name: text.totalCreditLabel })).toHaveTextContent(
      '1.000.000,00',
    );
    expect(screen.getByText(shared.refLabel('1101', 'Kas')).closest('tr')).toHaveTextContent(
      '1.000.000,00',
    );
  });

  it('menghapus draf dengan version-nya lalu kembali ke daftar', async () => {
    const deletes: string[] = [];
    server.use(
      signedInAs(admin),
      serveJournal(journal()),
      serveEmptyList,
      http.delete('/api/v1/manual-journals/{manualJournalId}', ({ request, params, response }) => {
        deletes.push(`${params.manualJournalId}?${new URL(request.url).searchParams.toString()}`);
        return response(204).empty();
      }),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0007') });

    await user.click(screen.getByRole('button', { name: cycle.delete }));
    await user.click(await screen.findByRole('button', { name: cycle.confirmDelete }));

    await screen.findByRole('heading', { name: text.title });
    expect(deletes).toEqual([`${journalId}?version=3`]);
  });

  it('menyembunyikan ubah, hapus, dan ajukan dari pembaca', async () => {
    server.use(signedInAs(manualJournalReader), serveJournal(journal()));
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0007') });
    expect(screen.queryByRole('link', { name: cycle.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.delete })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
  });

  it('mengajukan draf dengan version-nya lalu menampilkan pengajunya', async () => {
    let current = journal();
    const submits: unknown[] = [];
    server.use(
      signedInAs(manualJournalSubmitter),
      http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
        response(200).json(current),
      ),
      http.post(
        '/api/v1/manual-journals/{manualJournalId}/submit',
        async ({ request, response }) => {
          submits.push(await request.json());
          current = submitted(manualJournalSubmitter);
          return response(200).json(current);
        },
      ),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0007') });
    expect(screen.queryByRole('button', { name: cycle.returnToDraft })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: cycle.submit }));

    expect(
      await screen.findByText(messages.documentStatus.SUBMITTED, statusLabel),
    ).toBeInTheDocument();
    expect(submits).toEqual([{ version: 3 }]);
    expect(trailStep(cycle.submittedLabel)).toHaveTextContent('Akuntan JSM');
    // A submitted journal is no longer edited; its submitter may still take it back.
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: cycle.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.delete })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: cycle.returnToDraft })).toBeInTheDocument();
  });

  it('menyebut setiap aturan Posting Engine yang dilanggar beserta barisnya', async () => {
    server.use(
      signedInAs(admin),
      serveJournal(journal()),
      http.post('/api/v1/manual-journals/{manualJournalId}/submit', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'journal_date',
              code: 'FISCAL_PERIOD_CLOSED',
              message: 'tanggal 2026-12-10 tidak berada di Periode Fiskal yang terbuka',
            },
            {
              field: 'lines.1.account_id',
              code: 'ACCOUNT_NOT_POSTABLE',
              message: 'Akun 1101 nonaktif',
            },
            {
              field: 'lines',
              code: 'JOURNAL_UNBALANCED',
              message: 'total Debit tidak sama dengan total Kredit',
            },
          ]),
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0007') });

    await user.click(screen.getByRole('button', { name: cycle.submit }));

    expect(await screen.findByText(cycle.submitRejected)).toBeInTheDocument();
    expect(
      screen.getByText('Tanggal 2026-12-10 tidak berada di Periode Fiskal yang terbuka'),
    ).toBeInTheDocument();
    expect(screen.getByText(cycle.lineError(2, 'Akun 1101 nonaktif'))).toBeInTheDocument();
    expect(screen.getByText('Total Debit tidak sama dengan total Kredit')).toBeInTheDocument();
    expect(screen.getByText(messages.documentStatus.DRAFT, statusLabel)).toBeInTheDocument();
  });

  it('mengembalikan Jurnal Umum yang diajukan ke Draf bagi pemeriksa', async () => {
    let current = submitted(manualJournalSubmitter);
    const returns: unknown[] = [];
    server.use(
      signedInAs(manualJournalReviewer),
      http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
        response(200).json(current),
      ),
      http.post(
        '/api/v1/manual-journals/{manualJournalId}/return-to-draft',
        async ({ request, response }) => {
          returns.push(await request.json());
          current = journal({ version: 5 });
          return response(200).json(current);
        },
      ),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByText(messages.documentStatus.SUBMITTED, statusLabel);

    await user.click(screen.getByRole('button', { name: cycle.returnToDraft }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByLabelText(messages.returnForm.reasonLabel), 'Akun beban keliru');
    await user.click(dialog.getByRole('button', { name: cycle.returnToDraft }));

    expect(await screen.findByText(messages.documentStatus.DRAFT, statusLabel)).toBeInTheDocument();
    expect(returns).toEqual([{ version: 4, reason: 'Akun beban keliru' }]);
    // Reviewing is not submitting: the reviewer cannot submit the draft again.
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.returnToDraft })).not.toBeInTheDocument();
  });

  it('tidak menawarkan kembalikan ke Draf kepada pembaca', async () => {
    server.use(signedInAs(manualJournalReader), serveJournal(submitted(manualJournalSubmitter)));
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByText(messages.documentStatus.SUBMITTED, statusLabel);

    expect(screen.queryByRole('button', { name: cycle.returnToDraft })).not.toBeInTheDocument();
  });

  it('mem-posting Jurnal Umum yang diajukan dengan version-nya lalu menampilkan nomor dan Entri Jurnalnya', async () => {
    let current = submitted(manualJournalSubmitter);
    const posts: unknown[] = [];
    server.use(
      // An Akun links to the Buku Besar only for one who may open it.
      signedInAs({
        ...manualJournalReviewer,
        permissions: [...manualJournalReviewer.permissions, 'journal_entry.read'],
      }),
      http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
        response(200).json(current),
      ),
      http.post('/api/v1/manual-journals/{manualJournalId}/post', async ({ request, response }) => {
        posts.push(await request.json());
        current = posted();
        return response(200).json(current);
      }),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByText(messages.documentStatus.SUBMITTED, statusLabel);
    expect(
      screen.queryByRole('heading', { name: cycle.journalEntryTitle }),
    ).not.toBeInTheDocument();

    await confirmPosting(user);

    expect(
      await screen.findByRole('heading', { name: cycle.detailTitle('JV/2026/12/0001') }),
    ).toBeInTheDocument();
    expect(posts).toEqual([{ version: 4 }]);
    expect(screen.getByText(messages.documentStatus.POSTED, statusLabel)).toBeInTheDocument();
    expect(trailStep(cycle.postedLabel)).toHaveTextContent('Pemeriksa JSM');
    const entry = screen.getByRole('region', { name: cycle.journalEntryTitle });
    await user.click(within(entry).getByRole('button', { name: messages.journalEntry.showLines }));
    const salaryRow = within(entry).getByText(shared.refLabel('6101', 'Beban Gaji')).closest('tr');
    const cashRow = within(entry).getByText(shared.refLabel('1101', 'Kas')).closest('tr');
    if (salaryRow === null || cashRow === null) {
      throw new Error('no journal entry lines');
    }
    // The Pusat Biaya as its code, with its name read out beside it.
    // The memo reads like that code.
    expect(within(salaryRow).getAllByText('BPO')).toHaveLength(2);
    expect(within(salaryRow).getByText('Business Process')).toBeInTheDocument();
    expect(within(salaryRow).getByText(amountText('1.500.000,50'))).toBeInTheDocument();
    expect(within(cashRow).getByText(amountText('1.500.000,50'))).toBeInTheDocument();
    // Each Account opens its General Ledger on the entry's date.
    const ledger = new URL(
      within(salaryRow)
        .getByRole('link', { name: shared.refLabel('6101', 'Beban Gaji') })
        .getAttribute('href') ?? '',
      'http://localhost',
    );
    expect(ledger.pathname).toBe('/finance/general-ledger');
    expect(ledger.searchParams.get('account_id')).toBe(salaries.id);
    expect(ledger.searchParams.get('date_from')).toBe('2026-12-10');
    expect(ledger.searchParams.get('date_to')).toBe('2026-12-10');
    // A posted journal is final: nothing more to do to it here.
    expect(screen.queryByRole('button', { name: cycle.post })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.returnToDraft })).not.toBeInTheDocument();
  });

  it('hanya menawarkan Posting kepada pemegang manual_journal.post untuk Jurnal Umum yang diajukan', async () => {
    server.use(signedInAs(manualJournalSubmitter), serveJournal(submitted(manualJournalSubmitter)));
    const { unmount } = renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByText(messages.documentStatus.SUBMITTED, statusLabel);
    expect(screen.queryByRole('button', { name: cycle.post })).not.toBeInTheDocument();
    unmount();

    server.use(signedInAs(manualJournalReviewer), serveJournal(journal()));
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0007') });
    expect(screen.queryByRole('button', { name: cycle.post })).not.toBeInTheDocument();
  });

  it('menyebut aturan yang dilanggar saat posting dan membiarkan Jurnal Umum tetap diajukan', async () => {
    server.use(
      signedInAs(manualJournalReviewer),
      serveJournal(submitted(manualJournalSubmitter)),
      http.post('/api/v1/manual-journals/{manualJournalId}/post', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'journal_date',
              code: 'FISCAL_PERIOD_CLOSED',
              message: 'tanggal 2026-12-10 tidak berada di Periode Fiskal yang terbuka',
            },
            {
              field: 'lines.0.account_id',
              code: 'ACCOUNT_NOT_POSTABLE',
              message: 'Akun 6101 nonaktif',
            },
          ]),
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByText(messages.documentStatus.SUBMITTED, statusLabel);

    await confirmPosting(user);

    expect(await screen.findByText(cycle.postRejected)).toBeInTheDocument();
    expect(
      screen.getByText('Tanggal 2026-12-10 tidak berada di Periode Fiskal yang terbuka'),
    ).toBeInTheDocument();
    expect(screen.getByText(cycle.lineError(1, 'Akun 6101 nonaktif'))).toBeInTheDocument();
    expect(screen.getByText(messages.documentStatus.SUBMITTED, statusLabel)).toBeInTheDocument();
  });

  it('tidak menawarkan ubah atau hapus untuk Jurnal Umum yang sudah diposting', async () => {
    server.use(signedInAs(admin), serveJournal(posted()));
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('JV/2026/12/0001') });

    expect(screen.queryByRole('link', { name: cycle.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.delete })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.returnToDraft })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.post })).not.toBeInTheDocument();
  });

  it('memberi tahu bila Jurnal Umum tidak ditemukan', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/manual-journals/{manualJournalId}', ({ response }) =>
        response(404).json({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          code: 'NOT_FOUND',
        }),
      ),
    );
    renderApp(`/finance/manual-journals/${journalId}`);

    expect(await screen.findByText(cycle.notFound)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: cycle.backToList })).toHaveAttribute(
      'href',
      '/finance/manual-journals',
    );
  });
});

describe('Simpan & ajukan Jurnal Umum tanpa baris', () => {
  it('tidak mengirim apa pun, dan menandai Akun baris 1 dari dua baris yang tetap ada', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/manual-journals', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(journal());
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('button', { name: shared.save });
    await user.type(screen.getByLabelText(text.descriptionLabel), 'Koreksi');

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    const account = screen.getByRole('combobox', { name: shared.inLine(text.accountLabel, 1) });
    await waitFor(() => {
      expect(account).toHaveFocus();
    });
    expect(account).toHaveAccessibleDescription(text.accountRequired);
    expect(screen.getByRole('button', { name: shared.removeLine(2) })).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it('mencabut tanda baris 1 begitu dua baris lain terisi, karena baris 1 tidak ikut disimpan', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('button', { name: shared.save });
    // Added before the save: adding a line afterwards would clear the mark by itself.
    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));
    const account = screen.getByRole('combobox', { name: shared.inLine(text.accountLabel, 1) });
    await waitFor(() => {
      expect(account).toHaveAttribute('aria-invalid', 'true');
    });

    // One line filled in elsewhere is not yet a journal: line 1 is still needed.
    await user.type(field(text.amountLabel, 2), '5');
    expect(account).toHaveAttribute('aria-invalid', 'true');

    await user.type(field(text.amountLabel, 3), '5');

    await waitFor(() => {
      expect(account).not.toHaveAttribute('aria-invalid', 'true');
    });
    expect(screen.queryByText(shared.errorOnLine(1, text.accountRequired))).not.toBeInTheDocument();
  });
});

describe('Simpan & ajukan Jurnal Umum satu baris', () => {
  it('tidak mengirim apa pun, dan menandai Akun baris 2 karena jurnal butuh dua baris', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/manual-journals', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(journal());
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('button', { name: shared.save });
    await user.type(screen.getByLabelText(text.descriptionLabel), 'Koreksi');
    await choose(user, shared.inLine(text.accountLabel, 1), shared.refLabel(cash.code, cash.name));
    await user.type(field(text.amountLabel, 1), '5');

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    const account = screen.getByRole('combobox', { name: shared.inLine(text.accountLabel, 2) });
    await waitFor(() => {
      expect(account).toHaveFocus();
    });
    expect(account).toHaveAccessibleDescription(text.accountRequired);
    expect(sent).toEqual([]);
  });
});

describe('Simpan & ajukan Jurnal Umum yang baris keduanya sudah dicabut', () => {
  it('menaruh baris 2 kembali dan menandainya, tanpa mengirim apa pun', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('button', { name: shared.save });
    await user.type(field(text.amountLabel, 1), '5');
    await user.click(screen.getByRole('button', { name: shared.removeLine(2) }));

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    const account = await screen.findByRole('combobox', {
      name: shared.inLine(text.accountLabel, 2),
    });
    await waitFor(() => {
      expect(account).toHaveAttribute('aria-invalid', 'true');
    });
  });
});

describe('Tanda Perlu dibalik bulan berikutnya', () => {
  const box = () => screen.getByRole('checkbox', { name: text.reverseNextMonthLabel });

  it('mati di jurnal baru, dan tersimpan bersama jurnalnya', async () => {
    const bodies: ManualJournalInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/manual-journals', async ({ request, response }) => {
        bodies.push(await request.json());
        server.use(serveJournal(journal({ reverse_next_month: true })));
        return response(201).json(journal({ reverse_next_month: true }));
      }),
    );
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('button', { name: shared.save });
    expect(box()).not.toBeChecked();

    await user.click(box());
    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies[0]?.reverse_next_month).toBe(true);
  });

  it('terbuka lagi tercentang saat Draf diubah', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveJournal(journal({ reverse_next_month: true })),
    );
    renderApp(`/finance/manual-journals/${journalId}/edit`);

    await screen.findByRole('button', { name: shared.save });

    expect(box()).toBeChecked();
  });

  it('tidak tampil di Draf pembalikan', async () => {
    const reverses = {
      id: '0190f1d2-0000-7000-8000-00000000a009',
      draft_code: 'DRAFT-0001',
      number: 'JV/2026/11/0001',
      journal_date: '2026-11-30',
      status: 'POSTED' as const,
    };
    server.use(signedInAs(admin), serveOptions, serveJournal(journal({ reverses })));
    renderApp(`/finance/manual-journals/${journalId}/edit`);

    await screen.findByRole('button', { name: shared.save });

    expect(
      screen.queryByRole('checkbox', { name: text.reverseNextMonthLabel }),
    ).not.toBeInTheDocument();
  });
});
