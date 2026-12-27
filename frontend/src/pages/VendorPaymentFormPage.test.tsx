import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type {
  OpenBill,
  VendorPayment,
  VendorPaymentFormOptions,
  VendorPaymentInput,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, vendorPayments } from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import { typeDate } from '../test/date';
import { apBill, vendorDeposit, vendorPayment } from '../test/documents';
import { bankCharges, bcaRef, bpo, idr, mitra } from '../test/fixtures';
import { expectSilentOutputs } from '../test/readValues';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.vendorPayments;
const shared = messages.documentForm;

const formOptions: VendorPaymentFormOptions = {
  currency: idr,
  vendors: [mitra],
  cash_accounts: [bcaRef],
  fee_accounts: [bankCharges],
  cost_centers: [bpo],
};
const documentId = vendorPayment.draft().id;

/** Mitra's open bills on 20 Maret 2026, the oldest due date first, as the server lists them. */
const older: OpenBill = {
  kind: 'AP_BILL',
  id: '0190f1d2-0000-7000-8000-00000000b002',
  number: 'TV/2026/02/0007',
  vendor_bill_number: 'INV/2026/007',
  bill_date: '2026-02-10',
  posting_date: '2026-02-11',
  due_date: '2026-03-12',
  total: '700000',
  outstanding: '400000',
  discount: '0',
};
const newer: OpenBill = {
  kind: 'AP_BILL',
  id: apBill.draft().id,
  number: 'TV/2026/03/0001',
  vendor_bill_number: 'INV/2026/031',
  bill_date: '2026-03-10',
  posting_date: '2026-03-12',
  due_date: '2026-04-09',
  total: '10900000',
  outstanding: '10900000',
  discount: '0',
};
/** The same bill while its Termin still gives 2% off. */
const discounted: OpenBill = { ...newer, discount: '218000' };

function serveOpenBills(asked: string[] = [], bills: readonly OpenBill[] = [older, newer]) {
  return http.get('/api/v1/vendor-payments/open-bills', ({ request, response }) => {
    const query = new URL(request.url).searchParams;
    asked.push(`${query.get('vendor_id') ?? ''} ${query.get('date') ?? ''}`);
    return response(200).json({ items: [...bills] });
  });
}

const serveOptions = http.get('/api/v1/vendor-payments/form-options', ({ response }) =>
  response(200).json(formOptions),
);

function serveDocument(current: VendorPayment) {
  return http.get('/api/v1/vendor-payments/{vendorPaymentId}', ({ response }) =>
    response(200).json(current),
  );
}

type User = ReturnType<typeof userEvent.setup>;

async function choose(user: User, label: string, option: string) {
  await user.click(screen.getByRole('combobox', { name: label }));
  const options = (await screen.findAllByTitle(option)).filter((element) =>
    element.classList.contains('ant-select-item-option'),
  );
  const target = options.at(-1);
  if (target === undefined) {
    throw new Error(`no option ${option}`);
  }
  await user.click(target);
}

function cashOf(line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(text.cashLabel, line) });
}

function billOf(line: number): HTMLElement {
  return screen.getByLabelText(shared.inLine(text.billLabel, line));
}

function discountOf(line: number): HTMLElement {
  return screen.getByRole('textbox', { name: shared.inLine(text.discountLabel, line) });
}

/** The figure in the summary under the lines, by its caption. */
function summed(label: string): string | null {
  return screen.getByRole('status', { name: label }).textContent;
}

function total(): string | null {
  return screen.getByRole('status', { name: text.totalCashLabel }).textContent;
}

function remainingOf(line: number): HTMLElement {
  return screen.getByLabelText(shared.inLine(text.remainingAfterLabel, line));
}

/** A new payment to Mitra from BCA on 20 Maret 2026. */
async function startPayment() {
  const user = userEvent.setup();
  renderApp('/purchasing/payments/new');
  await screen.findByRole('button', { name: shared.save });
  await choose(user, text.vendorLabel, shared.refLabel(mitra.code, mitra.name));
  await choose(user, text.cashAccountLabel, shared.refLabel(bcaRef.code, bcaRef.name));
  await typeDate(user, screen.getByLabelText(text.dateLabel), '20/3/2026');
  return user;
}

describe('Form Pembayaran Vendor', () => {
  it('membayar tagihan lama Saldo Awal Utang bersama Tagihan Vendor, masing-masing dengan jenisnya', async () => {
    const old: OpenBill = {
      kind: 'OPENING_PAYABLE',
      id: '0190f1d2-0000-7000-8000-00000000d211',
      number: 'SAU/2026/0001',
      vendor_bill_number: 'LAMA-0412',
      bill_date: '2025-11-20',
      posting_date: '2026-01-01',
      due_date: '2025-12-20',
      total: '13320000',
      outstanding: '13320000',
      discount: '0',
    };
    const sent: VendorPaymentInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills([], [old, newer]),
      http.post('/api/v1/vendor-payments', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(vendorPayment.draft());
      }),
      serveDocument(vendorPayment.draft()),
    );
    const user = await startPayment();
    await user.click(await screen.findByRole('button', { name: text.loadOpenBills }));

    // Its own number, not only the Saldo Awal Utang's, which many old bills share.
    expect(billOf(1)).toHaveTextContent(text.oldBillName('LAMA-0412', 'SAU/2026/0001'));
    expect(billOf(2)).toHaveTextContent(newer.number);
    await user.click(screen.getByRole('button', { name: shared.save }));

    await screen.findByRole('heading', {
      name: cycleText(vendorPayments).detailTitle('DRAFT-0001'),
    });
    expect(sent[0]?.allocations).toEqual([
      { bill_kind: 'OPENING_PAYABLE', bill_id: old.id, cash: '13320000' },
      { bill_kind: 'AP_BILL', bill_id: newer.id, cash: '10900000' },
    ]);
  });

  it('memuat tagihan terbuka dengan sisanya, jatuh tempo terlama lebih dulu, dan menghitung Total Tunai', async () => {
    const asked: string[] = [];
    server.use(signedInAs(admin), serveOptions, serveOpenBills(asked));
    const user = await startPayment();

    await user.click(await screen.findByRole('button', { name: text.loadOpenBills }));

    expect(billOf(1)).toHaveTextContent(older.number);
    expect(billOf(2)).toHaveTextContent(newer.number);
    expect(cashOf(1)).toHaveValue('400.000,00');
    expect(cashOf(2)).toHaveValue('10.900.000,00');
    expect(total()).toContain('11.300.000,00');
    expect(remainingOf(1)).toHaveTextContent('0,00');
    expect(asked.at(-1)).toBe(`${mitra.id} 2026-03-20`);

    await user.clear(cashOf(2));
    await user.type(cashOf(2), '900.000');

    expect(total()).toContain('1.300.000,00');
    expect(remainingOf(2)).toHaveTextContent('10.000.000,00');
    expectSilentOutputs();
  });

  it('mengirim alokasi tagihan yang dipilih dan menampilkan penolakan pada barisnya', async () => {
    const sent: VendorPaymentInput[] = [];
    const message = 'Dilunasi 500000 melebihi sisa tagihan TV/2026/02/0007, yaitu 400000';
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills(),
      http.post('/api/v1/vendor-payments', async ({ request, response }) => {
        sent.push(await request.json());
        return response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED' as const,
          errors: [{ field: 'allocations.0.cash', code: 'VALIDATION_FAILED' as const, message }],
        });
      }),
    );
    const user = await startPayment();
    await user.click(screen.getByRole('button', { name: shared.addLine }));
    await choose(
      user,
      shared.inLine(text.billLabel, 1),
      `${older.number} (${older.vendor_bill_number}), sisa 400.000,00`,
    );
    await user.clear(cashOf(1));
    await user.type(cashOf(1), '500.000');

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(cashOf(1)).toHaveAccessibleDescription(message);
    expect(sent).toEqual([
      {
        vendor_id: mitra.id,
        cash_account_id: bcaRef.id,
        document_date: '2026-03-20',
        allocations: [{ bill_kind: 'AP_BILL', bill_id: older.id, cash: '500000' }],
      },
    ]);
  });

  it('menampilkan penolakan atas tagihan yang dipilih pada isian tagihan barisnya', async () => {
    const message = 'tagihan ini sudah ada di dokumen ini';
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills(),
      http.post('/api/v1/vendor-payments', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'VALIDATION_FAILED' as const,
          errors: [{ field: 'allocations.0.bill_id', code: 'VALIDATION_FAILED' as const, message }],
        }),
      ),
    );
    const user = await startPayment();
    await user.click(await screen.findByRole('button', { name: text.loadOpenBills }));

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(billOf(1)).toHaveAccessibleDescription(new RegExp(message));
  });

  it('mengisi Potongan dari diskon termin, mengurangkannya dari Tunai, dan merangkumnya', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenBills([], [older, discounted]));
    const user = await startPayment();

    await user.click(await screen.findByRole('button', { name: text.loadOpenBills }));

    expect(discountOf(1)).toHaveValue('');
    expect(discountOf(2)).toHaveValue('218.000,00');
    expect(cashOf(2)).toHaveValue('10.682.000,00');
    expect(remainingOf(2)).toHaveTextContent('0,00');
    expect(total()).toContain('11.082.000,00');
    expect(summed(text.discountTotalLabel)).toContain('218.000,00');
    expect(summed(text.settledTotalLabel)).toContain('11.300.000,00');
    expect(summed(text.outflowLabel)).toContain('11.082.000,00');
    expect(screen.queryByText(text.discountDiffers('218.000,00'))).not.toBeInTheDocument();
  });

  it('memperingatkan Potongan yang berbeda dari diskon termin tanpa menolaknya', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenBills([], [discounted]));
    const user = await startPayment();
    await user.click(await screen.findByRole('button', { name: text.loadOpenBills }));

    await user.clear(discountOf(1));

    expect(await screen.findByText(text.discountDiffers('218.000,00'))).toBeInTheDocument();
    await user.type(discountOf(1), '218.000');
    await waitFor(() => {
      expect(screen.queryByText(text.discountDiffers('218.000,00'))).not.toBeInTheDocument();
    });
  });

  it('mengirim Potongan dan Biaya transfer, dan menambahkan biaya ke uang keluar', async () => {
    const sent: VendorPaymentInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills([], [discounted]),
      http.post('/api/v1/vendor-payments', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(vendorPayment.draft());
      }),
      serveDocument(vendorPayment.draft()),
    );
    const user = await startPayment();
    await user.click(await screen.findByRole('button', { name: text.loadOpenBills }));
    await choose(user, text.feeAccountLabel, shared.refLabel(bankCharges.code, bankCharges.name));
    await user.type(screen.getByRole('textbox', { name: text.feeAmountLabel }), '6.500');

    expect(summed(text.feeLabel)).toContain('6.500,00');
    expect(summed(text.outflowLabel)).toContain('10.688.500,00');
    expect(total()).toContain('10.682.000,00');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]).toMatchObject({
      fee_account_id: bankCharges.id,
      fee_amount: '6500',
      allocations: [
        { bill_kind: 'AP_BILL', bill_id: discounted.id, cash: '10682000', discount: '218000' },
      ],
    });
  });

  it('menolak Biaya transfer tanpa Tunai', async () => {
    const sent: VendorPaymentInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills([], [older]),
      http.post('/api/v1/vendor-payments', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(vendorPayment.draft());
      }),
    );
    const user = await startPayment();
    await user.click(await screen.findByRole('button', { name: text.loadOpenBills }));
    await user.clear(cashOf(1));
    await user.type(cashOf(1), '0');
    await user.type(discountOf(1), '400.000');
    await choose(user, text.feeAccountLabel, shared.refLabel(bankCharges.code, bankCharges.name));
    await user.type(screen.getByRole('textbox', { name: text.feeAmountLabel }), '6.500');

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.feeNeedsCash)).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it('meminta Tunai lebih dari 0 hanya bila tagihan itu tanpa Potongan', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenBills([], [older]));
    const user = await startPayment();
    await user.click(await screen.findByRole('button', { name: text.loadOpenBills }));
    await user.clear(cashOf(1));
    await user.type(cashOf(1), '0');
    await user.type(discountOf(1), 'abc');

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.discountInvalid)).toBeInTheDocument();
    // The one told on leaving Tunai, before the Potongan was typed, goes.
    await waitFor(() => {
      expect(screen.queryByText(text.cashPositive)).not.toBeInTheDocument();
    });

    await user.clear(discountOf(1));
    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(text.cashPositive)).toBeInTheDocument();
  });

  it('menyimpan tagihan yang dilunasi Potongan saja', async () => {
    const sent: VendorPaymentInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills([], [older]),
      http.post('/api/v1/vendor-payments', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(vendorPayment.draft());
      }),
      serveDocument(vendorPayment.draft()),
    );
    const user = await startPayment();
    await user.click(await screen.findByRole('button', { name: text.loadOpenBills }));
    await user.clear(cashOf(1));
    await user.type(cashOf(1), '0');
    await user.type(discountOf(1), '400.000');

    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.allocations).toEqual([
      { bill_kind: 'AP_BILL', bill_id: older.id, cash: '0', discount: '400000' },
    ]);
  });

  it('menampilkan Draf tersimpan dengan baris dan Total Tunai', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills([], [newer]),
      serveDocument(vendorPayment.draft()),
    );
    renderApp(`/purchasing/payments/${documentId}/edit`);

    await screen.findByRole('heading', { name: text.editTitle('DRAFT-0001') });
    expect(billOf(1)).toHaveTextContent('TV/2026/03/0001');
    expect(cashOf(1)).toHaveValue('10.900.000,00');
    expect(total()).toContain('10.900.000,00');
  });
});

describe('Form Pembayaran Vendor dari Tagihan Vendor', () => {
  const posted = apBill.posted({
    settlement: { outstanding: '10900000', status: 'UNPAID', payments: [] },
  });

  async function openFrom(bills: readonly OpenBill[], bill = posted) {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills([], bills),
      http.get('/api/v1/ap-bills/{apBillId}', ({ response }) => response(200).json(bill)),
    );
    renderApp(`/purchasing/payments/new?ap_bill_id=${bill.id}`);
    await screen.findByRole('heading', { name: text.newTitle });
    await screen.findByRole('button', { name: shared.save });
  }

  it('mengisi Potongan tagihan itu dan menyebutnya', async () => {
    await openFrom([discounted]);

    expect(discountOf(1)).toHaveValue('218.000,00');
    expect(cashOf(1)).toHaveValue('10.682.000,00');
    expect(
      screen.getByText(
        text.sourceFilledWithDiscount('TV/2026/03/0001', '10.900.000,00', '218.000,00'),
      ),
    ).toBeInTheDocument();
  });

  it('mengisi Vendor dan tagihan itu dengan sisanya, dan menautkan kembali', async () => {
    await openFrom([newer, older]);

    expect(billOf(1)).toHaveTextContent('TV/2026/03/0001');
    expect(cashOf(1)).toHaveValue('10.900.000,00');
    expect(screen.queryByLabelText(shared.inLine(text.billLabel, 2))).not.toBeInTheDocument();
    const alert = screen
      .getByText(text.sourceFilled('TV/2026/03/0001', '10.900.000,00'))
      .closest<HTMLElement>('[role="alert"]');
    if (alert === null) {
      throw new Error('the notice is not an alert');
    }
    expect(within(alert).getByRole('link', { name: text.openSource })).toHaveAttribute(
      'href',
      `/purchasing/bills/${posted.id}`,
    );
  });

  it('mengatakan mengapa tagihan yang sudah lunas tidak diisikan', async () => {
    await openFrom([older], {
      ...posted,
      settlement: { outstanding: '0', status: 'PAID', payments: [] },
    });

    expect(await screen.findByText(text.sourcePaid('TV/2026/03/0001'))).toBeInTheDocument();
    expect(screen.queryByLabelText(shared.inLine(text.billLabel, 1))).not.toBeInTheDocument();
  });
});

describe('Pembayaran Vendor dibuka dari Uang Muka Vendor', () => {
  it('mengisi Vendor dan uang muka itu dengan sisanya, dan menautkan kembali', async () => {
    const posted = vendorDeposit.posted({
      settlement: { outstanding: '10900000', status: 'UNPAID', payments: [] },
    });
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills(
        [],
        [
          {
            ...newer,
            kind: 'VENDOR_DEPOSIT',
            id: posted.id,
            number: 'UMV/2026/03/0001',
            outstanding: '10900000',
            discount: '0',
          },
        ],
      ),
      http.get('/api/v1/vendor-deposits/{vendorDepositId}', ({ response }) =>
        response(200).json(posted),
      ),
    );

    renderApp(`/purchasing/payments/new?vendor_deposit_id=${posted.id}`);

    const source = text.depositSource;
    const alert = (
      await screen.findByText(source.sourceFilled('UMV/2026/03/0001', '10.900.000,00'))
    ).closest<HTMLElement>('[role="alert"]');
    if (alert === null) {
      throw new Error('the notice is not an alert');
    }
    expect(within(alert).getByRole('link', { name: source.openSource })).toHaveAttribute(
      'href',
      `/purchasing/deposits/${posted.id}`,
    );
    expect(cashOf(1)).toHaveValue('10.900.000,00');
  });
});
