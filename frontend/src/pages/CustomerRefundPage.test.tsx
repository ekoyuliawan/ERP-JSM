import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { RefundCreditSource } from '../lib/api/client';
import { messages } from '../lib/messages';
import { customerRefunds, cycleText } from '../lib/sourceDocuments';
import { admin, customerRefundReader, signedInAs } from '../test/auth';
import { confirmPosting } from '../test/cycle';
import { customerRefund } from '../test/documents';
import { bankBca, receivables } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.customerRefunds;
const shared = messages.documentForm;
const cycle = cycleText(customerRefunds);
const documentId = customerRefund.draft().id;

/** Posted, so it names what it drew: 400.000 of the older receipt, 100.000 of the newer source, a Nota Kredit. */
const drawn: RefundCreditSource[] = [
  {
    kind: 'CUSTOMER_PAYMENT',
    document_id: '0190f1d2-0000-7000-8000-00000000f311',
    number: 'PP/BCA/2026/11/0003',
    amount: '400000',
  },
  {
    kind: 'CREDIT_NOTE',
    document_id: '0190f1d2-0000-7000-8000-00000000f312',
    number: 'NK/2026/12/0001',
    amount: '100000',
  },
];

function serving(current: ReturnType<typeof customerRefund.draft>) {
  return http.get('/api/v1/customer-refunds/{customerRefundId}', ({ response }) =>
    response(200).json(current),
  );
}

describe('Detail Pengembalian Dana Pelanggan', () => {
  it('menampilkan Pelanggan, rekening, tanggal, nominal, referensi, dan catatan', async () => {
    server.use(signedInAs(admin), serving(customerRefund.draft({ notes: 'Atas permintaan' })));
    renderApp(`/sales/customer-refunds/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.getByText(shared.refLabel('SINAR', 'PT Sinar Jaya'))).toBeInTheDocument();
    expect(screen.getByText('BCA — Bank BCA Operasional')).toBeInTheDocument();
    expect(screen.getByText('10 Des 2026')).toBeInTheDocument();
    expect(screen.getByText('500.000,00')).toBeInTheDocument();
    expect(screen.getByText('TRF-RFD-001')).toBeInTheDocument();
    expect(screen.getByText('Atas permintaan')).toBeInTheDocument();
    // A Draf has drawn nothing yet.
    expect(screen.queryByRole('region', { name: text.creditSourcesTitle })).not.toBeInTheDocument();
  });

  it('memposting lalu menampilkan Entri Jurnal dan penerimaan yang kreditnya diambil, dari yang tertua', async () => {
    server.use(
      signedInAs(admin),
      serving(customerRefund.submitted()),
      http.post('/api/v1/customer-refunds/{customerRefundId}/post', ({ response }) =>
        response(200).json(customerRefund.posted({ credit_sources: drawn })),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-refunds/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    await confirmPosting(user);

    expect(
      await screen.findByRole('heading', { name: cycle.detailTitle('PDP/BCA/2026/12/0001') }),
    ).toBeInTheDocument();
    const entry = within(screen.getByRole('region', { name: cycle.journalEntryTitle }));
    const rowOf = (name: string) =>
      entry.getByRole('link', { name }).closest('tr') ?? document.body;
    expect(rowOf(shared.refLabel(receivables.code, receivables.name))).toHaveTextContent(
      '500.000,00',
    );
    expect(rowOf(shared.refLabel(bankBca.code, bankBca.name))).toHaveTextContent('500.000,00');
    const sources = within(screen.getByRole('region', { name: text.creditSourcesTitle }));
    const sourceRows = sources.getAllByRole('row');
    expect(sourceRows[1]).toHaveTextContent('PP/BCA/2026/11/0003');
    expect(sourceRows[1]).toHaveTextContent('400.000,00');
    expect(sourceRows[1]).toHaveTextContent(text.creditSourceKind.CUSTOMER_PAYMENT);
    expect(sourceRows[2]).toHaveTextContent('NK/2026/12/0001');
    expect(sourceRows[2]).toHaveTextContent(text.creditSourceKind.CREDIT_NOTE);
    expect(sourceRows[2]).toHaveTextContent('100.000,00');
  });

  it('menampilkan penolakan Kredit Pelanggan tidak cukup saat Ajukan sebagai penolakan, bukan konflik versi', async () => {
    const message = 'Kredit Pelanggan tersedia pada 2026-12-10 hanya 300000';
    server.use(
      signedInAs(admin),
      serving(customerRefund.draft()),
      http.post('/api/v1/customer-refunds/{customerRefundId}/submit', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'CUSTOMER_CREDIT_INSUFFICIENT',
          errors: [{ field: 'amount', code: 'CUSTOMER_CREDIT_INSUFFICIENT', message }],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-refunds/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    await user.click(screen.getByRole('button', { name: cycle.submit }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByText(cycle.conflict)).not.toBeInTheDocument();
  });

  it('tidak menawarkan ubah kepada User tanpa customer_refund.create', async () => {
    server.use(signedInAs(customerRefundReader), serving(customerRefund.draft()));
    renderApp(`/sales/customer-refunds/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByRole('link', { name: cycle.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
  });
});
