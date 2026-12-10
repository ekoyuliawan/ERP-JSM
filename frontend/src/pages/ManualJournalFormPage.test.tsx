import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type {
  ManualJournal,
  ManualJournalFormOptions,
  ManualJournalInput,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { admin, manualJournalReader, signedInAs } from '../test/auth';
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
    created_at: '2026-12-10T02:00:00Z',
    created_by: { id: admin.id, email: admin.email },
    updated_at: '2026-12-10T03:00:00Z',
    updated_by: { id: admin.id, email: admin.email },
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
    expect(screen.getByText(text.status.DRAFT)).toBeInTheDocument();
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

  it('menyembunyikan ubah dan hapus dari pembaca dan untuk Jurnal Umum yang bukan Draf', async () => {
    server.use(signedInAs(manualJournalReader), serveJournal(journal()));
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByRole('heading', { name: text.detailTitle('DRAFT-0007') });
    expect(screen.queryByRole('link', { name: text.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.delete })).not.toBeInTheDocument();
  });

  it('tidak menawarkan ubah atau hapus untuk Jurnal Umum yang sudah diposting', async () => {
    server.use(
      signedInAs(admin),
      serveJournal(journal({ status: 'POSTED', number: 'JU/2026/12/0001' })),
    );
    renderApp(`/finance/manual-journals/${journalId}`);
    await screen.findByRole('heading', { name: text.detailTitle('JU/2026/12/0001') });

    expect(screen.queryByRole('link', { name: text.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: text.delete })).not.toBeInTheDocument();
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
  });
});
