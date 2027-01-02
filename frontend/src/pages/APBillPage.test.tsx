import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import type { APBill } from '../lib/api/client';
import { messages } from '../lib/messages';
import { apBills, cycleText } from '../lib/sourceDocuments';
import { amountText } from '../test/amount';
import { admin, signedInAs, without } from '../test/auth';
import { apBill } from '../test/documents';
import { chooseAction } from '../test/cycle';
import { account } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { aside, figure, head, sheetArrived } from '../test/sheet';

const text = messages.apBills;
const cycle = cycleText(apBills);

function open(bill: APBill, me = admin) {
  server.use(
    signedInAs(me),
    // The path also matches the open deposits, which the handlers before this one answer.
    http.get('/api/v1/ap-bills/{apBillId}', ({ params, response }) =>
      params.apBillId === 'open-deposits' ? undefined : response(200).json(bill),
    ),
  );
  renderApp(`/purchasing/bills/${bill.id}`);
}

// A bill asks for the Uang Muka of its Vendor; most here have none.
beforeEach(() => {
  server.use(
    http.get('/api/v1/ap-bills/open-deposits', ({ response }) => response(200).json({ items: [] })),
  );
});

describe('Detail Tagihan Vendor', () => {
  it('memimpin dengan Utang ke Vendor dan menampilkan Vendor, baris, dan totalnya', async () => {
    open(apBill.draft());
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(figure(text.netPayableLabel)).toHaveTextContent('10.900.000,00');
    expect(head().getByText('MT-01 — PT Mitra Teknik')).toBeInTheDocument();
    expect(screen.getByText(`${text.billedNpwpLabel} 0098765432101000`)).toBeInTheDocument();
    const row = screen.getByText('Jasa pemeliharaan').closest('tr');
    if (row === null) {
      throw new Error('no line of the bill');
    }
    // The line says what is withheld from it, beside its DPP and PPN.
    expect(within(row).getByText(text.pph23Label)).toBeInTheDocument();
    expect(within(row).getByText(amountText('200.000,00'))).toBeInTheDocument();
    for (const [label, amount] of [
      [text.totalLabel, '11.100.000,00'],
      [text.totalPph23Label, '200.000,00'],
    ] as const) {
      expect(screen.getByRole('status', { name: label })).toHaveTextContent(amount);
    }
    expect(screen.queryByText(text.duplicateTitle)).not.toBeInTheDocument();
  });

  it('memperingatkan nomor tagihan yang sama dengan tautan ke tagihan lainnya', async () => {
    const other = '0190f1d2-0000-7000-8000-00000000b009';
    open(
      apBill.draft({
        duplicates: [{ id: other, draft_code: 'DRAFT-0009', status: 'DRAFT', kind: 'AP_BILL' }],
      }),
    );

    const alert = await screen.findByRole('alert');

    expect(alert).toHaveTextContent(text.duplicateTitle);
    expect(within(alert).getByRole('link')).toHaveAttribute('href', `/purchasing/bills/${other}`);
    expect(within(alert).getByRole('link')).toHaveTextContent('Tagihan Vendor DRAFT-0009 (Draf)');
  });

  it('menampilkan pajak yang diubah, PPN yang tidak dikreditkan, dan baris pengurang, dan memperingatkan pemeriksa', async () => {
    const [line] = apBill.submitted().lines;
    if (line === undefined) {
      throw new Error('the fixture has a line');
    }
    const person = { ...apBill.submitted().billed_vendor, vendor_type: 'INDIVIDUAL' as const };
    open(
      apBill.submitted({
        billed_vendor: person,
        lines: [{ ...line, ppn_amount: '1100001', ppn_overridden: true, ppn_creditable: false }],
        deductions: [
          {
            incomplete: false,
            line_no: 1,
            description: 'Retensi 5%',
            account: account('2120', 'Utang Retensi'),
            amount: '500000',
          },
        ],
        total_deductions: '500000',
        net_payable: '10400001',
      }),
    );
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    await sheetArrived();

    const checks = screen.getByRole('region', { name: messages.documentChecks.title });
    for (const label of [
      messages.documentChecks.ppnChanged,
      messages.documentChecks.pph23Individual,
    ]) {
      expect(checks).toHaveTextContent(`${label}: ${messages.documentChecks.lines} 1`);
    }
    expect(checks).not.toHaveTextContent(messages.documentChecks.pph23Changed);
    expect(screen.getByText(text.ppnDiffers('1.100.000,00'))).toBeInTheDocument();
    expect(screen.getByText(text.ppnNotCredited)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: text.deductionsTitle })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Retensi 5%' })).toHaveTextContent('500.000,00');
    expect(figure(text.netPayableLabel)).toHaveTextContent('10.400.001,00');
  });

  it('memimpin dengan Sisa tagihan, status pelunasan, dan Pembayaran Vendor yang melunasinya', async () => {
    const paymentId = '0190f1d2-0000-7000-8000-00000000b101';
    open(
      apBill.posted({
        settlement: {
          outstanding: '6900000',
          status: 'PARTIAL',
          payments: [
            {
              vendor_payment_id: paymentId,
              number: 'PV/BCA/2026/03/0001',
              document_date: '2026-03-20',
              settled: '4000000',
            },
          ],
          pending_payments: [
            {
              vendor_payment_id: '0190f1d2-0000-7000-8000-00000000b105',
              draft_code: 'DRAFT-0005',
              approved: false,
              settled: '6900000',
            },
          ],
        },
      }),
    );
    await screen.findByRole('heading', { name: cycle.detailTitle('TV/2026/03/0001') });

    expect(figure(text.outstandingLabel)).toHaveTextContent('6.900.000,00');
    expect(head().getByText(messages.settlement.status.PARTIAL)).toBeInTheDocument();
    const link = aside().getByRole('link', { name: /PV\/BCA\/2026\/03\/0001/ });
    expect(link).toHaveAttribute('href', `/purchasing/payments/${paymentId}`);
    expect(aside().getByText(amountText('4.000.000,00'))).toBeInTheDocument();
    const waiting = aside().getByRole('link', { name: 'DRAFT-0005' });
    expect(waiting).toHaveAttribute(
      'href',
      '/purchasing/payments/0190f1d2-0000-7000-8000-00000000b105',
    );
    expect(waiting.closest('li')).toHaveTextContent(
      `${messages.settlement.waiting(messages.documentStatus.SUBMITTED)}6.900.000,00`,
    );
    const pay = head().getByRole('link', { name: messages.vendorPayments.createFromBill });
    expect(pay).toHaveAttribute('href', `/purchasing/payments/new?ap_bill_id=${apBill.draft().id}`);
  });

  it('menjelaskan bahwa tagihan yang sudah dibayar belum bisa dibatalkan, tanpa isian Void', async () => {
    const user = userEvent.setup();
    const paymentId = '0190f1d2-0000-7000-8000-00000000b101';
    const payment = { vendor_payment_id: paymentId, number: 'PV/BCA/2026/03/0001' };
    open(
      apBill.posted({
        settlement: {
          outstanding: '6900000',
          status: 'PARTIAL',
          payments: [{ ...payment, document_date: '2026-03-20', settled: '4000000' }],
          pending_payments: [],
        },
      }),
    );
    await screen.findByRole('heading', { name: cycle.detailTitle('TV/2026/03/0001') });

    await chooseAction(user, cycle.void);

    const dialog = within(await screen.findByRole('dialog', { name: text.voidPaidTitle }));
    expect(dialog.getByText(text.voidPaidHelp)).toBeInTheDocument();
    expect(dialog.getByRole('link', { name: payment.number })).toHaveAttribute(
      'href',
      `/purchasing/payments/${paymentId}`,
    );
    expect(dialog.queryByLabelText(messages.voidForm.reasonLabel)).not.toBeInTheDocument();
  });

  it.each([
    ['sudah lunas', { outstanding: '0', status: 'PAID' as const }, admin],
    [
      'tanpa vendor_payment.create',
      { outstanding: '10900000', status: 'UNPAID' as const },
      without(admin, 'vendor_payment.create'),
    ],
  ])('tidak menawarkan Buat Pembayaran bila %s', async (_, standing, me) => {
    open(apBill.posted({ settlement: { ...standing, payments: [], pending_payments: [] } }), me);
    await screen.findByRole('heading', { name: cycle.detailTitle('TV/2026/03/0001') });

    expect(aside().getByText(text.noPayments)).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: messages.vendorPayments.createFromBill }),
    ).not.toBeInTheDocument();
  });
});

describe('Potong uang muka di Detail Tagihan Vendor', () => {
  const deposit = {
    id: '0190f1d2-0000-7000-8000-00000000b401',
    number: 'UMV/2026/03/0001',
    vendor_bill_number: 'DP/2026/007',
    description: 'Uang muka jasa pemeliharaan',
    posting_date: '2026-03-01',
    amount: '30000000',
    ppn_amount: '3300000',
    pph23_amount: '600000',
    remaining: '30000000',
    remaining_ppn: '3300000',
    remaining_pph23: '600000',
    paid_on: '2026-03-05',
  };
  const serveDeposits = (items: (typeof deposit)[]) =>
    http.get('/api/v1/ap-bills/open-deposits', ({ response }) => response(200).json({ items }));

  it('menulis nomor uang muka tanpa tautan bagi User yang tidak boleh membukanya', async () => {
    server.use(serveDeposits([]));
    open(
      apBill.draft({
        deposits: [
          {
            vendor_deposit_id: deposit.id,
            number: deposit.number,
            vendor_bill_number: deposit.vendor_bill_number,
            amount: '5000000',
            ppn_amount: '550000',
            pph23_amount: '100000',
          },
        ],
        total_deposit: '5000000',
        total_deposit_ppn: '550000',
        total_deposit_pph23: '100000',
        net_payable: '5450000',
      }),
      without(admin, 'vendor_deposit.read'),
    );
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.getByText(deposit.number)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: deposit.number })).not.toBeInTheDocument();
  });

  it('menampilkan uang muka yang dipotong beserta pajaknya', async () => {
    server.use(serveDeposits([]));
    open(
      apBill.draft({
        deposits: [
          {
            vendor_deposit_id: deposit.id,
            number: deposit.number,
            vendor_bill_number: deposit.vendor_bill_number,
            amount: '5000000',
            ppn_amount: '550000',
            pph23_amount: '100000',
          },
        ],
        total_deposit: '5000000',
        total_deposit_ppn: '550000',
        total_deposit_pph23: '100000',
        net_payable: '5450000',
      }),
    );
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.getByRole('link', { name: deposit.number })).toHaveAttribute(
      'href',
      `/purchasing/deposits/${deposit.id}`,
    );
    for (const [label, amount] of [
      [text.totalDepositLabel, '5.000.000,00'],
      [text.totalDepositPpnLabel, '550.000,00'],
      [text.totalPph23Label, '100.000,00'],
    ] as const) {
      expect(screen.getByRole('status', { name: label })).toHaveTextContent(amount);
    }
  });

  it('memperingatkan sebelum Ajukan bila Vendor masih punya uang muka yang belum dipotong', async () => {
    server.use(serveDeposits([deposit]));
    open(apBill.draft());

    expect(await screen.findByText(text.depositsUndeducted)).toBeInTheDocument();
  });
});
