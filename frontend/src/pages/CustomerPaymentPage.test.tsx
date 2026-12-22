import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { cycleText, customerPayments } from '../lib/sourceDocuments';
import { admin, customerPaymentReader, signedInAs } from '../test/auth';
import { confirmPosting } from '../test/cycle';
import { customerPayment } from '../test/documents';
import { bankBca, receivables } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.customerPayments;
const shared = messages.documentForm;
const cycle = cycleText(customerPayments);
const documentId = customerPayment.draft().id;

function allocationRow(invoiceNumber: string): HTMLElement {
  const tr = screen.getByText(new RegExp(invoiceNumber)).closest('tr');
  if (tr === null) {
    throw new Error(`no allocation ${invoiceNumber}`);
  }
  return tr;
}

function serve(current: ReturnType<typeof customerPayment.draft>) {
  return http.get('/api/v1/customer-payments/{customerPaymentId}', ({ response }) =>
    response(200).json(current),
  );
}

describe('Detail Penerimaan Pelanggan', () => {
  it('menampilkan Pelanggan, rekening, Tunai diterima, dan setiap faktur yang dilunasi', async () => {
    server.use(signedInAs(admin), serve(customerPayment.draft({ notes: 'Pelunasan Desember' })));
    renderApp(`/sales/customer-payments/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.getByText(shared.refLabel('SINAR', 'PT Sinar Jaya'))).toBeInTheDocument();
    expect(screen.getByText(shared.refLabel('BCA', 'Bank BCA Operasional'))).toBeInTheDocument();
    expect(screen.getByText('10 Des 2026')).toBeInTheDocument();
    expect(
      screen.getByText(text.cashReceivedLabel).closest('.ant-descriptions-item'),
    ).toHaveTextContent('1.000.000,00');
    expect(screen.getByText('TRF-001')).toBeInTheDocument();
    expect(screen.getByText('Pelunasan Desember')).toBeInTheDocument();
    expect(screen.getByText(text.currencyValue('IDR', '1'))).toBeInTheDocument();
    const sales = within(allocationRow('INV/2026/12/0001'));
    expect(
      sales.getByText(`INV/2026/12/0001 (${text.invoiceKind.SALES_INVOICE})`),
    ).toBeInTheDocument();
    expect(sales.getByText('1 Des 2026')).toBeInTheDocument();
    expect(sales.getByText('31 Des 2026')).toBeInTheDocument();
    expect(sales.getAllByText('600.000,00')).toHaveLength(2);
    const old = within(allocationRow('INV-2025/0412'));
    expect(
      old.getByText(`INV-2025/0412 (${text.invoiceKind.OPENING_RECEIVABLE})`),
    ).toBeInTheDocument();
    expect(old.getAllByText('400.000,00')).toHaveLength(2);
    expect(screen.getByLabelText(text.settledTotalLabel)).toHaveTextContent('1.000.000,00');
  });

  it('menampilkan Diskon pelunasan dan PPh 23 yang dipotong Pelanggan di samping Tunai tiap faktur', async () => {
    const draft = customerPayment.draft();
    const [first, second] = draft.allocations;
    if (first === undefined || second === undefined) {
      throw new Error('the fixture has two allocations');
    }
    server.use(
      signedInAs(admin),
      serve({
        ...draft,
        cash_received: '980000',
        allocations: [
          { ...first, cash: '560000', discount: '20000', pph23_withheld: '20000' },
          second,
        ],
        total_settled: '1000000',
      }),
    );
    renderApp(`/sales/customer-payments/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    const cells = within(allocationRow('INV/2026/12/0001'))
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells.slice(-5)).toEqual(['560.000,00', '20.000,00', '20.000,00', '0,00', '600.000,00']);
    expect(screen.getByRole('columnheader', { name: text.discountLabel })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: text.pph23Label })).toBeInTheDocument();
  });

  it('menampilkan Kredit dipakai di samping Tunai tiap faktur dan Lebih bayar yang menjadi Kredit Pelanggan', async () => {
    const draft = customerPayment.draft();
    const [first, second] = draft.allocations;
    if (first === undefined || second === undefined) {
      throw new Error('the fixture has two allocations');
    }
    // 300.000 of the first invoice is settled with credit, and 150.000 of the 650.000 received is overpaid.
    server.use(
      signedInAs(admin),
      serve({
        ...draft,
        cash_received: '650000',
        allocations: [
          { ...first, cash: '300000', credit_used: '300000' },
          { ...second, cash: '200000', settled: '200000' },
        ],
        total_settled: '800000',
        overpayment: '150000',
      }),
    );
    renderApp(`/sales/customer-payments/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.getByRole('columnheader', { name: text.creditUsedLabel })).toBeInTheDocument();
    const cells = within(allocationRow('INV/2026/12/0001'))
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells.slice(-2)).toEqual(['300.000,00', '600.000,00']);
    expect(
      screen.getByText(text.overpaymentLabel).closest('.ant-descriptions-item'),
    ).toHaveTextContent('150.000,00');
  });

  it('memposting lalu menampilkan Debit rekening dan Kredit Piutang Usaha, dan menawarkan cetak', async () => {
    const posted = customerPayment.posted();
    server.use(
      signedInAs(admin),
      serve(customerPayment.submitted()),
      http.post('/api/v1/customer-payments/{customerPaymentId}/post', ({ response }) =>
        response(200).json(posted),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-payments/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
    expect(screen.queryByRole('link', { name: messages.reports.print })).not.toBeInTheDocument();

    await confirmPosting(user);

    expect(
      await screen.findByRole('heading', { name: cycle.detailTitle('PP/BCA/2026/12/0001') }),
    ).toBeInTheDocument();
    const entry = within(screen.getByRole('region', { name: cycle.journalEntryTitle }));
    expect(
      entry.getByRole('link', { name: shared.refLabel(bankBca.code, bankBca.name) }),
    ).toBeInTheDocument();
    expect(
      entry.getByRole('link', { name: shared.refLabel(receivables.code, receivables.name) }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: messages.reports.print })).toHaveAttribute(
      'href',
      `/print/sales/customer-payments/${documentId}`,
    );
  });

  it('menampilkan alasan yang menolak void karena saldo rekening akan negatif', async () => {
    server.use(
      signedInAs(admin),
      serve(customerPayment.posted()),
      http.post('/api/v1/customer-payments/{customerPaymentId}/void', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'CASH_BALANCE_NEGATIVE',
          errors: [
            {
              field: 'cash_account_id',
              code: 'CASH_BALANCE_NEGATIVE',
              message: 'saldo Rekening Kas/Bank BCA akan menjadi negatif',
            },
          ],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-payments/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('PP/BCA/2026/12/0001') });

    await user.click(screen.getByRole('button', { name: cycle.void }));
    const dialog = await screen.findByRole('dialog');
    await user.type(
      within(dialog).getByLabelText(messages.voidForm.reasonLabel),
      'Salah Pelanggan',
    );
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    expect(
      await within(dialog).findByText(/saldo Rekening Kas\/Bank BCA akan menjadi negatif/),
    ).toBeInTheDocument();
  });

  it('tidak menawarkan ubah kepada User tanpa customer_payment.create', async () => {
    server.use(signedInAs(customerPaymentReader), serve(customerPayment.draft()));
    renderApp(`/sales/customer-payments/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByRole('link', { name: cycle.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
  });

  it('menampilkan di dialog Void Nota Kredit yang harus di-void lebih dulu', async () => {
    server.use(
      signedInAs(admin),
      serve(customerPayment.posted()),
      http.post('/api/v1/customer-payments/{customerPaymentId}/void', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'WITHHOLDING_CERTIFICATE_CORRECTED',
          errors: [
            {
              field: 'withholding_certificates',
              code: 'WITHHOLDING_CERTIFICATE_CORRECTED',
              message:
                'Koreksi PPh 23 Nota Kredit NK/2026/03/0001 memperhitungkan PPh 23 penerimaan ini; void Nota Kredit itu lebih dulu',
            },
          ],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/customer-payments/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('PP/BCA/2026/12/0001') });

    await user.click(screen.getByRole('button', { name: cycle.void }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah nilai');
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    expect(await within(dialog).findByText(/Nota Kredit NK\/2026\/03\/0001/)).toBeInTheDocument();
  });
});
