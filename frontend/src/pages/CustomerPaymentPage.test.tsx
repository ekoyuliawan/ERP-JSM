import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { cycleText, customerPayments } from '../lib/sourceDocuments';
import { admin, customerPaymentReader, signedInAs, without } from '../test/auth';
import { chooseAction, confirmPosting } from '../test/cycle';
import { customerPayment } from '../test/documents';
import { amountText } from '../test/amount';
import { bankBca, receivables } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { aside, figure, head } from '../test/sheet';

const text = messages.customerPayments;
const shared = messages.documentForm;
const cycle = cycleText(customerPayments);
const checks = messages.documentChecks;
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
  it('mencatat faktur yang juga diterima penerimaan lain di Perlu diperiksa', async () => {
    const [first, second] = customerPayment.draft().allocations;
    if (first === undefined || second === undefined) {
      throw new Error('the fixture settles two invoices');
    }
    const other = '0190f1d2-0000-7000-8000-00000000f105';
    const claim = {
      customer_payment_id: other,
      draft_code: 'DRAFT-0005',
      approved: true,
      settled: '600000',
    };
    server.use(
      signedInAs(admin),
      serve(
        customerPayment.submitted({
          allocations: [
            { ...first, outstanding: '600000', pending_payments: [claim] },
            {
              ...second,
              outstanding: '900000',
              pending_payments: [{ ...claim, approved: false, settled: '100000' }],
            },
          ],
        }),
      ),
    );
    renderApp(`/sales/customer-payments/${documentId}`);

    const card = await screen.findByRole('region', { name: checks.title });
    const items = within(card).getAllByRole('listitem');
    const urgent = items.find((item) =>
      item.textContent.includes(text.claims.over('INV/2026/12/0001')),
    );
    expect(urgent).toHaveTextContent(text.claims.overOutstandingOf('600.000,00'));
    expect(urgent).toHaveTextContent(
      `DRAFT-0005 ${checks.claimRest(messages.sourceDocument('').approvedLabel, '600.000,00')}`,
    );
    const minor = items.find((item) =>
      item.textContent.includes(text.claims.alsoElsewhere('INV-2025/0412')),
    );
    expect(minor).not.toHaveTextContent(text.claims.overOutstandingOf('900.000,00'));
    expect(within(card).getAllByRole('link', { name: 'DRAFT-0005' })[0]).toHaveAttribute(
      'href',
      `/sales/customer-payments/${other}`,
    );
  });

  it('menampilkan Pelanggan, rekening, Tunai diterima, dan setiap faktur yang dilunasi', async () => {
    server.use(signedInAs(admin), serve(customerPayment.draft({ notes: 'Pelunasan Desember' })));
    renderApp(`/sales/customer-payments/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.getByText(shared.refLabel('SINAR', 'PT Sinar Jaya'))).toBeInTheDocument();
    expect(screen.getByText(shared.refLabel('BCA', 'Bank BCA Operasional'))).toBeInTheDocument();
    expect(screen.getByText('10 Des 2026')).toBeInTheDocument();
    expect(figure(text.cashReceivedLabel)).toHaveTextContent('1.000.000,00');
    expect(screen.getByText('TRF-001')).toBeInTheDocument();
    expect(screen.getByText('Pelunasan Desember')).toBeInTheDocument();
    expect(screen.getByText(text.currencyValue('IDR', '1'))).toBeInTheDocument();
    const sales = within(allocationRow('INV/2026/12/0001'));
    expect(sales.getByRole('link', { name: 'INV/2026/12/0001' })).toHaveAttribute(
      'href',
      `/sales/invoices/${customerPayment.draft().allocations[0]?.invoice.id ?? ''}`,
    );
    expect(sales.getByText(text.invoiceKind.SALES_INVOICE)).toBeInTheDocument();
    expect(sales.getByText(`${text.invoiceDateLabel}: 1 Des 2026`)).toBeInTheDocument();
    expect(sales.getByText('31 Des 2026')).toBeInTheDocument();
    expect(sales.getAllByText(amountText('600.000,00'))).toHaveLength(2);
    const old = within(allocationRow('INV-2025/0412'));
    // An old invoice of Saldo Awal Piutang has no page of its own to open.
    expect(old.queryByRole('link')).not.toBeInTheDocument();
    expect(old.getByText(text.invoiceKind.OPENING_RECEIVABLE)).toBeInTheDocument();
    expect(old.getAllByText(amountText('400.000,00'))).toHaveLength(2);
    expect(screen.getByRole('status', { name: text.settledTotalLabel })).toHaveTextContent(
      '1.000.000,00',
    );
  });

  it.each([
    ['menautkan uang muka yang dilunasi', admin, true],
    [
      'menulis uang muka yang dilunasi tanpa tautan bagi User yang tidak boleh membukanya',
      without(admin, 'customer_deposit.read'),
      false,
    ],
  ])('%s', async (_, me, linked) => {
    const [first] = customerPayment.draft().allocations;
    if (first === undefined) {
      throw new Error('the draft has no allocation');
    }
    const invoice = {
      ...first.invoice,
      kind: 'CUSTOMER_DEPOSIT' as const,
      number: 'UMP/2026/12/0001',
    };
    server.use(
      signedInAs(me),
      serve(customerPayment.draft({ allocations: [{ ...first, invoice }] })),
    );
    renderApp(`/sales/customer-payments/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    const row = within(allocationRow('UMP/2026/12/0001'));
    expect(row.getByText('UMP/2026/12/0001')).toBeInTheDocument();
    const link = row.queryByRole('link', { name: 'UMP/2026/12/0001' });
    expect(link?.getAttribute('href')).toBe(linked ? `/sales/deposits/${invoice.id}` : undefined);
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
    expect(figure(text.overpaymentLabel)).toHaveTextContent('150.000,00');
  });

  it('menyebut Lebih bayar di konfirmasi Posting hanya bila ada', async () => {
    const ask = async (overpayment: string) => {
      server.use(signedInAs(admin), serve(customerPayment.submitted({ overpayment })));
      const { unmount } = renderApp(`/sales/customer-payments/${documentId}`);
      await userEvent.click(await screen.findByRole('button', { name: cycle.post }));
      const said = (await screen.findByRole('dialog')).textContent;
      unmount();
      return said;
    };

    expect(await ask('150000')).toContain(`${text.overpaymentLabel}150.000,00`);
    expect(await ask('0')).not.toContain(text.overpaymentLabel);
  });

  it('membaca Tunai diterima dan Total dilunasi di kepala, tanpa Lebih bayar bila tidak ada', async () => {
    server.use(signedInAs(admin), serve(customerPayment.draft()));
    renderApp(`/sales/customer-payments/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(head().getByText(shared.refLabel('SINAR', 'PT Sinar Jaya'))).toBeInTheDocument();
    expect(figure(text.cashReceivedLabel)).toHaveTextContent('1.000.000,00');
    expect(figure(text.settledTotalLabel)).toHaveTextContent('1.000.000,00');
    expect(figure(text.overpaymentLabel)).not.toBeInTheDocument();
  });

  it('mencoret Tunai diterima penerimaan yang Dibatalkan, dan menaruh Jejak Dokumen di samping', async () => {
    server.use(signedInAs(admin), serve(customerPayment.voided()));
    renderApp(`/sales/customer-payments/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('PP/BCA/2026/12/0001') });

    expect(
      within(figure(text.cashReceivedLabel) ?? document.body).getByRole('deletion'),
    ).toHaveTextContent('1.000.000,00');
    expect(aside().getByRole('region', { name: cycle.trailTitle })).toBeInTheDocument();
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

    await chooseAction(user, cycle.void);
    const dialog = await screen.findByRole('dialog');
    await user.type(
      within(dialog).getByLabelText(messages.voidForm.reasonLabel),
      'Salah Pelanggan',
    );
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    expect(
      await within(dialog).findByText(/Saldo Rekening Kas\/Bank BCA akan menjadi negatif/),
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

    await chooseAction(user, cycle.void);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah nilai');
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    expect(await within(dialog).findByText(/Nota Kredit NK\/2026\/03\/0001/)).toBeInTheDocument();
  });
});
