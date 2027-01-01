import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { cashReceipts, cycleText } from '../lib/sourceDocuments';
import { asSentence } from '../lib/serverErrors';
import { admin, cashReceiptReader, signedInAs } from '../test/auth';
import { amountText } from '../test/amount';
import { chooseAction, confirmPosting } from '../test/cycle';
import { cashReceipt } from '../test/documents';
import { bankBca, bpo, revenue } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { figure, head } from '../test/sheet';

const text = messages.cashReceipts;
const shared = messages.documentForm;
const cycle = cycleText(cashReceipts);
const documentId = cashReceipt.draft().id;

function serving(current: ReturnType<typeof cashReceipt.draft>) {
  return http.get('/api/v1/cash-receipts/{cashReceiptId}', ({ response }) =>
    response(200).json(current),
  );
}

function lineRow(description: string): HTMLElement {
  const tr = screen.getByText(description).closest('tr');
  if (tr === null) {
    throw new Error(`no line ${description}`);
  }
  return tr;
}

describe('Detail Kas Masuk', () => {
  it('menyebut Pemberi di bawah nomor dan total bersih sebagai angka kunci', async () => {
    server.use(signedInAs(admin), serving(cashReceipt.draft()));
    renderApp(`/cash-bank/receipts/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(head().getByText('Bank BCA')).toBeInTheDocument();
    expect(figure(text.netTotalLabel)).toHaveTextContent('200.000,00');
    expect(head().getByText(messages.documentStatus.DRAFT)).toBeInTheDocument();
  });

  it('mencoret total bersih dokumen yang Dibatalkan', async () => {
    server.use(signedInAs(admin), serving(cashReceipt.voided()));
    renderApp(`/cash-bank/receipts/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('BKM/BCA/2026/12/0001') });

    const total = figure(text.netTotalLabel);
    expect(total).not.toBeNull();
    expect(within(total ?? document.body).getByRole('deletion')).toHaveTextContent('200.000,00');
  });

  it('menampilkan rekening, pemberi, setiap baris dengan sisinya, dan total bersih', async () => {
    server.use(signedInAs(admin), serving(cashReceipt.draft({ notes: 'Rekening koran Desember' })));
    renderApp(`/cash-bank/receipts/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.getByText('BCA — Bank BCA Operasional')).toBeInTheDocument();
    expect(screen.getByText('10 Des 2026')).toBeInTheDocument();
    // Once, in the strip of facts.
    expect(screen.getAllByText('Bank BCA')).toHaveLength(1);
    expect(screen.getByText(text.payerLabel)).toBeInTheDocument();
    expect(screen.getByText('REK-001')).toBeInTheDocument();
    expect(screen.getByText(text.currencyValue('IDR', '1'))).toBeInTheDocument();
    expect(screen.getByText('Rekening koran Desember')).toBeInTheDocument();
    const jasaGiro = within(lineRow('Jasa giro Desember'));
    expect(jasaGiro.getByText(shared.refLabel('4101', 'Pendapatan Jasa'))).toBeInTheDocument();
    expect(jasaGiro.getByText(text.side.CREDIT)).toBeInTheDocument();
    expect(jasaGiro.getByText(amountText('250.000,00'))).toBeInTheDocument();
    expect(jasaGiro.getByText(shared.refLabel(bpo.code, bpo.name))).toBeInTheDocument();
    const tax = within(lineRow('Pajak jasa giro'));
    expect(tax.getByText(text.side.DEBIT)).toBeInTheDocument();
    expect(tax.getByText(amountText('50.000,00'))).toBeInTheDocument();
    expect(screen.getByRole('status', { name: text.netTotalLabel })).toHaveTextContent(
      '200.000,00',
    );
  });

  it('memposting lalu menampilkan Entri Jurnal bernomor dokumen yang mendebit Akun rekeningnya sebesar total bersih', async () => {
    const posted = cashReceipt.posted();
    server.use(
      signedInAs(admin),
      serving(cashReceipt.submitted()),
      http.post('/api/v1/cash-receipts/{cashReceiptId}/post', ({ response }) =>
        response(200).json(posted),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/cash-bank/receipts/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    await confirmPosting(user);

    expect(
      await screen.findByRole('heading', { name: cycle.detailTitle('BKM/BCA/2026/12/0001') }),
    ).toBeInTheDocument();
    const entry = within(screen.getByRole('region', { name: cycle.journalEntryTitle }));
    const revenueLink = entry.getByRole('link', {
      name: shared.refLabel(revenue.code, revenue.name),
    });
    expect(revenueLink.closest('tr')).toHaveTextContent('250.000,00');
    const bank = entry.getByRole('link', { name: shared.refLabel(bankBca.code, bankBca.name) });
    expect(bank.closest('tr')).toHaveTextContent('200.000,00');
    expect(screen.getByRole('link', { name: messages.reports.print })).toHaveAttribute(
      'href',
      `/print/cash-bank/receipts/${documentId}`,
    );
  });

  it('menampilkan penolakan saldo minus saat Void sebagai penolakan, bukan konflik versi', async () => {
    const message =
      'saldo Rekening Kas/Bank BCA menjadi negatif mulai tanggal 2026-12-12, kurang 600000';
    server.use(
      signedInAs(admin),
      serving(cashReceipt.posted()),
      http.post('/api/v1/cash-receipts/{cashReceiptId}/void', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'CASH_BALANCE_NEGATIVE',
          errors: [{ field: 'cash_account_id', code: 'CASH_BALANCE_NEGATIVE', message }],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/cash-bank/receipts/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('BKM/BCA/2026/12/0001') });

    await chooseAction(user, cycle.void);
    const dialog = await screen.findByRole('dialog', {
      name: cycle.voidTitle('BKM/BCA/2026/12/0001'),
    });
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah input');
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    expect(await within(dialog).findByText(asSentence(message))).toBeInTheDocument();
    expect(within(dialog).queryByText(cycle.conflict)).not.toBeInTheDocument();
  });

  it('menawarkan cetak hanya setelah diposting', async () => {
    server.use(signedInAs(admin), serving(cashReceipt.submitted()));
    renderApp(`/cash-bank/receipts/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByRole('link', { name: messages.reports.print })).not.toBeInTheDocument();
  });

  it('tidak menawarkan ubah kepada User tanpa cash_receipt.create', async () => {
    server.use(signedInAs(cashReceiptReader), serving(cashReceipt.draft()));
    renderApp(`/cash-bank/receipts/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByRole('link', { name: cycle.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
  });
});
