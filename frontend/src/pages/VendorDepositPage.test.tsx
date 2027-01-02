import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { VendorDeposit } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, vendorDeposits } from '../lib/sourceDocuments';
import { amountText } from '../test/amount';
import { admin, signedInAs } from '../test/auth';
import { chooseAction } from '../test/cycle';
import { vendorDeposit } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { figure, head } from '../test/sheet';

const text = messages.vendorDeposits;
const cycle = cycleText(vendorDeposits);

function open(deposit: VendorDeposit, me = admin) {
  server.use(
    signedInAs(me),
    http.get('/api/v1/vendor-deposits/{vendorDepositId}', ({ response }) =>
      response(200).json(deposit),
    ),
  );
  renderApp(`/purchasing/deposits/${deposit.id}`);
}

describe('Detail Uang Muka Vendor', () => {
  it('memimpin dengan Utang ke Vendor dan menampilkan Vendor, nilainya, dan pajaknya', async () => {
    open(vendorDeposit.draft());
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(figure(text.netPayableLabel)).toHaveTextContent('10.900.000,00');
    expect(head().getByText('MT-01 — PT Mitra Teknik')).toBeInTheDocument();
    const row = screen.getByRole('cell', { name: 'Uang muka jasa pemeliharaan' }).closest('tr');
    if (row === null) {
      throw new Error('no row of the value');
    }
    expect(within(row).getByText(text.pph23Label)).toBeInTheDocument();
    expect(within(row).getByText(amountText('200.000,00'))).toBeInTheDocument();
    expect(screen.getByRole('status', { name: text.totalLabel })).toHaveTextContent(
      '11.100.000,00',
    );
  });

  it('menautkan nomor yang sama ke dokumen menurut jenisnya', async () => {
    const bill = '0190f1d2-0000-7000-8000-00000000b009';
    const other = '0190f1d2-0000-7000-8000-00000000b409';
    open(
      vendorDeposit.draft({
        duplicates: [
          { id: bill, draft_code: 'DRAFT-0009', status: 'DRAFT', kind: 'AP_BILL' },
          { id: other, draft_code: 'DRAFT-0010', status: 'DRAFT', kind: 'VENDOR_DEPOSIT' },
        ],
      }),
    );

    const alert = await screen.findByRole('alert');

    expect(
      within(alert)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([`/purchasing/bills/${bill}`, `/purchasing/deposits/${other}`]);
    // Each kind numbers its drafts from 1, so the code alone would not say which document.
    expect(within(alert).getByRole('link', { name: /DRAFT-0009/ })).toHaveTextContent(
      'Tagihan Vendor DRAFT-0009 (Draf)',
    );
    expect(within(alert).getByRole('link', { name: /DRAFT-0010/ })).toHaveTextContent(
      'Uang Muka Vendor DRAFT-0010 (Draf)',
    );
  });

  it('tidak menjanjikan diskon pelunasan Termin, yang tidak diberikan pada uang muka', async () => {
    const draft = vendorDeposit.draft();
    open({
      ...draft,
      billed_vendor: {
        ...draft.billed_vendor,
        payment_term: { net_days: 30, discount_percent: '2', discount_days: 10 },
      },
    });

    expect(await screen.findByText(text.paymentTermNet(30))).toBeInTheDocument();
    expect(screen.queryByText(text.paymentTermDiscount('2', 10, 30))).not.toBeInTheDocument();
  });

  it('menawarkan Buat Pembayaran selama belum lunas', async () => {
    const posted = vendorDeposit.posted({
      settlement: { outstanding: '10900000', status: 'UNPAID', payments: [], pending_payments: [] },
    });
    open(posted);

    expect(
      await screen.findByRole('link', { name: messages.vendorPayments.createFromBill }),
    ).toHaveAttribute('href', `/purchasing/payments/new?vendor_deposit_id=${posted.id}`);
  });

  it('tampil Lunas dengan pembayarannya, tanpa Buat Pembayaran', async () => {
    const payment = '0190f1d2-0000-7000-8000-00000000b101';
    open(
      vendorDeposit.posted({
        settlement: {
          outstanding: '0',
          status: 'PAID',
          pending_payments: [],
          payments: [
            {
              vendor_payment_id: payment,
              number: 'BKK/2026/03/0001',
              document_date: '2026-03-20',
              settled: '10900000',
            },
          ],
        },
      }),
    );

    expect(await screen.findByText(messages.settlement.status.PAID)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /BKK\/2026\/03\/0001/ })).toHaveAttribute(
      'href',
      `/purchasing/payments/${payment}`,
    );
    expect(
      screen.queryByRole('link', { name: messages.vendorPayments.createFromBill }),
    ).not.toBeInTheDocument();
  });
});

describe('Sisa uang muka di Detail Uang Muka Vendor', () => {
  const bill = '0190f1d2-0000-7000-8000-00000000b001';
  const used = () =>
    vendorDeposit.posted({
      balance: {
        remaining: '4000000',
        uses: [
          {
            ap_bill_id: bill,
            number: 'TV/2026/03/0001',
            posting_date: '2026-03-20',
            amount: '6000000',
          },
        ],
      },
    });

  it('menampilkan sisanya dan tagihan yang memotongnya', async () => {
    open(used());
    await screen.findByRole('heading', { name: cycle.detailTitle('UMV/2026/03/0001') });

    expect(figure(text.depositRemainingLabel)).toHaveTextContent('4.000.000,00');
    const link = screen.getByRole('link', { name: 'TV/2026/03/0001' });
    expect(link).toHaveAttribute('href', `/purchasing/bills/${bill}`);
    expect(screen.getByText(amountText('6.000.000,00'))).toBeInTheDocument();
  });

  it('tidak membatalkan uang muka yang sudah dipotong tagihan, dan menunjuk tagihannya', async () => {
    open(used());
    await screen.findByRole('heading', { name: cycle.detailTitle('UMV/2026/03/0001') });

    await chooseAction(userEvent.setup(), cycle.void);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(text.voidUsedTitle);
    expect(within(dialog).getByRole('link', { name: 'TV/2026/03/0001' })).toBeInTheDocument();
  });
});
