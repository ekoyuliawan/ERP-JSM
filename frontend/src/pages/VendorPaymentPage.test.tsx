import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { VendorPayment } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, vendorPayments } from '../lib/sourceDocuments';
import { amountText } from '../test/amount';
import { admin, signedInAs } from '../test/auth';
import { vendorPayment } from '../test/documents';
import { bankCharges } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { figure } from '../test/sheet';

const text = messages.vendorPayments;
const shared = messages.documentForm;
const checks = messages.documentChecks;
const cycle = cycleText(vendorPayments);

async function open(payment: VendorPayment) {
  server.use(
    signedInAs(admin),
    http.get('/api/v1/vendor-payments/{vendorPaymentId}', ({ response }) =>
      response(200).json(payment),
    ),
  );
  renderApp(`/purchasing/payments/${payment.id}`);
  await screen.findByRole('heading', {
    name: cycle.detailTitle(payment.number ?? payment.draft_code),
  });
}

describe('Detail Pembayaran Vendor', () => {
  it('menampilkan Vendor, rekening, rekening tujuan, setiap tagihan yang dibayar, dan Total Tunai', async () => {
    await open(vendorPayment.draft({ notes: 'Pelunasan Maret' }));

    expect(figure(text.totalCashLabel)).toHaveTextContent('10.900.000,00');
    expect(screen.getByText(shared.refLabel('MT-01', 'PT Mitra Teknik'))).toBeInTheDocument();
    expect(screen.getByText(shared.refLabel('BCA', 'Bank BCA Operasional'))).toBeInTheDocument();
    expect(
      screen.getByText(text.vendorBank('Bank Mandiri', '1310099887766', 'PT Mitra Teknik')),
    ).toBeInTheDocument();
    expect(screen.getByText('Pelunasan Maret')).toBeInTheDocument();
    const row = screen.getByText('INV/2026/031').closest('tr');
    if (row === null) {
      throw new Error('no allocation');
    }
    expect(within(row).getByRole('link', { name: 'TV/2026/03/0001' })).toHaveAttribute(
      'href',
      `/purchasing/bills/${vendorPayment.draft().allocations[0]?.bill.id ?? ''}`,
    );
    expect(within(row).getByText(amountText('10.900.000,00'))).toBeInTheDocument();
    // A Draf has nothing to print.
    expect(screen.queryByRole('link', { name: messages.reports.print })).not.toBeInTheDocument();
  });

  it('menaut tagihan lama ke Saldo Awal Utang yang memuatnya', async () => {
    const [allocation] = vendorPayment.draft().allocations;
    if (allocation === undefined) {
      throw new Error('the fixture pays one bill');
    }
    await open(
      vendorPayment.draft({
        allocations: [
          {
            ...allocation,
            bill: {
              ...allocation.bill,
              kind: 'OPENING_PAYABLE',
              id: '0190f1d2-0000-7000-8000-00000000d211',
              document_id: '0190f1d2-0000-7000-8000-00000000d201',
              number: 'SAU/2026/0001',
              vendor_bill_number: 'LAMA-0412',
            },
          },
        ],
      }),
    );

    expect(screen.getByRole('link', { name: 'SAU/2026/0001' })).toHaveAttribute(
      'href',
      '/purchasing/opening-payables/0190f1d2-0000-7000-8000-00000000d201',
    );
    expect(screen.getByText('LAMA-0412')).toBeInTheDocument();
  });

  it('mencatat tagihan yang juga dibayar pembayaran lain di Perlu diperiksa, dan menyebutnya saat Setujui', async () => {
    const [allocation] = vendorPayment.draft().allocations;
    if (allocation === undefined) {
      throw new Error('the fixture pays one bill');
    }
    const other = '0190f1d2-0000-7000-8000-00000000b105';
    const claim = {
      vendor_payment_id: other,
      draft_code: 'DRAFT-0005',
      approved: true,
      settled: '10900000',
    };
    const fits = {
      ...allocation,
      line_no: 2,
      bill: {
        ...allocation.bill,
        id: '0190f1d2-0000-7000-8000-00000000b002',
        document_id: '0190f1d2-0000-7000-8000-00000000b002',
        number: 'TV/2026/02/0007',
      },
      cash: '100000',
      settled: '100000',
      outstanding: '400000',
      pending_payments: [{ ...claim, approved: false, settled: '300000' }],
    };
    await open(
      vendorPayment.submitted(
        {
          approval_state: 'WAITING',
          allocations: [
            fits,
            { ...allocation, outstanding: '10900000', pending_payments: [claim] },
          ],
        },
        {
          submittedBy: {
            ...admin,
            id: '0190f1d2-0000-7000-8000-00000000f009',
            name: 'Rina Pengaju',
          },
        },
      ),
    );

    const card = await screen.findByRole('region', { name: checks.title });
    // The payment's date is outside this month, so that note stands between the two.
    const [urgent, , minor] = within(card).getAllByRole('listitem');
    // The one that overpays is read first, whatever its line.
    expect(urgent).toHaveTextContent(text.claims.over('TV/2026/03/0001'));
    expect(urgent).toHaveTextContent(text.claims.overOutstandingOf('10.900.000,00'));
    expect(urgent).toHaveTextContent(
      `DRAFT-0005 ${checks.claimRest(messages.sourceDocument('').approvedLabel, '10.900.000,00')}`,
    );
    expect(within(card).getAllByRole('link', { name: 'DRAFT-0005' })[0]).toHaveAttribute(
      'href',
      `/purchasing/payments/${other}`,
    );
    expect(minor).toHaveTextContent(text.claims.alsoElsewhere('TV/2026/02/0007'));
    expect(minor).not.toHaveTextContent(text.claims.overOutstandingOf('400.000,00'));

    await userEvent.click(screen.getByRole('button', { name: cycle.approve }));

    expect(await screen.findByText(checks.stillToCheck(3))).toBeInTheDocument();
  });

  it('merinci Tunai, Potongan, dan Biaya transfer', async () => {
    const [allocation] = vendorPayment.draft().allocations;
    if (allocation === undefined) {
      throw new Error('no allocation');
    }
    await open(
      vendorPayment.draft({
        allocations: [{ ...allocation, cash: '10682000', discount: '218000' }],
        total_cash: '10682000',
        total_discount: '218000',
        fee_account: bankCharges,
        fee_amount: '6500',
      }),
    );

    const row = screen.getByText('INV/2026/031').closest('tr');
    if (row === null) {
      throw new Error('no allocation');
    }
    expect(within(row).getByText(amountText('218.000,00'))).toBeInTheDocument();
    const sum = (label: string) => screen.getByRole('status', { name: label }).textContent;
    expect(sum(text.discountTotalLabel)).toContain('218.000,00');
    expect(sum(text.feeLabel)).toContain('6.500,00');
    expect(sum(text.outflowLabel)).toContain('10.688.500,00');
    expect(sum(text.settledTotalLabel)).toContain('10.900.000,00');
    expect(
      screen.getByText(shared.refLabel('6301', 'Beban Administrasi Bank')),
    ).toBeInTheDocument();
  });

  it('menawarkan Cetak setelah diposting', async () => {
    const posted = vendorPayment.posted();
    await open(posted);

    expect(screen.getByRole('link', { name: messages.reports.print })).toHaveAttribute(
      'href',
      `/print/purchasing/payments/${posted.id}`,
    );
  });
});
