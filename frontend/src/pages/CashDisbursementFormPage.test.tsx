import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type {
  CashDisbursement,
  CashMovementFormOptions,
  CashDisbursementInput,
  ErrorCode,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { cashDisbursements, cycleText } from '../lib/sourceDocuments';
import { typeDate } from '../test/date';
import { admin, signedInAs } from '../test/auth';
import { cashDisbursement } from '../test/documents';
import { bcaRef, bpo, cash, idr, kasKecilRef, rent, salaries } from '../test/fixtures';
import { expectOneLineCell } from '../test/lineText';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.cashDisbursements;
const shared = messages.documentForm;
const cycle = cycleText(cashDisbursements);
const formOptions: CashMovementFormOptions = {
  currency: idr,
  cash_accounts: [bcaRef, kasKecilRef],
  accounts: [rent, salaries, cash],
  cost_centers: [bpo],
};

const draftId = cashDisbursement.draft().id;

const serveOptions = http.get('/api/v1/cash-disbursements/form-options', ({ response }) =>
  response(200).json(formOptions),
);

function serveDisbursement(current: CashDisbursement) {
  return http.get('/api/v1/cash-disbursements/{cashDisbursementId}', ({ response }) =>
    response(200).json(current),
  );
}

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

function netTotal(): string | null {
  return screen.getByLabelText(text.netTotalLabel).textContent;
}

describe('Form Kas Keluar', () => {
  it('menaruh baris di kisi berkepala kolom, Total bersih di bilah bawah, dan menandai isian wajib', async () => {
    server.use(signedInAs(admin), serveOptions);
    renderApp('/cash-bank/disbursements/new');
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
      text.descriptionLabel,
    ]);
    const bar = screen.getByRole('group', { name: shared.barLabel });
    expect(within(bar).getByLabelText(text.netTotalLabel)).toHaveTextContent('0,00');
    for (const required of [
      screen.getByRole('combobox', { name: text.cashAccountLabel }),
      screen.getByLabelText(text.dateLabel),
      screen.getByRole('combobox', { name: shared.inLine(text.accountLabel, 1) }),
      screen.getByRole('combobox', { name: shared.inLine(text.sideLabel, 1) }),
      field(text.amountLabel, 1),
    ]) {
      expect(required).toBeRequired();
    }
    expect(field(text.descriptionLabel, 1)).not.toBeRequired();
  });

  it('menjadikan Keterangan baris satu isian yang bisa turun baris', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/cash-bank/disbursements/new');
    await screen.findByRole('button', { name: shared.save });

    await expectOneLineCell(
      user,
      (line) => field(text.descriptionLabel, line),
      () => screen.getByRole('combobox', { name: shared.inLine(text.accountLabel, 2) }),
    );
  });

  it('melewati tombol pengosong Pusat Biaya saat Shift+Tab dari Keterangan', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/cash-bank/disbursements/new');
    await screen.findByRole('button', { name: shared.save });
    const costCenterLabel = shared.inLine(text.costCenterLabel, 1);
    await choose(user, costCenterLabel, shared.refLabel(bpo.code, bpo.name));
    await user.click(field(text.descriptionLabel, 1));

    await user.tab({ shift: true });

    expect(screen.getByRole('combobox', { name: costCenterLabel })).toHaveFocus();
  });

  it('menghitung ulang total bersih setiap baris berubah, dengan baris Kredit sebagai pengurang', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/cash-bank/disbursements/new');
    await screen.findByRole('heading', { name: text.newTitle });
    // The title shows while the form loads; it is in once it can be saved.
    await screen.findByRole('button', { name: shared.save });
    expect(netTotal()).toBe('0,00');

    await choose(user, shared.inLine(text.accountLabel, 1), shared.refLabel('6201', 'Beban Sewa'));
    await user.type(field(text.amountLabel, 1), '1500000,5');
    expect(netTotal()).toBe('1.500.000,50');

    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await choose(user, shared.inLine(text.accountLabel, 2), shared.refLabel('6201', 'Beban Sewa'));
    await user.type(field(text.amountLabel, 2), '500000');
    expect(netTotal()).toBe('2.000.000,50');

    await choose(user, shared.inLine(text.sideLabel, 2), text.side.CREDIT);
    expect(netTotal()).toBe('1.000.000,50');

    await user.click(screen.getByRole('button', { name: shared.removeLine(2) }));
    expect(netTotal()).toBe('1.500.000,50');
  });

  it('menyimpan Draf dengan nominal persis dan sisi tiap baris, lalu membuka detailnya', async () => {
    const bodies: CashDisbursementInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/cash-disbursements', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(cashDisbursement.draft());
      }),
      serveDisbursement(cashDisbursement.draft()),
    );
    const user = userEvent.setup();
    renderApp('/cash-bank/disbursements/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await choose(user, text.cashAccountLabel, shared.refLabel('BCA', 'Bank BCA Operasional'));
    const date = screen.getByLabelText(text.dateLabel);
    await typeDate(user, date, '10/12/2026');
    await user.type(screen.getByLabelText(text.payeeLabel), 'PT Graha Sewa');
    await user.type(screen.getByLabelText(text.referenceLabel), 'CEK-001');
    await choose(user, shared.inLine(text.accountLabel, 1), shared.refLabel('6201', 'Beban Sewa'));
    await user.type(field(text.amountLabel, 1), '1500000,5');
    await choose(
      user,
      shared.inLine(text.costCenterLabel, 1),
      shared.refLabel('BPO', 'Business Process'),
    );
    await user.type(field(text.descriptionLabel, 1), 'Sewa Desember');
    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await choose(user, shared.inLine(text.accountLabel, 2), shared.refLabel('6201', 'Beban Sewa'));
    await choose(user, shared.inLine(text.sideLabel, 2), text.side.CREDIT);
    await user.type(field(text.amountLabel, 2), '500000');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        cash_account_id: bcaRef.id,
        document_date: '2026-12-10',
        payee: 'PT Graha Sewa',
        reference: 'CEK-001',
        lines: [
          {
            account_id: rent.id,
            side: 'DEBIT',
            amount: '1500000.5',
            cost_center_id: bpo.id,
            description: 'Sewa Desember',
          },
          { account_id: rent.id, side: 'CREDIT', amount: '500000' },
        ],
      },
    ]);
  });

  it('tetap menampilkan Rekening Kas/Bank Draf yang sudah nonaktif', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/cash-disbursements/form-options', ({ response }) =>
        response(200).json({ ...formOptions, cash_accounts: [kasKecilRef] }),
      ),
      serveDisbursement(cashDisbursement.draft()),
    );
    renderApp(`/cash-bank/disbursements/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(screen.getByTitle(shared.refLabel('BCA', 'Bank BCA Operasional'))).toBeInTheDocument();
  });

  it('menolak Draf tanpa Rekening Kas/Bank, lalu menyimpan baris yang belum lengkap dan menyebutnya di bilah', async () => {
    const bodies: CashDisbursementInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/cash-disbursements', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(cashDisbursement.draft());
      }),
      serveDisbursement(cashDisbursement.draft()),
    );
    const user = userEvent.setup();
    renderApp('/cash-bank/disbursements/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.cashAccountRequired)).toBeInTheDocument();
    expect(bodies).toEqual([]);

    await choose(user, text.cashAccountLabel, shared.refLabel('BCA', 'Bank BCA Operasional'));
    await typeDate(user, screen.getByLabelText(text.dateLabel), '10/12/2026');
    await user.type(field(text.amountLabel, 1), '750000');
    // A second line with nothing on it, which the Draf does not keep.
    await user.click(screen.getByRole('button', { name: shared.addLine }));

    const bar = screen.getByRole('group', { name: shared.barLabel });
    expect(within(bar).getByText(shared.incompleteLines([1]))).toBeInTheDocument();
    expect(within(bar).getByText(shared.draftStillSaves)).toBeInTheDocument();
    expect(within(bar).getByLabelText(text.provisionalNetTotalLabel)).toHaveTextContent('0,00');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        cash_account_id: bcaRef.id,
        document_date: '2026-12-10',
        lines: [{ side: 'DEBIT', amount: '750000' }],
      },
    ]);
  });

  it('tetap menyebut baris yang belum lengkap selagi bilah menghitung isian yang salah', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/cash-bank/disbursements/new');
    await screen.findByRole('button', { name: shared.save });
    await choose(user, text.cashAccountLabel, shared.refLabel('BCA', 'Bank BCA Operasional'));
    await user.clear(screen.getByLabelText(text.dateLabel));
    await user.type(field(text.amountLabel, 1), '750000');

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    const bar = screen.getByRole('group', { name: shared.barLabel });
    expect(await within(bar).findByRole('alert')).toHaveTextContent(shared.errorCount(1));
    expect(
      within(bar).getByText(shared.lackingToSubmit(shared.incompleteLines([1]))),
    ).toBeInTheDocument();
  });

  it('tidak menyebut form belum lengkap bila yang salah adalah isi sebuah isian', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/cash-bank/disbursements/new');
    await screen.findByRole('button', { name: shared.save });
    await user.type(field(text.amountLabel, 1), 'abc');
    await user.tab();

    const bar = screen.getByRole('group', { name: shared.barLabel });
    expect(await within(bar).findByText(shared.notSubmittable)).toBeInTheDocument();
    expect(within(bar).queryByText(shared.incomplete)).not.toBeInTheDocument();
  });

  it('menampilkan alasan penolakan Posting Engine pada baris yang dituju saat mengajukan', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveDisbursement(cashDisbursement.draft()),
      http.put('/api/v1/cash-disbursements/{cashDisbursementId}', ({ response }) =>
        response(200).json(cashDisbursement.draft({ version: 4 })),
      ),
      http.post('/api/v1/cash-disbursements/{cashDisbursementId}/submit', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'lines.0.account_id',
              code: 'CONTROL_ACCOUNT',
              message: 'Akun 1201 Piutang Usaha adalah Akun kontrol',
            },
          ]),
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/cash-bank/disbursements/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', { name: shared.inLine(text.accountLabel, 1) }),
      ).toHaveAccessibleDescription(
        '6201 — Beban Sewa Akun 1201 Piutang Usaha adalah Akun kontrol',
      );
    });
  });

  // The foot went on saying Siap diajukan under the refusal (#540).
  it('mengatakan Draf tersimpan tetapi belum diajukan, dengan jalan memperbaikinya, sampai diubah', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveDisbursement(cashDisbursement.draft()),
      http.put('/api/v1/cash-disbursements/{cashDisbursementId}', ({ response }) =>
        response(200).json(cashDisbursement.draft({ version: 4 })),
      ),
      http.post('/api/v1/cash-disbursements/{cashDisbursementId}/submit', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'account_mapping',
              code: 'ACCOUNT_MAPPING_MISSING',
              message: 'Akun Selisih Kas belum dipetakan',
            },
          ]),
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/cash-bank/disbursements/${draftId}/edit`);
    const bar = within(await screen.findByRole('group', { name: shared.barLabel }));
    expect(bar.getByText(shared.readyToSubmit)).toBeInTheDocument();

    await user.click(bar.getByRole('button', { name: shared.saveAndSubmit }));

    const refused = shared.submitRefused(cashDisbursement.draft().draft_code);
    expect(await bar.findByText(refused)).toBeInTheDocument();
    expect(bar.queryByText(shared.readyToSubmit)).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: messages.journalPreview.fixes.accountMappings }),
    ).toHaveAttribute('href', '/finance/account-mappings');

    await user.type(screen.getByLabelText(text.payeeLabel), ' Baru');

    expect(bar.queryByText(refused)).not.toBeInTheDocument();
  });

  it('memberi tahu bahwa Draf sudah diubah orang lain, tanpa menimpanya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveDisbursement(cashDisbursement.draft()),
      http.put('/api/v1/cash-disbursements/{cashDisbursementId}', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/cash-bank/disbursements/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    await user.type(screen.getByLabelText(text.payeeLabel), ' Baru');

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(cycle.changedByOther)).toBeInTheDocument();
    expect(screen.getByLabelText(text.payeeLabel)).toHaveValue('PT Graha Sewa Baru');
  });
});

describe('Simpan & ajukan Kas Keluar tanpa baris', () => {
  it('tidak mengirim apa pun, dan memberi satu baris untuk diisi', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/cash-disbursements', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(cashDisbursement.draft());
      }),
    );
    const user = userEvent.setup();
    renderApp('/cash-bank/disbursements/new');
    await screen.findByRole('button', { name: shared.save });
    await user.click(screen.getByRole('button', { name: shared.removeLine(1) }));

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    const first = await screen.findByRole('combobox', {
      name: shared.inLine(text.accountLabel, 1),
    });
    await waitFor(() => {
      expect(first).toHaveAttribute('aria-invalid', 'true');
    });
    expect(sent).toEqual([]);
  });
});
