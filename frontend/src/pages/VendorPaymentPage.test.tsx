import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { VendorPayment } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, vendorPayments } from '../lib/sourceDocuments';
import { amountText } from '../test/amount';
import { admin, signedInAs } from '../test/auth';
import { vendorPayment } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { figure } from '../test/sheet';

const text = messages.vendorPayments;
const shared = messages.documentForm;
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

  it('menawarkan Cetak setelah diposting', async () => {
    const posted = vendorPayment.posted();
    await open(posted);

    expect(screen.getByRole('link', { name: messages.reports.print })).toHaveAttribute(
      'href',
      `/print/purchasing/payments/${posted.id}`,
    );
  });
});
