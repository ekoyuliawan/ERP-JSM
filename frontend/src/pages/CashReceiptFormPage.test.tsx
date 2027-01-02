import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type {
  CashMovementFormOptions,
  CashReceipt,
  CashReceiptInput,
  ErrorCode,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { cashReceipts, cycleText } from '../lib/sourceDocuments';
import { typeDate } from '../test/date';
import { admin, signedInAs } from '../test/auth';
import { cashReceipt } from '../test/documents';
import { bcaRef, bpo, cash, idr, kasKecilRef, revenue, salaries } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.cashReceipts;
const shared = messages.documentForm;
const cycle = cycleText(cashReceipts);
const formOptions: CashMovementFormOptions = {
  currency: idr,
  cash_accounts: [bcaRef, kasKecilRef],
  accounts: [revenue, salaries, cash],
  cost_centers: [bpo],
};

const draftId = cashReceipt.draft().id;

const serveOptions = http.get('/api/v1/cash-receipts/form-options', ({ response }) =>
  response(200).json(formOptions),
);

function serveReceipt(current: CashReceipt) {
  return http.get('/api/v1/cash-receipts/{cashReceiptId}', ({ response }) =>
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

describe('Form Kas Masuk', () => {
  it('menaruh baris di kisi berkepala kolom, Total bersih di bilah bawah, dan menandai isian wajib', async () => {
    server.use(signedInAs(admin), serveOptions);
    renderApp('/cash-bank/receipts/new');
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

  it('menghitung ulang total bersih setiap baris berubah, dengan baris Debit sebagai pengurang', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/cash-bank/receipts/new');
    await screen.findByRole('heading', { name: text.newTitle });
    // The title shows while the form loads; it is in once it can be saved.
    await screen.findByRole('button', { name: shared.save });
    expect(netTotal()).toBe('0,00');

    await choose(
      user,
      shared.inLine(text.accountLabel, 1),
      shared.refLabel('4101', 'Pendapatan Jasa'),
    );
    await user.type(field(text.amountLabel, 1), '250000');
    expect(netTotal()).toBe('250.000,00');

    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await choose(
      user,
      shared.inLine(text.accountLabel, 2),
      shared.refLabel('4101', 'Pendapatan Jasa'),
    );
    await user.type(field(text.amountLabel, 2), '50000');

    await choose(user, shared.inLine(text.sideLabel, 2), text.side.DEBIT);
    expect(netTotal()).toBe('200.000,00');

    await user.click(screen.getByRole('button', { name: shared.removeLine(2) }));
    expect(netTotal()).toBe('250.000,00');
  });

  it('menyimpan Draf dengan nominal persis dan sisi tiap baris, lalu membuka detailnya', async () => {
    const bodies: CashReceiptInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/cash-receipts', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(cashReceipt.draft());
      }),
      serveReceipt(cashReceipt.draft()),
    );
    const user = userEvent.setup();
    renderApp('/cash-bank/receipts/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await choose(user, text.cashAccountLabel, shared.refLabel('BCA', 'Bank BCA Operasional'));
    const date = screen.getByLabelText(text.dateLabel);
    await typeDate(user, date, '10/12/2026');
    await user.type(screen.getByLabelText(text.payerLabel), 'Bank BCA');
    await user.type(screen.getByLabelText(text.referenceLabel), 'REK-001');
    await choose(
      user,
      shared.inLine(text.accountLabel, 1),
      shared.refLabel('4101', 'Pendapatan Jasa'),
    );
    await user.type(field(text.amountLabel, 1), '250000');
    await choose(
      user,
      shared.inLine(text.costCenterLabel, 1),
      shared.refLabel('BPO', 'Business Process'),
    );
    await user.type(field(text.descriptionLabel, 1), 'Jasa giro Desember');
    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await choose(user, shared.inLine(text.accountLabel, 2), shared.refLabel('6101', 'Beban Gaji'));
    await choose(user, shared.inLine(text.sideLabel, 2), text.side.DEBIT);
    await user.type(field(text.amountLabel, 2), '50000');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        cash_account_id: bcaRef.id,
        document_date: '2026-12-10',
        payer: 'Bank BCA',
        reference: 'REK-001',
        lines: [
          {
            account_id: revenue.id,
            side: 'CREDIT',
            amount: '250000',
            cost_center_id: bpo.id,
            description: 'Jasa giro Desember',
          },
          { account_id: salaries.id, side: 'DEBIT', amount: '50000' },
        ],
      },
    ]);
  });

  it('tetap menampilkan Rekening Kas/Bank Draf yang sudah nonaktif', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/cash-receipts/form-options', ({ response }) =>
        response(200).json({ ...formOptions, cash_accounts: [kasKecilRef] }),
      ),
      serveReceipt(cashReceipt.draft()),
    );
    renderApp(`/cash-bank/receipts/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(screen.getByTitle(shared.refLabel('BCA', 'Bank BCA Operasional'))).toBeInTheDocument();
  });

  it('menolak Draf tanpa Rekening Kas/Bank, lalu menyimpan baris yang belum lengkap dan menyebutnya di bilah', async () => {
    const bodies: CashReceiptInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/cash-receipts', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(cashReceipt.draft());
      }),
      serveReceipt(cashReceipt.draft()),
    );
    const user = userEvent.setup();
    renderApp('/cash-bank/receipts/new');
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
        lines: [{ side: 'CREDIT', amount: '750000' }],
      },
    ]);
  });

  it('menampilkan alasan penolakan Posting Engine pada baris yang dituju saat mengajukan', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveReceipt(cashReceipt.draft()),
      http.put('/api/v1/cash-receipts/{cashReceiptId}', ({ response }) =>
        response(200).json(cashReceipt.draft({ version: 4 })),
      ),
      http.post('/api/v1/cash-receipts/{cashReceiptId}/submit', ({ response }) =>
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
    renderApp(`/cash-bank/receipts/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', { name: shared.inLine(text.accountLabel, 1) }),
      ).toHaveAccessibleDescription(
        '4101 — Pendapatan Jasa Akun 1201 Piutang Usaha adalah Akun kontrol',
      );
    });
  });

  it('memberi tahu bahwa Draf sudah diubah orang lain, tanpa menimpanya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveReceipt(cashReceipt.draft()),
      http.put('/api/v1/cash-receipts/{cashReceiptId}', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/cash-bank/receipts/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    await user.type(screen.getByLabelText(text.payerLabel), ' Baru');

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(cycle.changedByOther)).toBeInTheDocument();
    expect(screen.getByLabelText(text.payerLabel)).toHaveValue('Bank BCA Baru');
  });
});

describe('Simpan & ajukan Kas Masuk tanpa baris', () => {
  it('memberi satu baris untuk diisi bila semuanya sudah dihapus, tanpa mengirim apa pun', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/cash-receipts', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(cashReceipt.draft());
      }),
    );
    const user = userEvent.setup();
    renderApp('/cash-bank/receipts/new');
    await screen.findByRole('button', { name: shared.save });
    await choose(user, text.cashAccountLabel, shared.refLabel('BCA', 'Bank BCA Operasional'));
    await user.click(screen.getByRole('button', { name: shared.removeLine(1) }));

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    const account = await screen.findByRole('combobox', {
      name: shared.inLine(text.accountLabel, 1),
    });
    await waitFor(() => {
      expect(account).toHaveFocus();
    });
    expect(account).toHaveAccessibleDescription(text.accountRequired);
    // The row is back: Urungkan must not add a second one.
    expect(screen.queryByRole('button', { name: shared.undo })).not.toBeInTheDocument();
    expect(sent).toEqual([]);
  });
});
