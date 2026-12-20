import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { creditNotes, cycleText } from '../lib/sourceDocuments';
import { admin, creditNoteReader, signedInAs } from '../test/auth';
import { creditNote } from '../test/documents';
import { bpo, receivables, ppnOut, revenue } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.creditNotes;
const shared = messages.documentForm;
const cycle = cycleText(creditNotes);
const documentId = creditNote.draft().id;

function lineRow(description: RegExp): HTMLElement {
  const tr = screen.getByText(description).closest('tr');
  if (tr === null) {
    throw new Error(`no line ${String(description)}`);
  }
  return tr;
}

describe('Detail Nota Kredit', () => {
  it('menampilkan Pelanggan, faktur, alasan, nota pembeli, baris, dan total', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(
          creditNote.draft({
            buyer_note_number: 'NP-0042',
            buyer_note_date: '2026-03-19',
            notes: 'Disepakati dengan pembeli',
          }),
        ),
      ),
    );
    renderApp(`/sales/credit-notes/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.getByText('SINAR — PT Sinar Jaya')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'INV/2026/03/0001' })).toBeInTheDocument();
    expect(screen.getByText('20 Mar 2026')).toBeInTheDocument();
    expect(screen.getByText('Jasa dibatalkan sebagian')).toBeInTheDocument();
    expect(screen.getByText('NP-0042')).toBeInTheDocument();
    expect(screen.getByText('19 Mar 2026')).toBeInTheDocument();
    expect(screen.getByText('Disepakati dengan pembeli')).toBeInTheDocument();
    const line = within(lineRow(/1\. Jasa Outsourcing Maret/));
    expect(line.getByText('12.000.000,00')).toBeInTheDocument();
    expect(line.getByText('5.000.000,00')).toBeInTheDocument();
    expect(line.getByText('4.583.333,33')).toBeInTheDocument();
    expect(line.getByText('550.000,00')).toBeInTheDocument();
    expect(screen.getByLabelText(text.subtotalLabel)).toHaveTextContent('5.000.000,00');
    expect(screen.getByLabelText(text.dppLabel)).toHaveTextContent('4.583.333,33');
    expect(screen.getByLabelText(text.ppnLabel)).toHaveTextContent('550.000,00');
    expect(screen.getByLabelText(text.totalLabel)).toHaveTextContent('5.550.000,00');
  });

  it('memposting lalu menampilkan debit Pendapatan dan PPN Keluaran, dan kredit Piutang Usaha', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.submitted()),
      ),
      http.post('/api/v1/credit-notes/{creditNoteId}/post', ({ response }) =>
        response(200).json(creditNote.posted()),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/credit-notes/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    await user.click(screen.getByRole('button', { name: cycle.post }));

    expect(
      await screen.findByRole('heading', { name: cycle.detailTitle('NK/2026/03/0001') }),
    ).toBeInTheDocument();
    const entry = within(screen.getByRole('region', { name: cycle.journalEntryTitle }));
    expect(
      entry.getByRole('link', { name: shared.refLabel(revenue.code, revenue.name) }),
    ).toBeInTheDocument();
    expect(
      entry.getByRole('link', { name: shared.refLabel(ppnOut.code, ppnOut.name) }),
    ).toBeInTheDocument();
    expect(
      entry.getByRole('link', { name: shared.refLabel(receivables.code, receivables.name) }),
    ).toBeInTheDocument();
    expect(entry.getByText(shared.refLabel(bpo.code, bpo.name))).toBeInTheDocument();
    expect(entry.getAllByText('5.550.000,00').length).toBeGreaterThan(0);
  });

  it('tidak menawarkan ubah kepada User tanpa credit_note.create', async () => {
    server.use(
      signedInAs(creditNoteReader),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.draft()),
      ),
    );
    renderApp(`/sales/credit-notes/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByRole('link', { name: cycle.edit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: cycle.submit })).not.toBeInTheDocument();
  });
});
