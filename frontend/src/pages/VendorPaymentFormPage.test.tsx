import { screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import type {
  OpenBill,
  VendorPayment,
  VendorPaymentFormOptions,
  VendorPaymentInput,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, vendorPayments } from '../lib/sourceDocuments';
import { asSentence } from '../lib/serverErrors';
import { admin, signedInAs } from '../test/auth';
import { typeDate } from '../test/date';
import { deferred } from '../test/deferred';
import { apBill, vendorDeposit, vendorPayment } from '../test/documents';
import { bankCharges, bcaRef, bpo, idr, mitra, sumber } from '../test/fixtures';
import { expectSilentOutputs } from '../test/readValues';
import { renderApp } from '../test/renderApp';
import { retryButton } from '../test/retryButton';
import { http, server } from '../test/server';
import { expectNoQuestion, unloadPrevented } from '../test/unsavedChanges';

const text = messages.vendorPayments;
const shared = messages.documentForm;
const checks = messages.documentChecks;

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
  pending_payments: [],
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
  pending_payments: [],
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

function outstandingOf(line: number): HTMLElement | null {
  return screen.queryByLabelText(shared.inLine(text.outstandingLabel, line));
}

function checkOf(number: string): HTMLElement {
  return screen.getByRole('checkbox', { name: text.pickLabel(number) });
}

function allBox(): HTMLElement {
  return screen.getByRole('checkbox', { name: text.pickAllLabel });
}

/** Checks every open bill, once the server has listed them. */
async function checkAll(user: User): Promise<void> {
  await waitFor(() => {
    expect(allBox()).toBeEnabled();
  });
  await user.click(allBox());
}

/** The rows checked: the lines that are saved. */
function checked(): number {
  return screen.queryAllByRole('checkbox', { checked: true }).filter((box) => box !== allBox())
    .length;
}

/** The saved Draf opened to be changed, once the open bills are in. */
async function openDraft(bills: readonly OpenBill[] = [older, newer]) {
  const open = { failing: false, held: Promise.resolve() };
  server.use(
    signedInAs(admin),
    serveOptions,
    http.get('/api/v1/vendor-payments/open-bills', async ({ response }) => {
      await open.held;
      return open.failing
        ? response.untyped(new HttpResponse(null, { status: 500 }))
        : response(200).json({ items: [...bills] });
    }),
    serveDocument(vendorPayment.draft()),
  );
  const user = userEvent.setup();
  renderApp(`/purchasing/payments/${documentId}/edit`);
  await screen.findByRole('button', { name: shared.save });
  await waitFor(() => {
    expect(allBox()).toBeEnabled();
  });
  return { user, open };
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
      pending_payments: [],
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
    await checkAll(user);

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

    await checkAll(user);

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
    await user.click(await screen.findByRole('checkbox', { name: text.pickLabel(older.number) }));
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
    await checkAll(user);

    await user.click(screen.getByRole('button', { name: shared.save }));

    expect(await screen.findByText(asSentence(message))).toBeInTheDocument();
    expect(billOf(1)).toHaveAccessibleDescription(new RegExp(asSentence(message)));
  });

  it('mengisi Potongan dari diskon termin, mengurangkannya dari Tunai, dan merangkumnya', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenBills([], [older, discounted]));
    const user = await startPayment();

    await checkAll(user);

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
    await checkAll(user);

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
    await checkAll(user);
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
    await checkAll(user);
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
    await checkAll(user);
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
    await checkAll(user);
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

  it('menandai tagihan yang sudah ada di pembayaran lain, dan memperingatkan baris yang dicentang', async () => {
    const claim = {
      vendor_payment_id: '0190f1d2-0000-7000-8000-00000000b105',
      draft_code: 'DRAFT-0005',
      approved: true,
      settled: '400000',
    };
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills([], [{ ...older, pending_payments: [claim] }, newer]),
    );
    const user = await startPayment();
    await screen.findByRole('checkbox', { name: text.pickLabel(older.number) });

    const row = checkOf(older.number).closest('tr');
    if (row === null) {
      throw new Error('no row');
    }
    expect(row).toHaveTextContent(older.vendor_bill_number);
    expect(row).toHaveTextContent(checks.alsoInOne('DRAFT-0005'));
    expect(checkOf(newer.number).closest('tr')).toHaveTextContent(newer.vendor_bill_number);
    expect(checkOf(newer.number).closest('tr')).not.toHaveTextContent('DRAFT-0005');

    await user.click(checkOf(older.number));

    const known = `${checks.alsoInLead} DRAFT-0005 ${checks.claimRest(messages.sourceDocument('').approvedLabel, '400.000,00')}.`;
    const over = `${known} ${text.claims.overOutstanding}`;
    expect(await screen.findByText(over)).toBeInTheDocument();
    expect(billOf(1)).toHaveAccessibleDescription(
      new RegExp(`${older.vendor_bill_number}.*${checks.alsoInOne('DRAFT-0005')}`),
    );

    // Nothing of its own: the two together no longer exceed what is left.
    await user.clear(cashOf(1));
    await user.type(cashOf(1), '0');
    expect(await screen.findByText(known)).toBeInTheDocument();

    // A Potongan alone tips them over.
    await user.type(discountOf(1), '1');
    expect(await screen.findByText(over)).toBeInTheDocument();
  });

  it('menyebut setiap pembayaran lain bila ada lebih dari satu', async () => {
    const claim = (code: string, approved: boolean) => ({
      vendor_payment_id: `0190f1d2-0000-7000-8000-0000000${code.slice(-4)}0`,
      draft_code: code,
      approved,
      settled: '100000',
    });
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills(
        [],
        [{ ...newer, pending_payments: [claim('DRAFT-0005', true), claim('DRAFT-0006', false)] }],
      ),
    );
    const user = await startPayment();
    await checkAll(user);

    expect(billOf(1).closest('tr')).toHaveTextContent(checks.alsoInMany(2));
    const known = `${checks.alsoInLead} DRAFT-0005 ${checks.claimRest(messages.sourceDocument('').approvedLabel, '100.000,00')} ${checks.and} DRAFT-0006 ${checks.claimRest(messages.documentStatus.SUBMITTED, '100.000,00')}.`;
    // Paid in full beside them.
    expect(await screen.findByText(`${known} ${text.claims.overOutstanding}`)).toBeInTheDocument();
  });

  it('menampilkan Draf tersimpan dengan baris dan Total Tunai', async () => {
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills([], [newer]),
      serveDocument(vendorPayment.draft()),
    );
    renderApp(`/purchasing/payments/${documentId}/edit`);

    // The title shows while the open bills load; the form is in once it can be saved.
    await screen.findByRole('button', { name: shared.save });
    expect(screen.getByRole('heading', { name: text.editTitle('DRAFT-0001') })).toBeInTheDocument();
    expect(billOf(1)).toHaveTextContent('TV/2026/03/0001');
    expect(cashOf(1)).toHaveValue('10.900.000,00');
    expect(total()).toContain('10.900.000,00');
  });

  it('menampilkan semua tagihan terbuka belum dicentang dengan jatuh temponya, dan hanya yang dicentang yang menjadi baris', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenBills());
    const user = await startPayment();
    await screen.findByRole('checkbox', { name: text.pickLabel(older.number) });
    expect(checked()).toBe(0);
    expect(screen.queryByRole('button', { name: shared.addLine })).not.toBeInTheDocument();
    expect(screen.getByText(text.openCount(2))).toBeInTheDocument();

    await user.click(checkOf(older.number));

    const due = `${text.dueDateLabel} 12 Mar 2026`;
    expect(billOf(1)).toHaveAccessibleDescription(
      `${due}, ${text.billNumberLabel} ${older.vendor_bill_number}`,
    );
    expect(billOf(1)).toHaveAttribute('title', `${older.number}, ${due}`);
    expect(checked()).toBe(1);
    expect(total()).toContain('400.000,00');
    expect(summed(text.outstandingTotalLabel)).toContain('11.300.000,00');
    expect(summed(text.remainingTotalLabel)).toContain('10.900.000,00');
  });

  it('mengambil sisa tagihan dari daftar tanggal yang sedang diisi, dan menyembunyikannya selama daftarnya belum datang', async () => {
    const held = deferred();
    server.use(
      signedInAs(admin),
      serveOptions,
      http.get('/api/v1/vendor-payments/open-bills', async ({ request, response }) => {
        if (new URL(request.url).searchParams.get('date') === '2026-03-21') {
          await held.promise;
          return response(200).json({
            items: [{ ...discounted, outstanding: '9000000', discount: '180000' }],
          });
        }
        return response(200).json({ items: [discounted] });
      }),
    );
    const user = await startPayment();
    await checkAll(user);
    await user.clear(discountOf(1));
    expect(await screen.findByText(text.discountDiffers('218.000,00'))).toBeInTheDocument();
    expect(outstandingOf(1)).toHaveTextContent('10.900.000,00');
    expect(remainingOf(1)).toHaveTextContent('218.000,00');

    await typeDate(user, screen.getByLabelText(text.dateLabel), '21/3/2026');

    expect(outstandingOf(1)).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(shared.inLine(text.remainingAfterLabel, 1)),
    ).not.toBeInTheDocument();
    // Nothing to judge the rows by until the list is in, so the bar does not call it ready.
    expect(screen.queryByText(shared.readyToSubmit)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText(text.discountDiffers('218.000,00'))).not.toBeInTheDocument();
    });
    held.resolve();

    expect(await screen.findByText(text.discountDiffers('180.000,00'))).toBeInTheDocument();
    expect(outstandingOf(1)).toHaveTextContent('9.000.000,00');
    // Tunai stays as loaded, above what the new list says is owed.
    expect(remainingOf(1)).toHaveTextContent('-1.682.000,00');
    // Ajukan refuses it, so the bar does not call it ready, and names the row.
    expect(screen.queryByText(shared.readyToSubmit)).not.toBeInTheDocument();
    expect(screen.getByText(shared.lineOver(newer.number, '1.682.000,00'))).toBeInTheDocument();
  });

  it('menandai tagihan yang tidak lagi terbuka dan menahan Ajukan sampai dilepas centangnya', async () => {
    const { user } = await openDraft([older]);

    expect(await screen.findByText(shared.notOpen)).toHaveClass('ant-typography-danger');
    expect(screen.getByText(shared.lineNotOpen(newer.number))).toBeInTheDocument();
    expect(screen.getByText(shared.draftStillSaves)).toBeInTheDocument();
    expect(screen.queryByText(shared.readyToSubmit)).not.toBeInTheDocument();

    await user.click(checkOf(newer.number));
    await user.click(checkOf(older.number));

    expect(screen.queryByText(shared.notOpen)).not.toBeInTheDocument();
    expect(await screen.findByText(shared.readyToSubmit)).toBeInTheDocument();
  });

  it('tidak lagi menawarkan Urungkan sesudah baris dicentang lagi atau Vendor diganti', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/vendor-payments/form-options', ({ response }) =>
        response(200).json({ ...formOptions, vendors: [mitra, sumber] }),
      ),
      serveOpenBills(),
    );
    const user = await startPayment();
    const removeFirst = () => user.click(checkOf(older.number));
    const offer = () => screen.queryByRole('button', { name: shared.undo });
    await checkAll(user);
    await removeFirst();
    expect(offer()).toBeInTheDocument();
    expect(screen.getByText(shared.unpicked(older.number))).toBeInTheDocument();

    // Checking fills the row again: putting the old line back would repeat it.
    await checkAll(user);
    expect(offer()).not.toBeInTheDocument();

    await removeFirst();
    expect(offer()).toBeInTheDocument();
    await choose(user, text.vendorLabel, shared.refLabel(sumber.code, sumber.name));
    expect(offer()).not.toBeInTheDocument();
  });

  it('tidak bertanya saat meninggalkan Draf tersimpan yang barisnya dilepas lalu dicentang lagi dengan alokasi yang sama', async () => {
    const { user } = await openDraft([newer]);
    await user.clear(cashOf(1));
    await user.type(cashOf(1), '1');
    expect(unloadPrevented()).toBe(true);

    await user.click(checkOf(newer.number));
    await user.click(checkOf(newer.number));

    expect(cashOf(1)).toHaveValue('10.900.000,00');
    expect(unloadPrevented()).toBe(false);
    await user.click(screen.getByRole('link', { name: cycleText(vendorPayments).cancel }));
    expect(
      await screen.findByRole('heading', {
        name: cycleText(vendorPayments).detailTitle('DRAFT-0001'),
      }),
    ).toBeInTheDocument();
    expectNoQuestion();
  });

  it('mempertahankan baris bila daftarnya gagal dimuat, dan Coba lagi hanya memuat datanya', async () => {
    const { user, open } = await openDraft();
    open.failing = true;
    await typeDate(user, screen.getByLabelText(text.dateLabel), '21/3/2026');

    expect(await screen.findByText(text.openBillsFailed)).toBeInTheDocument();
    expect(billOf(1)).toHaveTextContent(newer.number);
    expect(cashOf(1)).toHaveValue('10.900.000,00');
    expect(checkOf(newer.number)).toBeChecked();

    const held = deferred();
    open.held = held.promise;
    open.failing = false;
    await user.click(retryButton());

    expect(retryButton()).toHaveClass('ant-btn-loading');
    expect(retryButton()).toHaveFocus();
    expect(screen.getByText(text.openBillsFailed)).toBeInTheDocument();
    held.resolve();

    await screen.findByRole('checkbox', { name: text.pickLabel(older.number) });
    expect(screen.queryByText(text.openBillsFailed)).not.toBeInTheDocument();
    // Coba lagi is gone: the focus stays in the page instead of going back to its start.
    expect(screen.getByRole('main')).toHaveFocus();
    expect(checked()).toBe(1);
    expect(cashOf(2)).toHaveValue('10.900.000,00');

    await checkAll(user);

    expect(cashOf(1)).toHaveValue('400.000,00');
    expect(cashOf(2)).toHaveValue('10.900.000,00');
  });
});

describe('Form Pembayaran Vendor dari Tagihan Vendor', () => {
  const posted = apBill.posted({
    settlement: { outstanding: '10900000', status: 'UNPAID', payments: [], pending_payments: [] },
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
    expect(checked()).toBe(1);
    expect(checkOf(older.number)).not.toBeChecked();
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
      settlement: { outstanding: '0', status: 'PAID', payments: [], pending_payments: [] },
    });

    expect(await screen.findByText(text.sourcePaid('TV/2026/03/0001'))).toBeInTheDocument();
    expect(checked()).toBe(0);
  });
});

describe('Pembayaran Vendor dibuka dari Uang Muka Vendor', () => {
  it('mengisi Vendor dan uang muka itu dengan sisanya, dan menautkan kembali', async () => {
    const posted = vendorDeposit.posted({
      settlement: { outstanding: '10900000', status: 'UNPAID', payments: [], pending_payments: [] },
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

describe('Form Pembayaran Vendor: pesan atas isian yang diisi form', () => {
  it('menghilangkan "Tunai wajib diisi" begitu barisnya dilepas lalu dicentang lagi', async () => {
    server.use(signedInAs(admin), serveOptions, serveOpenBills());
    const user = await startPayment();
    await checkAll(user);
    await user.clear(cashOf(1));
    await user.tab();
    expect(await screen.findByText(text.cashRequired)).toBeInTheDocument();

    await user.click(checkOf(older.number));
    await user.click(checkOf(older.number));

    expect(cashOf(1)).toHaveValue('400.000,00');
    await waitFor(() => {
      expect(screen.queryByText(text.cashRequired)).not.toBeInTheDocument();
    });
  });
});

describe('Form Pembayaran Vendor: Potongan hanya bila tagihan menjadi lunas', () => {
  // 2% off the 10.900.000 it owes: paid off with 10.682.000 of Tunai.

  /** Types `amount` over what the isian holds, and leaves it. */
  async function retype(user: User, field: HTMLElement, amount: string) {
    await user.clear(field);
    await user.type(field, amount);
    await user.tab();
  }

  /** A new payment with the discounted bill listed, and what saving it sends. */
  async function openPayment() {
    const bodies: VendorPaymentInput[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills([], [discounted]),
      http.post('/api/v1/vendor-payments', async ({ request, response }) => {
        bodies.push(await request.json());
        return response(201).json(vendorPayment.draft());
      }),
      serveDocument(vendorPayment.draft()),
    );
    const user = await startPayment();
    await waitFor(() => {
      expect(allBox()).toBeEnabled();
    });
    return { user, bodies };
  }

  it('mengosongkan Potongan begitu Tunai yang kurang satu rupiah ditinggalkan, dan mengisinya lagi saat tepat', async () => {
    const { user } = await openPayment();
    await checkAll(user);

    await user.clear(cashOf(1));
    await user.type(cashOf(1), '10681999');
    // Not before the isian is left.
    expect(discountOf(1)).toHaveValue('218.000,00');
    await user.tab();
    expect(discountOf(1)).toHaveValue('');

    await retype(user, cashOf(1), '10682000');
    expect(discountOf(1)).toHaveValue('218.000,00');
  });

  it('tidak mengisikan Potongan pada baris yang dimulai dengan mengetik Tunai sebagian, dan Ctrl+S menyimpannya tanpa Potongan', async () => {
    const { user, bodies } = await openPayment();

    await user.type(cashOf(1), '5000000');
    // Saved from inside the isian, which leaves it first.
    await user.keyboard('{Control>}s{/Control}');

    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies.at(0)?.allocations).toEqual([
      { bill_kind: 'AP_BILL', bill_id: discounted.id, cash: '5000000' },
    ]);
  });

  it('tidak pernah mengubah Potongan yang diketik sendiri, dan memperingatkannya pada tagihan yang baru dibayar sebagian', async () => {
    const { user } = await openPayment();
    await checkAll(user);
    await retype(user, cashOf(1), '5000000');
    // Emptied by the form, which is what is expected of a part payment: nothing to warn of.
    expect(screen.queryByText(text.discountDiffers('0,00'))).not.toBeInTheDocument();

    // The same figure the form would have filled, typed by the User.
    await retype(user, discountOf(1), '218000');
    await retype(user, cashOf(1), '6000000');

    expect(discountOf(1)).toHaveValue('218.000,00');
    expect(await screen.findByText(text.discountDiffers('0,00'))).toHaveAttribute('role', 'status');

    // Nor filled again once the User has emptied it.
    await user.clear(discountOf(1));
    await retype(user, cashOf(1), '10682000');
    expect(discountOf(1)).toHaveValue('');
  });

  it('membiarkan Potongan yang diketik di baris yang belum dicentang, dan menyimpan selisih kecilnya', async () => {
    const { user, bodies } = await openPayment();

    await user.type(discountOf(1), '1000');
    await retype(user, cashOf(1), '5000000');
    expect(discountOf(1)).toHaveValue('1.000,00');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies.at(0)?.allocations).toEqual([
      { bill_kind: 'AP_BILL', bill_id: discounted.id, cash: '5000000', discount: '1000' },
    ]);
  });

  it('menganggap milik sendiri Potongan yang ditempel di baris yang belum dicentang', async () => {
    const { user } = await openPayment();

    // The term figure in one stroke: what picks the row is all that is typed.
    await user.click(discountOf(1));
    await user.paste('218000');
    await retype(user, cashOf(1), '5000000');

    expect(discountOf(1)).toHaveValue('218.000,00');
  });

  it('membiarkan tagihan dilunasi Potongan saja yang diketik sendiri', async () => {
    const { user, bodies } = await openPayment();
    await checkAll(user);

    await retype(user, discountOf(1), '10900000');
    await retype(user, cashOf(1), '0');
    await user.click(screen.getByRole('button', { name: shared.save }));

    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies.at(0)?.allocations).toEqual([
      { bill_kind: 'AP_BILL', bill_id: discounted.id, cash: '0', discount: '10900000' },
    ]);
  });

  /** The bill's Termin gives nothing from 25 Maret 2026 on. */
  const serveByDate = http.get('/api/v1/vendor-payments/open-bills', ({ request, response }) => {
    const date = new URL(request.url).searchParams.get('date');
    return response(200).json({
      items: [date === '2026-03-25' ? { ...discounted, discount: '0' } : discounted],
    });
  });

  /** Moves the payment past the discount's days, and waits for that date's list. */
  async function moveDate(user: User) {
    await typeDate(user, screen.getByLabelText(text.dateLabel), '25/3/2026');
    await screen.findByText(text.discountDiffers('0,00'));
  }

  it('mengosongkan Potongan yang diisi form sesudah tanggal melewati batas diskon dan Tunainya dikurangi', async () => {
    const { user } = await openPayment();
    server.use(serveByDate);
    await checkAll(user);
    await moveDate(user);

    // The date alone overwrites nothing, nor do Tunai that still reach what the Potongan leaves.
    await retype(user, cashOf(1), '10682000');
    expect(discountOf(1)).toHaveValue('218.000,00');

    await retype(user, cashOf(1), '10681999');
    expect(discountOf(1)).toHaveValue('');

    // Not filled again while the date gives none.
    await retype(user, cashOf(1), '10682000');
    expect(discountOf(1)).toHaveValue('');

    // Back within the days, it is once the Tunai are left exact.
    await typeDate(user, screen.getByLabelText(text.dateLabel), '20/3/2026');
    await waitFor(() => {
      expect(remainingOf(1)).toHaveTextContent('218.000,00');
      expect(screen.queryByText(text.discountDiffers('0,00'))).not.toBeInTheDocument();
    });
    await retype(user, cashOf(1), '10682000');
    expect(discountOf(1)).toHaveValue('218.000,00');
  });

  it('membiarkan Potongan yang diketik sendiri sesudah tanggal melewati batas diskon', async () => {
    const { user } = await openPayment();
    server.use(serveByDate);
    await checkAll(user);
    await retype(user, discountOf(1), '218000');
    await moveDate(user);

    await retype(user, cashOf(1), '5000000');

    expect(discountOf(1)).toHaveValue('218.000,00');
  });

  /** A saved Draf that pays the discounted bill off, opened again. */
  async function openPaidOffDraft() {
    const draft = vendorPayment.draft();
    const [line] = draft.allocations;
    if (line === undefined) {
      throw new Error('the draft has no allocation');
    }
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills([], [discounted]),
      serveDocument({
        ...draft,
        allocations: [{ ...line, cash: '10682000', discount: '218000' }],
      }),
    );
    const user = userEvent.setup();
    renderApp(`/purchasing/payments/${documentId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    await waitFor(() => {
      expect(allBox()).toBeEnabled();
    });
    return user;
  }

  it('mengosongkan Potongan Draf tersimpan begitu Tunainya dikurangi, dan mengisinya lagi saat dikembalikan', async () => {
    const user = await openPaidOffDraft();

    // Only visited, nothing changes.
    await user.click(cashOf(1));
    await user.click(discountOf(1));
    await user.tab();
    expect(unloadPrevented()).toBe(false);

    await retype(user, cashOf(1), '10681999');
    expect(discountOf(1)).toHaveValue('');
    await retype(user, cashOf(1), '10682000');
    expect(discountOf(1)).toHaveValue('218.000,00');
    expect(unloadPrevented()).toBe(false);
  });

  it('tidak menganggap milik sendiri Potongan Draf yang diketik lalu dikembalikan seperti semula', async () => {
    const user = await openPaidOffDraft();

    await user.type(discountOf(1), '1{Backspace}');
    await user.tab();
    expect(unloadPrevented()).toBe(false);

    await retype(user, cashOf(1), '5000000');
    expect(discountOf(1)).toHaveValue('');
  });

  it('mengosongkan Potongan Draf tersimpan sesudah tanggalnya dipindah melewati batas diskon', async () => {
    const user = await openPaidOffDraft();
    server.use(serveByDate);
    await moveDate(user);

    await retype(user, cashOf(1), '5000000');

    expect(discountOf(1)).toHaveValue('');
  });
});

describe('Simpan & ajukan Pembayaran Vendor tanpa baris', () => {
  it('tidak mengirim apa pun, dan membawa ke kotak centang pertama', async () => {
    const sent: unknown[] = [];
    server.use(
      signedInAs(admin),
      serveOptions,
      serveOpenBills(),
      http.post('/api/v1/vendor-payments', async ({ request, response }) => {
        sent.push(await request.json());
        return response(201).json(vendorPayment.draft());
      }),
    );
    const user = await startPayment();
    const first = await screen.findByRole('checkbox', {
      name: text.pickLabel(older.number),
    });

    await user.click(screen.getByRole('button', { name: shared.saveAndSubmit }));

    await waitFor(() => {
      expect(first).toHaveFocus();
    });
    expect(screen.getByRole('button', { name: text.lineRequired })).toBeInTheDocument();
    expect(first).toHaveAttribute('aria-invalid', 'true');
    expect(first).toHaveAccessibleDescription(text.lineRequired);
    expect(sent).toEqual([]);

    // Picked, the row answers the message.
    await user.click(first);
    await waitFor(() => {
      expect(screen.queryByText(text.lineRequired)).not.toBeInTheDocument();
    });
  });
});

// Drawn before it is answered, what is worked out from it would move the buttons (#749).
describe('Draf Pembayaran Vendor yang menunggu tagihan terbuka', () => {
  it('tidak menggambar form sebelum tagihan terbuka Vendornya dijawab', async () => {
    const held = deferred();
    let asked = false;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/vendor-payments/open-bills', async ({ response }) => {
        asked = true;
        await held.promise;
        return response(200).json({ items: [] });
      }),
      serveOptions,
      serveDocument(vendorPayment.draft()),
    );
    const { queryClient } = renderApp(`/purchasing/payments/${documentId}/edit`);
    const save = () => screen.queryByRole('button', { name: messages.documentForm.save });

    // Every other answer is in: only the held one is still awaited.
    await waitFor(() => {
      expect(asked).toBe(true);
      expect(queryClient.isFetching()).toBe(1);
    });
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(queryClient.isFetching()).toBe(1);
    expect(save()).not.toBeInTheDocument();
    held.resolve();

    await waitFor(() => {
      expect(save()).toBeInTheDocument();
    });
  });

  it('tetap membuka form bila tagihan terbukanya gagal dimuat', async () => {
    let requests = 0;
    server.use(
      signedInAs(admin),
      http.get('/api/v1/vendor-payments/open-bills', ({ response }) => {
        requests += 1;
        return response.untyped(new HttpResponse(null, { status: 500 }));
      }),
      serveOptions,
      serveDocument(vendorPayment.draft()),
    );
    renderApp(`/purchasing/payments/${documentId}/edit`);

    // With the buttons, not after them, which would move them; and not asked again to say so.
    await screen.findByRole('button', { name: messages.documentForm.save });
    expect(screen.getByText(messages.vendorPayments.openBillsFailed)).toBeInTheDocument();
    expect(requests).toBe(1);
  });
});
