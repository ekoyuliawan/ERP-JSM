import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type {
  CustomerCredit,
  CustomerRefund,
  CustomerRefundFormOptions,
  CustomerRefundInput,
  ErrorCode,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { sumAmounts } from '../lib/money';
import { customerRefunds, cycleText } from '../lib/sourceDocuments';
import { listenToRegions, pastTypingPause } from '../test/announced';
import { typeDate } from '../test/date';
import { admin, signedInAs } from '../test/auth';
import { customerRefund } from '../test/documents';
import { bcaRef, budi, idr, kasKecilRef, sinar } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';
import { unloadPrevented, visitAmounts } from '../test/unsavedChanges';

const text = messages.customerRefunds;
const shared = messages.documentForm;
const cycle = cycleText(customerRefunds);
const checks = messages.documentChecks;
const formOptions: CustomerRefundFormOptions = {
  currency: idr,
  customers: [budi, sinar],
  cash_accounts: [bcaRef, kasKecilRef],
};

const draftId = customerRefund.draft().id;

const serveOptions = http.get('/api/v1/customer-refunds/form-options', ({ response }) =>
  response(200).json(formOptions),
);

function serveRefund(current: CustomerRefund) {
  return http.get('/api/v1/customer-refunds/{customerRefundId}', ({ response }) =>
    response(200).json(current),
  );
}

/** Sinar's Kredit Pelanggan: 400.000 left of the 500.000 that PP/BCA/2026/11/0003 overpaid. */
const sinarCredit: CustomerCredit = {
  currency: idr,
  available: '400000',
  pending_refunds: [],
  sources: [
    {
      kind: 'CUSTOMER_PAYMENT',
      document_id: '0190f1d2-0000-7000-8000-00000000f311',
      number: 'PP/BCA/2026/11/0003',
      document_date: '2026-11-28',
      amount: '500000',
      used: '100000',
      available: '400000',
      uses: [],
    },
  ],
};

/** The credit a refund dated `date` can draw: the sources dated no later than it. */
function serveCredit(asked: string[] = [], pending: CustomerCredit['pending_refunds'] = []) {
  return http.get('/api/v1/customers/{customerId}/credit', ({ params, request, response }) => {
    const date = new URL(request.url).searchParams.get('date');
    asked.push(`${params.customerId}@${date ?? ''}`);
    if (params.customerId !== sinar.id) {
      return response(200).json({
        currency: idr,
        available: '0',
        sources: [],
        pending_refunds: [],
      });
    }
    const sources = sinarCredit.sources.filter(
      (source) => date === null || source.document_date <= date,
    );
    const available = sumAmounts(sources.map((source) => source.available));
    return response(200).json({ ...sinarCredit, available, sources, pending_refunds: pending });
  });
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

function figure(label: string): string | null {
  return screen.getByLabelText(label).textContent;
}

describe('Form Pengembalian Dana Pelanggan', () => {
  it('memberi tahu pengembalian lain yang diajukan, dan bahwa bersama melebihi Kredit Pelanggan', async () => {
    const pending = [
      {
        customer_refund_id: '0190f1d2-0000-7000-8000-00000000f305',
        draft_code: 'DRAFT-0005',
        approved: false,
        amount: '300000',
      },
    ];
    server.use(signedInAs(admin), serveOptions, serveCredit([], pending));
    const user = userEvent.setup();
    renderApp('/sales/customer-refunds/new');
    await screen.findByRole('button', { name: shared.save });
    await typeDate(user, screen.getByLabelText(text.dateLabel), '10/12/2026');
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));

    const known = `${text.claims.lead} DRAFT-0005 ${checks.claimRest(messages.documentStatus.SUBMITTED, '300.000,00')}.`;
    expect(await screen.findByText(known)).toBeInTheDocument();

    await typeInto(user, text.amountLabel, '100001');
    expect(await screen.findByText(`${known} ${text.claims.overOutstanding}`)).toBeInTheDocument();
    // Told, never refused: the bar does not hold Ajukan back for it.
    await choose(user, text.cashAccountLabel, shared.refLabel(bcaRef.code, bcaRef.name));
    expect(screen.queryByText(shared.notSubmittable)).not.toBeInTheDocument();
  });

  it('menaruh Nominal sebagai total di bilah bawah, dan menandai isian wajib', async () => {
    server.use(signedInAs(admin), serveOptions);
    const user = userEvent.setup();
    renderApp('/sales/customer-refunds/new');
    await screen.findByRole('button', { name: shared.save });
    const bar = screen.getByRole('group', { name: shared.barLabel });
    const total = () => within(bar).getByRole('status', { name: text.amountLabel });
    expect(total()).toHaveTextContent('0,00');

    await typeInto(user, text.amountLabel, '250000,5');

    expect(total()).toHaveTextContent('250.000,50');
    for (const required of [
      screen.getByRole('combobox', { name: text.customerLabel }),
      screen.getByRole('combobox', { name: text.cashAccountLabel }),
      screen.getByLabelText(text.dateLabel),
      input(text.amountLabel),
    ]) {
      expect(required).toBeRequired();
    }
  });

  it('menawarkan Coba lagi saat Kredit Pelanggan gagal dimuat, tanpa menghilangkan isian', async () => {
    let asked = 0;
    server.use(
      signedInAs(admin),
      serveOptions,
      http.get('/api/v1/customers/{customerId}/credit', ({ response }) => {
        asked += 1;
        return asked === 1
          ? response.untyped(new HttpResponse(null, { status: 500 }))
          : response(200).json(sinarCredit);
      }),
    );
    const user = userEvent.setup();
    renderApp('/sales/customer-refunds/new');
    await screen.findByRole('button', { name: shared.save });
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    await typeInto(user, text.amountLabel, '300000');
    await typeInto(user, text.referenceLabel, 'TRF-RFD-002');
    expect(await screen.findByText(text.creditFailed)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: messages.retry }));

    await waitFor(() => {
      expect(figure(text.creditAvailableLabel)).toBe('400.000,00');
    });
    expect(figure(text.creditLeftLabel)).toBe('100.000,00');
    expect(screen.queryByText(text.creditFailed)).not.toBeInTheDocument();
    expect(input(text.amountLabel)).toHaveValue('300.000,00');
    expect(input(text.referenceLabel)).toHaveValue('TRF-RFD-002');
  });

  it('menyimpan Draf dengan nominal persis, lalu membuka detailnya', async () => {
    const bodies: CustomerRefundInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveCredit(),
      http.post('/api/v1/customer-refunds', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerRefund.draft());
      }),
      serveRefund(customerRefund.draft()),
    );
    const user = userEvent.setup();
    renderApp('/sales/customer-refunds/new');
    await screen.findByRole('heading', { name: text.newTitle });
    // The title shows while the form loads; it is in once it can be saved.
    await screen.findByRole('button', { name: shared.save });

    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    await choose(user, text.cashAccountLabel, shared.refLabel('BCA', 'Bank BCA Operasional'));
    await typeDate(user, screen.getByLabelText(text.dateLabel), '10/12/2026');
    await typeInto(user, text.amountLabel, '250.000,5');
    await typeInto(user, text.referenceLabel, 'TRF-RFD-001');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies).toEqual([
      {
        customer_id: sinar.id,
        cash_account_id: bcaRef.id,
        document_date: '2026-12-10',
        amount: '250000.5',
        reference: 'TRF-RFD-001',
      },
    ]);
  });

  it('meminta Kredit Pelanggan pada tanggal pengembalian, dan menandai nominal yang melebihinya sebelum Ajukan', async () => {
    const asked: string[] = [];
    server.use(signedInAs(admin), serveOptions, serveCredit(asked));
    const user = userEvent.setup();
    renderApp('/sales/customer-refunds/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });
    await typeDate(user, screen.getByLabelText(text.dateLabel), '10/12/2026');

    // Nothing is asked until a Pelanggan is chosen.
    expect(asked).toEqual([]);
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    await waitFor(() => {
      expect(figure(text.creditAvailableLabel)).toBe('400.000,00');
    });
    expect(asked.at(-1)).toBe(`${sinar.id}@2026-12-10`);

    await typeInto(user, text.amountLabel, '300000');
    expect(figure(text.creditLeftLabel)).toBe('100.000,00');
    await pastTypingPause();
    expect(screen.queryByText(text.creditExceeds('400.000,00'))).not.toBeInTheDocument();

    const said = listenToRegions();
    await typeInto(user, text.amountLabel, '400001');
    expect(said()).toEqual([]);
    expect(await screen.findByText(text.creditExceeds('400.000,00'))).toBeInTheDocument();
    expect(said()).toEqual([text.creditExceeds('400.000,00')]);
    // Nor does the bar call it ready, once the rest is filled in.
    await choose(user, text.cashAccountLabel, shared.refLabel(bcaRef.code, bcaRef.name));
    expect(await screen.findByText(shared.notSubmittable)).toBeInTheDocument();

    await typeInto(user, text.amountLabel, '300000');
    expect(screen.queryByText(text.creditExceeds('400.000,00'))).not.toBeInTheDocument();
    await typeInto(user, text.amountLabel, '400001');

    // A source dated after the refund is not credit it can draw.
    await typeDate(user, screen.getByLabelText(text.dateLabel), '1/11/2026');
    await waitFor(() => {
      expect(figure(text.creditAvailableLabel)).toBe('0,00');
    });

    // Another Pelanggan has none.
    await choose(user, text.customerLabel, shared.refLabel('BUDI', 'CV Budi'));
    await waitFor(() => {
      expect(asked.at(-1)).toBe(`${budi.id}@2026-11-01`);
    });
  });

  it('tetap menyimpan Draf yang nominalnya melebihi Kredit tersedia: penolakannya baru saat Ajukan', async () => {
    const bodies: CustomerRefundInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveCredit(),
      http.post('/api/v1/customer-refunds', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(customerRefund.draft());
      }),
      serveRefund(customerRefund.draft()),
    );
    const user = userEvent.setup();
    renderApp('/sales/customer-refunds/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });
    await choose(user, text.customerLabel, shared.refLabel('SINAR', 'PT Sinar Jaya'));
    await choose(user, text.cashAccountLabel, shared.refLabel('BCA', 'Bank BCA Operasional'));
    await typeDate(user, screen.getByLabelText(text.dateLabel), '10/12/2026');
    await typeInto(user, text.amountLabel, '900000');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(bodies.map(({ amount }) => amount)).toEqual(['900000']);
  });

  it('tetap menampilkan Pelanggan dan rekening Draf yang sudah nonaktif', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/customer-refunds/form-options', ({ response }) =>
        response(200).json({ ...formOptions, customers: [budi], cash_accounts: [kasKecilRef] }),
      ),
      serveCredit(),
      serveRefund(customerRefund.draft()),
    );
    renderApp(`/sales/customer-refunds/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(screen.getByTitle(shared.refLabel('SINAR', 'PT Sinar Jaya'))).toBeInTheDocument();
    expect(screen.getByTitle(shared.refLabel('BCA', 'Bank BCA Operasional'))).toBeInTheDocument();
  });

  it('memuat Draf apa adanya', async () => {
    server.use(signedInAs(admin), serveOptions, serveCredit(), serveRefund(customerRefund.draft()));
    renderApp(`/sales/customer-refunds/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(input(text.amountLabel)).toHaveValue('500.000,00');
    expect(screen.getByLabelText(text.referenceLabel)).toHaveValue('TRF-RFD-001');
    expect(screen.getByLabelText(text.dateLabel)).toHaveValue('10 Des 2026');
  });

  it('menolak Pelanggan, rekening, dan nominal yang kosong atau tak lebih dari 0, tanpa memanggil server', async () => {
    let posts = 0;
    server.use(
      signedInAs(admin),
      serveOptions,
      http.post('/api/v1/customer-refunds', ({ response }) => {
        posts += 1;
        return response(201).json(customerRefund.draft());
      }),
    );
    const user = userEvent.setup();
    renderApp('/sales/customer-refunds/new');
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });

    await user.click(screen.getByRole('button', { name: shared.save }));
    expect(await screen.findByText(text.customerRequired)).toBeInTheDocument();
    expect(screen.getByText(text.cashAccountRequired)).toBeInTheDocument();
    expect(screen.getByText(text.amountRequired)).toBeInTheDocument();

    await typeInto(user, text.amountLabel, '0');
    await user.click(screen.getByRole('button', { name: shared.save }));
    expect(await screen.findByText(text.amountPositive)).toBeInTheDocument();

    await typeInto(user, text.amountLabel, '10,555');
    await user.click(screen.getByRole('button', { name: shared.save }));
    expect(await screen.findByText(text.amountDecimals(2, 'IDR'))).toBeInTheDocument();
    expect(posts).toBe(0);
  });

  it('menampilkan alasan penolakan Posting Engine pada isian yang dituju saat mengajukan', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveCredit(),
      serveRefund(customerRefund.draft()),
      http.put('/api/v1/customer-refunds/{customerRefundId}', ({ response }) =>
        response(200).json(customerRefund.draft({ version: 4 })),
      ),
      http.post('/api/v1/customer-refunds/{customerRefundId}/submit', ({ response }) =>
        response(422).json(
          rejected([
            {
              field: 'cash_account_id',
              code: 'VALIDATION_FAILED',
              message: 'Rekening Kas/Bank BCA tidak aktif',
            },
          ]),
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-refunds/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', { name: text.cashAccountLabel }),
      ).toHaveAccessibleDescription('BCA — Bank BCA Operasional Rekening Kas/Bank BCA tidak aktif');
    });
  });

  it('memberi tahu bahwa Draf sudah diubah orang lain, tanpa menimpanya', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveCredit(),
      serveRefund(customerRefund.draft()),
      http.put('/api/v1/customer-refunds/{customerRefundId}', ({ response }) =>
        response(409).json({
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'VERSION_CONFLICT',
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-refunds/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    await user.type(screen.getByLabelText(text.referenceLabel), '-B');

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(cycle.changedByOther)).toBeInTheDocument();
    expect(screen.getByLabelText(text.referenceLabel)).toHaveValue('TRF-RFD-001-B');
  });

  it('tidak menganggap berubah Draf yang nominalnya hanya dimasuki lalu ditinggalkan', async () => {
    server.use(signedInAs(admin), serveOptions, serveCredit(), serveRefund(customerRefund.draft()));
    const user = userEvent.setup();
    renderApp(`/sales/customer-refunds/${draftId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    await visitAmounts(user);

    expect(unloadPrevented()).toBe(false);
  });
});
