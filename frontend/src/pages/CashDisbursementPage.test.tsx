import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { cycleText, cashDisbursements } from '../lib/sourceDocuments';
import { admin, cashDisbursementReader, signedInAs } from '../test/auth';
import { cashDisbursement } from '../test/documents';
import { bankBca, rent } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.cashDisbursements;
const shared = messages.documentForm;
const cycle = cycleText(cashDisbursements);
const documentId = cashDisbursement.draft().id;

function serving(current: ReturnType<typeof cashDisbursement.draft>) {
  return http.get('/api/v1/cash-disbursements/{cashDisbursementId}', ({ response }) =>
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

describe('Detail Kas Keluar', () => {
  it('menampilkan rekening, penerima, setiap baris dengan sisinya, dan total bersih', async () => {
    server.use(signedInAs(admin), serving(cashDisbursement.draft({ notes: 'Termin akhir' })));
    renderApp(`/cash-bank/disbursements/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.getByText('BCA — Bank BCA Operasional')).toBeInTheDocument();
    expect(screen.getByText('10 Des 2026')).toBeInTheDocument();
    expect(screen.getByText('PT Graha Sewa')).toBeInTheDocument();
    expect(screen.getByText('CEK-001')).toBeInTheDocument();
    expect(screen.getByText('Termin akhir')).toBeInTheDocument();
    const rentLine = within(lineRow('Sewa Desember'));
    expect(rentLine.getByText(shared.refLabel('6201', 'Beban Sewa'))).toBeInTheDocument();
    expect(rentLine.getByText(text.side.DEBIT)).toBeInTheDocument();
    expect(rentLine.getByText('1.500.000,50')).toBeInTheDocument();
    const discount = within(lineRow('Potongan sewa'));
    expect(discount.getByText(text.side.CREDIT)).toBeInTheDocument();
    expect(discount.getByText('500.000,00')).toBeInTheDocument();
    expect(within(lineRow(text.netTotalLabel)).getByText('1.000.000,50')).toBeInTheDocument();
  });

  it('memposting lalu menampilkan Entri Jurnal bernomor dokumen yang mengkredit Akun rekeningnya sebesar total bersih', async () => {
    const posted = cashDisbursement.posted();
    server.use(
      signedInAs(admin),
      serving(cashDisbursement.submitted()),
      http.post('/api/v1/cash-disbursements/{cashDisbursementId}/post', ({ response }) =>
        response(200).json(posted),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/cash-bank/disbursements/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    await user.click(screen.getByRole('button', { name: cycle.post }));

    expect(
      await screen.findByRole('heading', { name: cycle.detailTitle('BKK/BCA/2026/12/0001') }),
    ).toBeInTheDocument();
    const entry = within(screen.getByRole('region', { name: cycle.journalEntryTitle }));
    expect(
      entry.getAllByRole('link', { name: shared.refLabel(rent.code, rent.name) }),
    ).toHaveLength(2);
    const bank = entry.getByRole('link', { name: shared.refLabel(bankBca.code, bankBca.name) });
    expect(bank.closest('tr')).toHaveTextContent('1.000.000,50');
    expect(screen.getByRole('link', { name: messages.reports.print })).toHaveAttribute(
      'href',
      `/print/cash-bank/disbursements/${documentId}`,
    );
  });

  it('menampilkan penolakan saldo minus saat Posting sebagai penolakan, bukan konflik versi', async () => {
    const message =
      'saldo Rekening Kas/Bank BCA menjadi negatif mulai tanggal 2026-12-10, kurang 500000';
    server.use(
      signedInAs(admin),
      serving(cashDisbursement.submitted()),
      http.post('/api/v1/cash-disbursements/{cashDisbursementId}/post', ({ response }) =>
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
    renderApp(`/cash-bank/disbursements/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    await user.click(screen.getByRole('button', { name: cycle.post }));

    expect(await screen.findByText(cycle.postRejected)).toBeInTheDocument();
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByText(cycle.conflict)).not.toBeInTheDocument();
  });

  it('menawarkan cetak hanya setelah diposting', async () => {
    server.use(signedInAs(admin), serving(cashDisbursement.submitted()));
    renderApp(`/cash-bank/disbursements/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByRole('link', { name: messages.reports.print })).not.toBeInTheDocument();
  });

  it('tidak menawarkan ubah kepada User tanpa cash_disbursement.create', async () => {
    server.use(signedInAs(cashDisbursementReader), serving(cashDisbursement.draft()));
    renderApp(`/cash-bank/disbursements/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByRole('link', { name: cycle.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
  });
});
