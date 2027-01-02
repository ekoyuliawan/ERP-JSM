import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type {
  CashTransfer,
  CashTransferFormOptions,
  CashTransferInput,
  ErrorCode,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { cashTransfers, cycleText } from '../lib/sourceDocuments';
import { typeDate } from '../test/date';
import { admin, signedInAs } from '../test/auth';
import { cashTransfer } from '../test/documents';
import { bankCharges, bcaRef, bpo, idr, kasKecilRef, rent } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';
import { unloadPrevented, visitAmounts } from '../test/unsavedChanges';

const text = messages.cashTransfers;
const shared = messages.documentForm;
const cycle = cycleText(cashTransfers);
const formOptions: CashTransferFormOptions = {
  currency: idr,
  cash_accounts: [bcaRef, kasKecilRef],
  fee_accounts: [bankCharges, rent],
  cost_centers: [bpo],
};

const draftId = cashTransfer.draft().id;

const serveOptions = http.get('/api/v1/cash-transfers/form-options', ({ response }) =>
  response(200).json(formOptions),
);

function serveTransfer(current: CashTransfer) {
  return http.get('/api/v1/cash-transfers/{cashTransferId}', ({ response }) =>
    response(200).json(current),
  );
}

type User = ReturnType<typeof userEvent.setup>;

async function choose(user: User, label: string, option: string) {
  await chooseOption(user, document.body, label, option);
}

/** The isian named `label`; the bar's total may go by the same name. */
function input(label: string): HTMLElement {
  return screen.getByRole('textbox', { name: label });
}

async function typeInto(user: User, label: string, value: string) {
  const field = input(label);
  await user.clear(field);
  await user.type(field, value);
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

function outflow(): string | null {
  return screen.getByLabelText(text.outflowLabel).textContent;
}

function inflow(): string | null {
  return screen.getByLabelText(text.inflowLabel).textContent;
}

describe('Form Transfer Kas/Bank', () => {
  it('menaruh Nominal sebagai total di bilah bawah, dan menandai isian wajib', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/cash-bank/transfers/new');
    await screen.findByRole('button', { name: shared.save });
    const bar = screen.getByRole('group', { name: shared.barLabel });
    const total = () => within(bar).getByRole('status', { name: text.amountLabel });
    expect(total()).toHaveTextContent('0,00');

    await typeInto(user, text.amountLabel, '1500000,5');

    expect(total()).toHaveTextContent('1.500.000,50');
    for (const required of [
      screen.getByRole('combobox', { name: text.sourceLabel }),
      screen.getByRole('combobox', { name: text.destinationLabel }),
      screen.getByLabelText(text.dateLabel),
      screen.getByRole('textbox', { name: text.amountLabel }),
    ]) {
      expect(required).toBeRequired();
    }
    // Needed only once there is a fee.
    const feeNeeds = () => [
      screen.getByRole('combobox', { name: text.feeAccountLabel }),
      screen.getByRole('textbox', { name: text.feeAmountLabel }),
      screen.getByRole('combobox', { name: text.feeBearerLabel }),
    ];
    for (const field of feeNeeds()) {
      expect(field).not.toBeRequired();
    }

    await typeInto(user, text.feeAmountLabel, '6500');

    for (const field of feeNeeds()) {
      expect(field).toBeRequired();
    }
    expect(screen.getByRole('combobox', { name: text.feeCostCenterLabel })).not.toBeRequired();
  });

  it('menghitung ulang yang keluar dan yang diterima setiap nominal, biaya, atau penanggungnya berubah', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/cash-bank/transfers/new');
    await screen.findByRole('heading', { name: text.newTitle });
    // The title shows while the form loads; it is in once it can be saved.
    await screen.findByRole('button', { name: shared.save });
    expect(outflow()).toBe('0,00');
    expect(inflow()).toBe('0,00');

    // Without a fee, what leaves is what arrives.
    await typeInto(user, text.amountLabel, '1000000');
    expect(outflow()).toBe('1.000.000,00');
    expect(inflow()).toBe('1.000.000,00');

    // A fee without a bearer yet changes neither side.
    await typeInto(user, text.feeAmountLabel, '6500');
    expect(outflow()).toBe('1.000.000,00');
    expect(inflow()).toBe('1.000.000,00');

    // Borne by the Rekening asal, more leaves it and the destination gets the whole amount.
    await choose(user, text.feeBearerLabel, text.feeBearer.SOURCE);
    expect(outflow()).toBe('1.006.500,00');
    expect(inflow()).toBe('1.000.000,00');

    // Borne by the Rekening tujuan, the source gives the amount and the destination gets less.
    await choose(user, text.feeBearerLabel, text.feeBearer.DESTINATION);
    expect(outflow()).toBe('1.000.000,00');
    expect(inflow()).toBe('993.500,00');

    await typeInto(user, text.amountLabel, '2000000');
    expect(outflow()).toBe('2.000.000,00');
    expect(inflow()).toBe('1.993.500,00');
  });

  it('menyimpan Draf dengan nominal dan biaya persis serta penanggungnya, lalu membuka detailnya', async () => {
    const bodies: CashTransferInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/cash-transfers', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(cashTransfer.draft());
      }),
      serveTransfer(cashTransfer.draft()),
    );
    const user = userEvent.setup();
    renderApp('/cash-bank/transfers/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await choose(user, text.sourceLabel, shared.refLabel('BCA', 'Bank BCA Operasional'));
    await choose(user, text.destinationLabel, shared.refLabel('KAS', 'Kas Kecil'));
    await typeDate(user, screen.getByLabelText(text.dateLabel), '10/12/2026');
    await typeInto(user, text.amountLabel, '1000000');
    await typeInto(user, text.referenceLabel, 'TRF-001');
    await choose(user, text.feeAccountLabel, shared.refLabel('6301', 'Beban Administrasi Bank'));
    await typeInto(user, text.feeAmountLabel, '6500');
    await choose(user, text.feeCostCenterLabel, shared.refLabel('BPO', 'Business Process'));
    await choose(user, text.feeBearerLabel, text.feeBearer.SOURCE);
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        source_cash_account_id: bcaRef.id,
        destination_cash_account_id: kasKecilRef.id,
        document_date: '2026-12-10',
        amount: '1000000',
        reference: 'TRF-001',
        fee_account_id: bankCharges.id,
        fee_amount: '6500',
        fee_cost_center_id: bpo.id,
        fee_bearer: 'SOURCE',
      },
    ]);
  });

  it('menyimpan Transfer tanpa biaya tanpa mengirim satu pun isian biaya', async () => {
    const bodies: CashTransferInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/cash-transfers', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(cashTransfer.draft());
      }),
      serveTransfer(cashTransfer.draft()),
    );
    const user = userEvent.setup();
    renderApp('/cash-bank/transfers/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await choose(user, text.sourceLabel, shared.refLabel('KAS', 'Kas Kecil'));
    await choose(user, text.destinationLabel, shared.refLabel('BCA', 'Bank BCA Operasional'));
    await typeDate(user, screen.getByLabelText(text.dateLabel), '11/12/2026');
    await typeInto(user, text.amountLabel, '250.000,5');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        source_cash_account_id: kasKecilRef.id,
        destination_cash_account_id: bcaRef.id,
        document_date: '2026-12-11',
        amount: '250000.5',
      },
    ]);
  });

  it('tetap menampilkan rekening dan Akun biaya Draf yang sudah nonaktif', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/cash-transfers/form-options', ({ response }) =>
        response(200).json({ ...formOptions, cash_accounts: [kasKecilRef], fee_accounts: [rent] }),
      ),
      serveTransfer(cashTransfer.draft()),
    );
    renderApp(`/cash-bank/transfers/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(screen.getByTitle(shared.refLabel('BCA', 'Bank BCA Operasional'))).toBeInTheDocument();
    expect(
      screen.getByTitle(shared.refLabel('6301', 'Beban Administrasi Bank')),
    ).toBeInTheDocument();
  });

  it('memuat Draf apa adanya, dengan yang keluar dan diterima sesuai biayanya', async () => {
    server.use(signedInAs(admin), serveOptions, serveTransfer(cashTransfer.draft()));
    renderApp(`/cash-bank/transfers/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(input(text.amountLabel)).toHaveValue('1.000.000,00');
    expect(screen.getByLabelText(text.feeAmountLabel)).toHaveValue('6.500,00');
    expect(outflow()).toBe('1.006.500,00');
    expect(inflow()).toBe('1.000.000,00');
  });

  it('menolak rekening asal yang sama dengan tujuan, biaya tanpa penanggung, dan biaya tujuan yang tak lebih kecil dari nominal, tanpa memanggil server', async () => {
    let posts = 0;
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/cash-transfers', ({ response }) => {
        posts += 1;
        return response(201).json(cashTransfer.draft());
      }),
    );
    const user = userEvent.setup();
    renderApp('/cash-bank/transfers/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await user.click(screen.getByRole('button', { name: shared.save }));
    expect(await screen.findByText(text.sourceRequired)).toBeInTheDocument();
    expect(screen.getByText(text.destinationRequired)).toBeInTheDocument();
    expect(screen.getByText(text.amountRequired)).toBeInTheDocument();

    await choose(user, text.sourceLabel, shared.refLabel('BCA', 'Bank BCA Operasional'));
    await choose(user, text.destinationLabel, shared.refLabel('BCA', 'Bank BCA Operasional'));
    await typeInto(user, text.amountLabel, '1000');
    await typeInto(user, text.feeAmountLabel, '1000');
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.sameAccount)).toBeInTheDocument();
    expect(screen.getByText(text.feeAccountRequired)).toBeInTheDocument();
    expect(screen.getByText(text.feeBearerRequired)).toBeInTheDocument();

    await choose(user, text.feeAccountLabel, shared.refLabel('6301', 'Beban Administrasi Bank'));
    await choose(user, text.feeBearerLabel, text.feeBearer.DESTINATION);
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.feeBelowAmount)).toBeInTheDocument();
    expect(posts).toBe(0);
  });

  it('menampilkan alasan penolakan Posting Engine pada isian yang dituju saat mengajukan', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveTransfer(cashTransfer.draft()),
      http.put('/api/v1/cash-transfers/{cashTransferId}', ({ response }) =>
        response(200).json(cashTransfer.draft({ version: 4 })),
      ),
      http.post('/api/v1/cash-transfers/{cashTransferId}/submit', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'fee_cost_center_id',
              code: 'DIMENSION_REQUIRED',
              message: 'Akun 6301 Beban Administrasi Bank mewajibkan Pusat Biaya',
            },
          ]),
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/cash-bank/transfers/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', { name: text.feeCostCenterLabel }),
      ).toHaveAccessibleDescription('Akun 6301 Beban Administrasi Bank mewajibkan Pusat Biaya');
    });
  });

  it('memberi tahu bahwa Draf sudah diubah orang lain, tanpa menimpanya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveTransfer(cashTransfer.draft()),
      http.put('/api/v1/cash-transfers/{cashTransferId}', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/cash-bank/transfers/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    await user.type(screen.getByLabelText(text.referenceLabel), '-B');

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(cycle.changedByOther)).toBeInTheDocument();
    expect(screen.getByLabelText(text.referenceLabel)).toHaveValue('TRF-001-B');
  });

  it('tidak menganggap berubah Draf yang nominalnya hanya dimasuki lalu ditinggalkan', async () => {
    server.use(signedInAs(admin), serveOptions, serveTransfer(cashTransfer.draft()));
    const user = userEvent.setup();
    renderApp(`/cash-bank/transfers/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await visitAmounts(user);

    expect(unloadPrevented()).toBe(false);
  });

  it('tidak menganggap berubah form baru, yang tanpa baris, yang belum diisi', async () => {
    server.use(signedInAs(admin), serveOptions);
    renderApp('/cash-bank/transfers/new');
    await screen.findByRole('button', { name: shared.save });

    expect(unloadPrevented()).toBe(false);
  });
});
