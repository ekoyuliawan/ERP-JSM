import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type {
  ErrorCode,
  ManualJournal,
  ManualJournalFormOptions,
  ManualJournalInput,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import {
  admin,
  manualJournalReader,
  manualJournalReviewer,
  manualJournalSubmitter,
  signedInAs,
} from '../test/auth';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.manualJournals;
const idr = { code: 'IDR', minor_unit: 2 };

const cash = { id: '0190f1d2-0000-7000-8000-0000000a1101', code: '1101', name: 'Kas' };
const revenue = {
  id: '0190f1d2-0000-7000-8000-0000000a4101',
  code: '4101',
  name: 'Pendapatan Jasa',
};
const salaries = { id: '0190f1d2-0000-7000-8000-0000000a6101', code: '6101', name: 'Beban Gaji' };
const bpo = { id: '0190f1d2-0000-7000-8000-00000000c001', code: 'BPO', name: 'Business Process' };

const formOptions: ManualJournalFormOptions = {
  currency: idr,
  accounts: [cash, revenue],
  cost_centers: [bpo],
};

const journalId = '0190f1d2-0000-7000-8000-00000000a001';

function journal(fields: Partial<ManualJournal> = {}): ManualJournal {
  return {
    id: journalId,
    draft_code: 'DRAFT-0007',
    journal_date: '2026-12-10',
    description: 'Gaji Desember',
    status: 'DRAFT',
    currency: idr,
    exchange_rate: '1',
    total_debit: '1500000.5',
    total_credit: '1000000',
    lines: [
      { account: salaries, side: 'DEBIT', amount: '1500000.5', cost_center: bpo, memo: 'BPO' },
      { account: cash, side: 'CREDIT', amount: '1000000' },
    ],
    version: 3,
    trail: {
      created_at: '2026-12-10T02:00:00Z',
      created_by: { id: admin.id, email: admin.email },
      updated_at: '2026-12-10T03:00:00Z',
      updated_by: { id: admin.id, email: admin.email },
    },
    ...fields,
  };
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
  response(200).json({ items: [], total: 0 }),
);

function field(label: string, line: number): HTMLElement {
  return screen.getByRole('textbox', { name: text.inLine(label, line) });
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

function submitted(by: { id: string; email: string }, fields: Partial<ManualJournal> = {}) {
  return journal({
    status: 'SUBMITTED',
    version: 4,
    trail: {
      ...journal().trail,
      submitted_at: '2026-12-11T01:00:00Z',
      submitted_by: { id: by.id, email: by.email },
    },
    ...fields,
  });
}

/** The journal posted by the reviewer: numbered, with the Journal Entry it wrote. */
function posted(): ManualJournal {
  const before = submitted(manualJournalSubmitter);
  return submitted(manualJournalSubmitter, {
    status: 'POSTED',
    number: 'JV/2026/12/0001',
    version: 5,
    total_credit: '1500000.5',
    lines: [
      { account: salaries, side: 'DEBIT', amount: '1500000.5', cost_center: bpo, memo: 'BPO' },
      { account: cash, side: 'CREDIT', amount: '1500000.5' },
    ],
    trail: {
      ...before.trail,
      posted_at: '2026-12-11T02:00:00Z',
      posted_by: { id: manualJournalReviewer.id, email: manualJournalReviewer.email },
      journal_entry: {
        id: '0190f1d2-0000-7000-8000-00000000e001',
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
            cost_center: bpo,
            memo: 'BPO',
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
      },
    },
  });
}

/**
 * A button that may have been busy before. Under jsdom AntD never finishes hiding its loading
 * icon (labelled "loading"), so such a button is found by how its name ends.
 */
function settledButton(name: string): Promise<HTMLElement> {
  return screen.findByRole('button', { name: (accessible) => accessible.endsWith(name) });
}

/** The status shown as a tag, apart from the same word labelling when it was submitted. */
const statusTag = { selector: '.ant-tag' };

function total(label: string): string | null {
  return screen.getByLabelText(label).textContent;
}

describe('Form Jurnal Umum', () => {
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

    const date = screen.getByLabelText(text.dateLabel);
    await user.clear(date);
    await user.type(date, '2026-12-10');
    await user.type(screen.getByLabelText(text.descriptionLabel), 'Gaji Desember');

    await choose(user, text.inLine(text.accountLabel, 1), text.refLabel('4101', 'Pendapatan Jasa'));
    await user.type(field(text.amountLabel, 1), '1500000,5');
    await choose(
      user,
      text.inLine(text.costCenterLabel, 1),
      text.refLabel('BPO', 'Business Process'),
    );
    await choose(user, text.inLine(text.accountLabel, 2), text.refLabel('1101', 'Kas'));
    await user.type(field(text.amountLabel, 2), '1.000.000');
    await user.tab();

    // Typed amounts are shown back the id-ID way.
    expect(field(text.amountLabel, 1)).toHaveValue('1.500.000,50');
    expect(total(text.totalDebitLabel)).toBe('1.500.000,50');
    expect(total(text.totalCreditLabel)).toBe('1.000.000,00');
    expect(total(text.differenceLabel)).toBe('500.000,50');
    expect(screen.getByText(text.heavier(text.side.DEBIT))).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: text.save }));

    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0007') });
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

    await user.type(field(text.amountLabel, 1), '0,1');
    await user.type(field(text.amountLabel, 2), '0,35');
    await user.tab();

    // The difference says which side is heavier.
    expect(total(text.differenceLabel)).toBe('0,25');
    expect(screen.getByText(text.heavier(text.side.CREDIT))).toBeInTheDocument();

    await user.clear(field(text.amountLabel, 2));
    await user.type(field(text.amountLabel, 2), '0,1');
    await user.tab();

    expect(total(text.differenceLabel)).toBe('0,00');
    expect(screen.getByText(text.balanced)).toBeInTheDocument();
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

    await user.type(screen.getByLabelText(text.descriptionLabel), 'Koreksi');
    await user.type(field(text.amountLabel, 1), '10,505');
    await user.type(field(text.amountLabel, 2), '0');
    await user.click(screen.getByRole('button', { name: text.save }));

    await waitFor(() => {
      expect(field(text.amountLabel, 1)).toHaveAccessibleDescription(text.amountDecimals(2, 'IDR'));
    });
    expect(field(text.amountLabel, 2)).toHaveAccessibleDescription(text.amountPositive);
    expect(
      screen.getByRole('combobox', { name: text.inLine(text.accountLabel, 1) }),
    ).toHaveAccessibleDescription(text.accountRequired);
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

    await user.type(screen.getByLabelText(text.descriptionLabel), 'Koreksi');
    await choose(user, text.inLine(text.accountLabel, 1), text.refLabel('1101', 'Kas'));
    await choose(user, text.inLine(text.accountLabel, 2), text.refLabel('4101', 'Pendapatan Jasa'));
    await user.type(field(text.amountLabel, 1), '5');
    await user.type(field(text.amountLabel, 2), '5');
    await user.click(screen.getByRole('button', { name: text.save }));

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', { name: text.inLine(text.accountLabel, 2) }),
      ).toHaveAccessibleDescription('Akun tidak ditemukan');
    });
    expect(field(text.memoLabel, 1)).toHaveAccessibleDescription('paling banyak 500 karakter');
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

    await user.type(screen.getByLabelText(text.descriptionLabel), 'Koreksi');
    await choose(user, text.inLine(text.accountLabel, 1), text.refLabel('1101', 'Kas'));
    await choose(user, text.inLine(text.accountLabel, 2), text.refLabel('4101', 'Pendapatan Jasa'));
    await user.type(field(text.amountLabel, 1), '5');
    await user.type(field(text.amountLabel, 2), '4');
    await user.click(screen.getByRole('button', { name: text.saveAndSubmit }));

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', { name: text.inLine(text.costCenterLabel, 1) }),
      ).toHaveAccessibleDescription('Akun 1101 mewajibkan Pusat Biaya');
    });
    expect(screen.getByText('total Debit tidak sama dengan total Kredit')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: text.newTitle })).toBeInTheDocument();

    // The draft is saved already, so trying again updates it instead of creating another.
    await user.click(await settledButton(text.saveAndSubmit));
    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0007') });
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

    await user.type(screen.getByLabelText(text.descriptionLabel), 'Pelunasan');
    await choose(user, text.inLine(text.accountLabel, 1), text.refLabel('1101', 'Kas'));
    await choose(user, text.inLine(text.accountLabel, 2), text.refLabel('4101', 'Pendapatan Jasa'));
    await user.type(field(text.amountLabel, 1), '5');
    await user.type(field(text.amountLabel, 2), '5');
    await user.click(screen.getByRole('button', { name: text.saveAndSubmit }));

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', { name: text.inLine(text.accountLabel, 2) }),
      ).toHaveAccessibleDescription(
        'Akun 4101 adalah akun kontrol Piutang Usaha; hanya Faktur Penjualan yang dapat mempostingnya',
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

    expect(screen.getByRole('button', { name: text.save })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.saveAndSubmit })).not.toBeInTheDocument();
  });

  it('menambah dan menghapus baris', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/finance/manual-journals/new');
    await screen.findByRole('heading', { name: text.newTitle });

    await user.click(screen.getByRole('button', { name: text.addLine }));
    await user.type(field(text.amountLabel, 3), '7');
    await user.click(screen.getByRole('button', { name: text.removeLine(1) }));

    expect(screen.queryByRole('textbox', { name: text.inLine(text.amountLabel, 3) })).toBeNull();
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

    // The draft's own lines show, including an account no longer offered (6101).
    expect(screen.getByLabelText(text.descriptionLabel)).toHaveValue('Gaji Desember');
    expect(field(text.amountLabel, 1)).toHaveValue('1.500.000,50');
    expect(screen.getByTitle(text.refLabel('6101', 'Beban Gaji'))).toBeInTheDocument();
    expect(field(text.memoLabel, 1)).toHaveValue('BPO');
    // That account stays on its own line only: no other line may pick it.
    await user.click(screen.getByRole('combobox', { name: text.inLine(text.accountLabel, 2) }));
    const offered = (await screen.findAllByTitle(text.refLabel('1101', 'Kas'))).filter((element) =>
      element.classList.contains('ant-select-item-option'),
    );
    expect(offered).toHaveLength(1);
    expect(
      screen
        .queryAllByTitle(text.refLabel('6101', 'Beban Gaji'))
        .filter((element) => element.classList.contains('ant-select-item-option')),
    ).toHaveLength(0);
    await user.keyboard('{Escape}');

    await user.clear(screen.getByLabelText(text.descriptionLabel));
    await user.type(screen.getByLabelText(text.descriptionLabel), 'Gaji Desember (revisi)');
    await user.click(screen.getByRole('button', { name: text.save }));

    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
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
    server.use(
      signedInAs(admin),
      serveOptions,
      serveJournal(journal({ status: 'POSTED', number: 'JU/2026/12/0001' })),
    );
    renderApp(`/finance/manual-journals/${journalId}/edit`);

    expect(await screen.findByText(text.notDraft)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.save })).not.toBeInTheDocument();
  });

  it('menautkan kembali ke daftar Jurnal Umum bila form tidak dapat dibuka', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveJournal(journal({ status: 'POSTED', number: 'JU/2026/12/0001' })),
    );
    renderApp(`/finance/manual-journals/${journalId}/edit`);

    expect(await screen.findByRole('link', { name: text.backToList })).toHaveAttribute(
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
    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0007') });

    expect(screen.getByText(text.currencyValue('IDR', '1'))).toBeInTheDocument();
    expect(screen.getByText(text.status.DRAFT, statusTag)).toBeInTheDocument();
    const salaryRow = screen.getByText(text.refLabel('6101', 'Beban Gaji')).closest('tr');
    if (salaryRow === null) {
      throw new Error('no salary line');
    }
    expect(
      within(salaryRow).getByText(text.refLabel('BPO', 'Business Process')),
    ).toBeInTheDocument();
    expect(within(salaryRow).getAllByText('1.500.000,50')).toHaveLength(1);
    expect(screen.getAllByText('1.000.000,00')).toHaveLength(2);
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
    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0007') });

    await user.click(screen.getByRole('button', { name: text.delete }));
    await user.click(await screen.findByRole('button', { name: text.confirmDelete }));

    await screen.findByRole('heading', { name: text.title });
    expect(deletes).toEqual([`${journalId}?version=3`]);
  });

  it('menyembunyikan ubah, hapus, dan ajukan dari pembaca', async () => {
    server.use(signedInAs(manualJournalReader), serveJournal(journal()));
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0007') });
    expect(screen.queryByRole('link', { name: text.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.delete })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.submit })).not.toBeInTheDocument();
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
    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0007') });
    expect(screen.queryByRole('button', { name: text.returnToDraft })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.status.SUBMITTED, statusTag)).toBeInTheDocument();
    expect(submits).toEqual([{ version: 3 }]);
    expect(screen.getByText(/oleh akuntan@jsm\.co\.id/)).toBeInTheDocument();
    // A submitted journal is no longer edited; its submitter may still take it back.
    expect(screen.queryByRole('button', { name: text.submit })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: text.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.delete })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: text.returnToDraft })).toBeInTheDocument();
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
    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0007') });

    await user.click(screen.getByRole('button', { name: text.submit }));

    expect(await screen.findByText(text.submitRejected)).toBeInTheDocument();
    expect(
      screen.getByText('tanggal 2026-12-10 tidak berada di Periode Fiskal yang terbuka'),
    ).toBeInTheDocument();
    expect(screen.getByText(text.lineError(2, 'Akun 1101 nonaktif'))).toBeInTheDocument();
    expect(screen.getByText('total Debit tidak sama dengan total Kredit')).toBeInTheDocument();
    expect(screen.getByText(text.status.DRAFT, statusTag)).toBeInTheDocument();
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
    await screen.findByText(text.status.SUBMITTED, statusTag);

    await user.click(screen.getByRole('button', { name: text.returnToDraft }));

    expect(await screen.findByText(text.status.DRAFT, statusTag)).toBeInTheDocument();
    expect(returns).toEqual([{ version: 4 }]);
    // Reviewing is not submitting: the reviewer cannot submit the draft again.
    expect(screen.queryByRole('button', { name: text.submit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.returnToDraft })).not.toBeInTheDocument();
  });

  it('tidak menawarkan kembalikan ke Draf kepada pembaca', async () => {
    server.use(signedInAs(manualJournalReader), serveJournal(submitted(manualJournalSubmitter)));
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByText(text.status.SUBMITTED, statusTag);

    expect(screen.queryByRole('button', { name: text.returnToDraft })).not.toBeInTheDocument();
  });

  it('melaporkan konflik bila Jurnal Umum sudah berubah sebelum dikembalikan', async () => {
    server.use(
      signedInAs(admin),
      serveJournal(submitted(admin)),
      http.post('/api/v1/manual-journals/{manualJournalId}/return-to-draft', ({ response }) =>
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
    await screen.findByText(text.status.SUBMITTED, statusTag);

    await user.click(screen.getByRole('button', { name: text.returnToDraft }));

    expect(await screen.findByText(text.conflict)).toBeInTheDocument();
  });

  it('mem-posting Jurnal Umum yang diajukan dengan version-nya lalu menampilkan nomor dan Entri Jurnalnya', async () => {
    let current = submitted(manualJournalSubmitter);
    const posts: unknown[] = [];
    server.use(
      signedInAs(manualJournalReviewer),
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
    await screen.findByText(text.status.SUBMITTED, statusTag);
    expect(screen.queryByRole('heading', { name: text.journalEntryTitle })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: text.post }));

    expect(
      await screen.findByRole('heading', { name: text.detailTitle('JV/2026/12/0001') }),
    ).toBeInTheDocument();
    expect(posts).toEqual([{ version: 4 }]);
    expect(screen.getByText(text.status.POSTED, statusTag)).toBeInTheDocument();
    expect(screen.getByText(/oleh pemeriksa@jsm\.co\.id/)).toBeInTheDocument();
    const entry = screen.getByRole('region', { name: text.journalEntryTitle });
    const salaryRow = within(entry).getByText(text.refLabel('6101', 'Beban Gaji')).closest('tr');
    const cashRow = within(entry).getByText(text.refLabel('1101', 'Kas')).closest('tr');
    if (salaryRow === null || cashRow === null) {
      throw new Error('no journal entry lines');
    }
    expect(
      within(salaryRow).getByText(text.refLabel('BPO', 'Business Process')),
    ).toBeInTheDocument();
    expect(within(salaryRow).getByText('1.500.000,50')).toBeInTheDocument();
    expect(within(cashRow).getByText('1.500.000,50')).toBeInTheDocument();
    // Each Account opens its General Ledger on the entry's date.
    const ledger = new URL(
      within(salaryRow)
        .getByRole('link', { name: text.refLabel('6101', 'Beban Gaji') })
        .getAttribute('href') ?? '',
      'http://localhost',
    );
    expect(ledger.pathname).toBe('/finance/general-ledger');
    expect(ledger.searchParams.get('account_id')).toBe(salaries.id);
    expect(ledger.searchParams.get('date_from')).toBe('2026-12-10');
    expect(ledger.searchParams.get('date_to')).toBe('2026-12-10');
    // A posted journal is final: nothing more to do to it here.
    expect(screen.queryByRole('button', { name: text.post })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.returnToDraft })).not.toBeInTheDocument();
  });

  it('hanya menawarkan Posting kepada pemegang manual_journal.post untuk Jurnal Umum yang diajukan', async () => {
    server.use(signedInAs(manualJournalSubmitter), serveJournal(submitted(manualJournalSubmitter)));
    const { unmount } = renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByText(text.status.SUBMITTED, statusTag);
    expect(screen.queryByRole('button', { name: text.post })).not.toBeInTheDocument();
    unmount();

    server.use(signedInAs(manualJournalReviewer), serveJournal(journal()));
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0007') });
    expect(screen.queryByRole('button', { name: text.post })).not.toBeInTheDocument();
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
    await screen.findByText(text.status.SUBMITTED, statusTag);

    await user.click(screen.getByRole('button', { name: text.post }));

    expect(await screen.findByText(text.postRejected)).toBeInTheDocument();
    expect(
      screen.getByText('tanggal 2026-12-10 tidak berada di Periode Fiskal yang terbuka'),
    ).toBeInTheDocument();
    expect(screen.getByText(text.lineError(1, 'Akun 6101 nonaktif'))).toBeInTheDocument();
    expect(screen.getByText(text.status.SUBMITTED, statusTag)).toBeInTheDocument();
  });

  it('tidak menawarkan ubah atau hapus untuk Jurnal Umum yang sudah diposting', async () => {
    server.use(signedInAs(admin), serveJournal(posted()));
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByRole('heading', { name: text.detailTitle('JV/2026/12/0001') });

    expect(screen.queryByRole('link', { name: text.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.delete })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.submit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.returnToDraft })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.post })).not.toBeInTheDocument();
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

    expect(await screen.findByText(text.notFound)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: text.backToList })).toHaveAttribute(
      'href',
      '/finance/manual-journals',
    );
  });
});
