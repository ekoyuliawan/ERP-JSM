import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { cashTransfers, cycleText } from '../lib/sourceDocuments';
import { admin, cashTransferReader, signedInAs } from '../test/auth';
import { confirmPosting } from '../test/cycle';
import { cashTransfer } from '../test/documents';
import { bankBca, bankCharges, cash } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.cashTransfers;
const shared = messages.documentForm;
const cycle = cycleText(cashTransfers);
const documentId = cashTransfer.draft().id;

function serving(current: ReturnType<typeof cashTransfer.draft>) {
  return http.get('/api/v1/cash-transfers/{cashTransferId}', ({ response }) =>
    response(200).json(current),
  );
}

describe('Detail Transfer Kas/Bank', () => {
  it('menampilkan kedua rekening, nominal, biaya beserta penanggungnya, dan apa yang keluar dan diterima', async () => {
    server.use(
      signedInAs(admin),
      serving(cashTransfer.draft({ notes: 'Penarikan untuk kas kecil' })),
    );
    renderApp(`/cash-bank/transfers/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.getByText('BCA — Bank BCA Operasional')).toBeInTheDocument();
    expect(screen.getByText('KAS — Kas Kecil')).toBeInTheDocument();
    expect(screen.getByText('10 Des 2026')).toBeInTheDocument();
    expect(screen.getByText('TRF-001')).toBeInTheDocument();
    expect(screen.getByText('Penarikan untuk kas kecil')).toBeInTheDocument();
    expect(
      screen.getByText(shared.refLabel(bankCharges.code, bankCharges.name)),
    ).toBeInTheDocument();
    expect(screen.getByText('6.500,00')).toBeInTheDocument();
    expect(screen.getByText(text.feeBearer.SOURCE)).toBeInTheDocument();
    expect(screen.getByLabelText(text.outflowLabel)).toHaveTextContent('1.006.500,00');
    expect(screen.getByLabelText(text.inflowLabel)).toHaveTextContent('1.000.000,00');
  });

  it('memposting lalu menampilkan Entri Jurnal: tujuan didebit, biaya didebit, asal dikredit', async () => {
    const posted = cashTransfer.posted();
    server.use(
      signedInAs(admin),
      serving(cashTransfer.submitted()),
      http.post('/api/v1/cash-transfers/{cashTransferId}/post', ({ response }) =>
        response(200).json(posted),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/cash-bank/transfers/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    await confirmPosting(user);

    expect(
      await screen.findByRole('heading', { name: cycle.detailTitle('TRF/BCA/2026/12/0001') }),
    ).toBeInTheDocument();
    const entry = within(screen.getByRole('region', { name: cycle.journalEntryTitle }));
    const rowOf = (name: string) =>
      entry.getByRole('link', { name }).closest('tr') ?? document.body;
    expect(rowOf(shared.refLabel(cash.code, cash.name))).toHaveTextContent('1.000.000,00');
    expect(rowOf(shared.refLabel(bankCharges.code, bankCharges.name))).toHaveTextContent(
      '6.500,00',
    );
    expect(rowOf(shared.refLabel(bankBca.code, bankBca.name))).toHaveTextContent('1.006.500,00');
  });

  it('menampilkan penolakan saldo minus rekening tujuan saat Void sebagai penolakan, bukan konflik versi', async () => {
    const message =
      'saldo Rekening Kas/Bank KAS menjadi negatif mulai tanggal 2026-12-12, kurang 600000';
    server.use(
      signedInAs(admin),
      serving(cashTransfer.posted()),
      http.post('/api/v1/cash-transfers/{cashTransferId}/void', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'CASH_BALANCE_NEGATIVE',
          errors: [
            { field: 'destination_cash_account_id', code: 'CASH_BALANCE_NEGATIVE', message },
          ],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/cash-bank/transfers/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('TRF/BCA/2026/12/0001') });

    await user.click(screen.getByRole('button', { name: cycle.void }));
    const dialog = await screen.findByRole('dialog', {
      name: cycle.voidTitle('TRF/BCA/2026/12/0001'),
    });
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah tujuan');
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    expect(await within(dialog).findByText(message)).toBeInTheDocument();
    expect(within(dialog).queryByText(cycle.conflict)).not.toBeInTheDocument();
  });

  it('tidak menawarkan ubah kepada User tanpa cash_transfer.create', async () => {
    server.use(signedInAs(cashTransferReader), serving(cashTransfer.draft()));
    renderApp(`/cash-bank/transfers/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByRole('link', { name: cycle.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
  });
});
