import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { cycleText, openingReceivables } from '../lib/sourceDocuments';
import { admin, openingReceivableReader, signedInAs } from '../test/auth';
import { amountText } from '../test/amount';
import { confirmPosting } from '../test/cycle';
import { openingReceivable } from '../test/documents';
import { openingEquity, receivables } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { figure, head } from '../test/sheet';

const text = messages.openingReceivables;
const shared = messages.documentForm;
const cycle = cycleText(openingReceivables);
const documentId = openingReceivable.draft().id;

function lineRow(invoiceNumber: string): HTMLElement {
  const tr = screen.getByText(invoiceNumber).closest('tr');
  if (tr === null) {
    throw new Error(`no line ${invoiceNumber}`);
  }
  return tr;
}

describe('Detail Saldo Awal Piutang', () => {
  it('menampilkan tanggal, catatan, setiap faktur lama, dan total', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/opening-receivables/{openingReceivableId}', ({ response }) =>
        response(200).json(openingReceivable.draft({ notes: 'Go-live Januari' })),
      ),
    );
    renderApp(`/sales/opening-receivables/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.getByText('1 Jan 2026')).toBeInTheDocument();
    expect(screen.getByText('Go-live Januari')).toBeInTheDocument();
    expect(screen.getByText(text.currencyValue('IDR', '1'))).toBeInTheDocument();
    const first = within(lineRow('INV-2025/0412'));
    expect(first.getByText('SINAR — PT Sinar Jaya')).toBeInTheDocument();
    expect(first.getByText(`${text.invoiceDateLabel}: 20 Nov 2025`)).toBeInTheDocument();
    expect(first.getByText('20 Des 2025')).toBeInTheDocument();
    expect(first.getByText(amountText('13.320.000,00'))).toBeInTheDocument();
    expect(first.getByText(amountText('240.000,00'))).toBeInTheDocument();
    const second = within(lineRow('FP-0099'));
    expect(second.getByText('BUDI — CV Budi')).toBeInTheDocument();
    expect(second.getByText(amountText('5.000.000,50'))).toBeInTheDocument();
    expect(screen.getByRole('status', { name: text.totalLabel })).toHaveTextContent(
      '18.320.000,50',
    );
  });

  it('membaca Total dan jumlah faktur di kepala, tanpa satu nama Pelanggan', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/opening-receivables/{openingReceivableId}', ({ response }) =>
        response(200).json(openingReceivable.draft()),
      ),
    );
    renderApp(`/sales/opening-receivables/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(figure(text.totalLabel)).toHaveTextContent('18.320.000,50');
    expect(figure(text.lineCountLabel)).toHaveTextContent('2');
    expect(figure(messages.settlement.outstandingLabel)).not.toBeInTheDocument();
    expect(head().queryByText(/SINAR/)).not.toBeInTheDocument();
  });

  it('mencoret Total Saldo Awal Piutang yang Dibatalkan', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/opening-receivables/{openingReceivableId}', ({ response }) =>
        response(200).json(openingReceivable.voided()),
      ),
    );
    renderApp(`/sales/opening-receivables/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('SAP/2026/0001') });

    expect(
      within(figure(text.totalLabel) ?? document.body).getByRole('deletion'),
    ).toHaveTextContent('18.320.000,50');
  });

  it('memposting lalu menampilkan satu debit Piutang Usaha per faktur lama dan kredit Ekuitas Saldo Awal', async () => {
    const submitted = openingReceivable.submitted();
    const posted = openingReceivable.posted();
    server.use(
      signedInAs(admin),
      http.get('/api/v1/opening-receivables/{openingReceivableId}', ({ response }) =>
        response(200).json(submitted),
      ),
      http.post('/api/v1/opening-receivables/{openingReceivableId}/post', ({ response }) =>
        response(200).json(posted),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/opening-receivables/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    await confirmPosting(user);

    expect(
      await screen.findByRole('heading', { name: cycle.detailTitle('SAP/2026/0001') }),
    ).toBeInTheDocument();
    const entry = within(screen.getByRole('region', { name: cycle.journalEntryTitle }));
    expect(
      entry.getAllByRole('link', { name: shared.refLabel(receivables.code, receivables.name) }),
    ).toHaveLength(2);
    expect(entry.getByText('SINAR INV-2025/0412')).toBeInTheDocument();
    expect(entry.getByText('BUDI FP-0099')).toBeInTheDocument();
    expect(
      entry.getByRole('link', { name: shared.refLabel(openingEquity.code, openingEquity.name) }),
    ).toBeInTheDocument();
  });

  it('tidak menawarkan ubah kepada User tanpa opening_receivable.create', async () => {
    server.use(
      signedInAs(openingReceivableReader),
      http.get('/api/v1/opening-receivables/{openingReceivableId}', ({ response }) =>
        response(200).json(openingReceivable.draft()),
      ),
    );
    renderApp(`/sales/opening-receivables/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByRole('link', { name: cycle.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
  });
});
