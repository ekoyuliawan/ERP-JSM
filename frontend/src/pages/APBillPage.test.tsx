import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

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
import { aside, figure, head } from '../test/sheet';

const text = messages.apBills;
const cycle = cycleText(apBills);

function open(bill: APBill, me = admin) {
  server.use(
    signedInAs(me),
    http.get('/api/v1/ap-bills/{apBillId}', ({ response }) => response(200).json(bill)),
  );
  renderApp(`/purchasing/bills/${bill.id}`);
}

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
        },
      }),
    );
    await screen.findByRole('heading', { name: cycle.detailTitle('TV/2026/03/0001') });

    expect(figure(text.outstandingLabel)).toHaveTextContent('6.900.000,00');
    expect(head().getByText(messages.settlement.status.PARTIAL)).toBeInTheDocument();
    const link = aside().getByRole('link', { name: /PV\/BCA\/2026\/03\/0001/ });
    expect(link).toHaveAttribute('href', `/purchasing/payments/${paymentId}`);
    expect(aside().getByText(amountText('4.000.000,00'))).toBeInTheDocument();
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
    open(apBill.posted({ settlement: { ...standing, payments: [] } }), me);
    await screen.findByRole('heading', { name: cycle.detailTitle('TV/2026/03/0001') });

    expect(aside().getByText(text.noPayments)).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: messages.vendorPayments.createFromBill }),
    ).not.toBeInTheDocument();
  });
});
