import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { messages } from '../lib/messages';
import { creditNotes, cycleText } from '../lib/sourceDocuments';
import { admin, creditNoteReader, signedInAs } from '../test/auth';
import { chooseAction, confirmPosting } from '../test/cycle';
import { creditNote } from '../test/documents';
import { amountText } from '../test/amount';
import { bpo, receivables, ppnOut, revenue } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { aside, figure } from '../test/sheet';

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
    expect(
      within(aside().getByRole('region', { name: text.invoiceLabel })).getByRole('link', {
        name: 'INV/2026/03/0001',
      }),
    ).toHaveAttribute('href', `/sales/invoices/${creditNote.draft().sales_invoice.id}`);
    expect(screen.getByText('20 Mar 2026')).toBeInTheDocument();
    expect(screen.getByText('Jasa dibatalkan sebagian')).toBeInTheDocument();
    expect(screen.getByText('NP-0042')).toBeInTheDocument();
    expect(screen.getByText('19 Mar 2026')).toBeInTheDocument();
    expect(screen.getByText('Disepakati dengan pembeli')).toBeInTheDocument();
    const line = within(lineRow(/1\. Jasa Outsourcing Maret/));
    expect(line.getByText(amountText('12.000.000,00'))).toBeInTheDocument();
    expect(line.getByText(amountText('5.000.000,00'))).toBeInTheDocument();
    expect(line.getByText(amountText('4.583.333,33'))).toBeInTheDocument();
    expect(line.getByText(amountText('550.000,00'))).toBeInTheDocument();
    const total = (name: string) => screen.getByRole('status', { name });
    expect(total(text.subtotalLabel)).toHaveTextContent('5.000.000,00');
    expect(total(text.dppLabel)).toHaveTextContent('4.583.333,33');
    expect(total(text.ppnLabel)).toHaveTextContent('550.000,00');
    expect(total(text.totalLabel)).toHaveTextContent('5.550.000,00');
    expect(figure(text.totalLabel)).toHaveTextContent('5.550.000,00');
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
    // Only a posted or voided Nota Kredit has an official number to print.
    expect(screen.queryByRole('link', { name: messages.reports.print })).not.toBeInTheDocument();

    await confirmPosting(user);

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
    // The Pusat Biaya as its code, with its name read out beside it.
    expect(entry.getByText(bpo.code)).toBeInTheDocument();
    expect(entry.getByText(bpo.name)).toBeInTheDocument();
    expect(entry.getAllByText(amountText('5.550.000,00')).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: messages.reports.print })).toHaveAttribute(
      'href',
      `/print/sales/credit-notes/${documentId}`,
    );
  });

  it('menampilkan, setelah diposting, berapa Total yang mengurangi sisa faktur dan berapa yang menjadi Kredit Pelanggan', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(
          creditNote.posted({ invoice_reduction: '1000000', credit_amount: '4550000' }),
        ),
      ),
    );
    renderApp(`/sales/credit-notes/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('NK/2026/03/0001') });

    expect(screen.getByText(text.reductionLabel).nextElementSibling).toHaveTextContent(
      '1.000.000,00',
    );
    expect(screen.getByText(text.creditMadeLabel).nextElementSibling).toHaveTextContent(
      '4.550.000,00',
    );
  });

  it('menampilkan, setelah diposting, Koreksi PPh 23 yang mengurangi piutang bersama Total', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(
          creditNote.posted({
            invoice_reduction: '0',
            credit_amount: '5450000',
            pph23_correction: '100000',
          }),
        ),
      ),
    );
    renderApp(`/sales/credit-notes/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('NK/2026/03/0001') });

    expect(screen.getByRole('region', { name: text.pph23CorrectionLabel })).toHaveTextContent(
      '100.000,00',
    );
    expect(screen.getByText(text.creditMadeLabel).nextElementSibling).toHaveTextContent(
      '5.450.000,00',
    );
  });

  it('menampilkan Total, PPN dipungut Pelanggan, dan nilai ke piutang bila faktur asalnya begitu', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(
          creditNote.posted({
            ppn_collected_by_customer: true,
            ppn_collected: '550000',
            net_total: '5000000',
            invoice_reduction: '5000000',
            credit_amount: '0',
          }),
        ),
      ),
    );
    renderApp(`/sales/credit-notes/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('NK/2026/03/0001') });

    expect(screen.getByLabelText(text.totalLabel)).toHaveTextContent('5.550.000,00');
    expect(screen.getByLabelText(text.ppnCollectedLabel)).toHaveTextContent('550.000,00');
    // In the strip of facts, and under the lines.
    const net = screen.getAllByLabelText(text.netTotalLabel);
    expect(net).toHaveLength(2);
    for (const shown of net) {
      expect(shown).toHaveTextContent('5.000.000,00');
    }
  });

  it('tidak menyebut PPN dipungut Pelanggan pada Nota Kredit lain', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.draft()),
      ),
    );
    renderApp(`/sales/credit-notes/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByText(text.ppnCollectedLabel)).not.toBeInTheDocument();
    expect(screen.queryByText(text.netTotalLabel)).not.toBeInTheDocument();
  });

  it('mencoret Total Nota Kredit yang Dibatalkan', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.voided()),
      ),
    );
    renderApp(`/sales/credit-notes/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('NK/2026/03/0001') });

    expect(
      within(figure(text.totalLabel) ?? document.body).getByRole('deletion'),
    ).toHaveTextContent('5.550.000,00');
  });

  it('tidak menampilkannya selama Nota Kredit belum diposting, karena sisa fakturnya masih bisa berubah', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.draft()),
      ),
    );
    renderApp(`/sales/credit-notes/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(screen.queryByText(text.reductionLabel)).not.toBeInTheDocument();
    expect(screen.queryByText(text.creditMadeLabel)).not.toBeInTheDocument();
    expect(screen.queryByText(text.pph23CorrectionLabel)).not.toBeInTheDocument();
  });

  it('menawarkan cetak Nota Kredit yang di-void, yang tetap punya nomor resmi', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.voided()),
      ),
    );
    renderApp(`/sales/credit-notes/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('NK/2026/03/0001') });

    expect(screen.getByRole('link', { name: messages.reports.print })).toHaveAttribute(
      'href',
      `/print/sales/credit-notes/${documentId}`,
    );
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
  it('memperingatkan nota pembatalan yang belum lengkap selama Nota Kredit belum diposting, dan tidak sesudahnya', async () => {
    const incomplete = { ...creditNote.submitted(), invoice_tax: { total_ppn: '1440000' } };
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(incomplete),
      ),
    );
    renderApp(`/sales/credit-notes/${documentId}`);

    const warning = await screen.findByRole('alert', { name: text.buyerNoteIncomplete });
    expect(within(warning).getByText(text.taxInvoiceMissing)).toBeInTheDocument();
    expect(within(warning).getByText(text.buyerNoteMissing)).toBeInTheDocument();
  });

  it('tidak memperingatkan Nota Kredit yang sudah diposting', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json({ ...creditNote.posted(), invoice_tax: { total_ppn: '1440000' } }),
      ),
    );
    renderApp(`/sales/credit-notes/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('NK/2026/03/0001') });

    expect(screen.queryByRole('alert', { name: text.buyerNoteIncomplete })).not.toBeInTheDocument();
  });

  it('menampilkan penolakan Posting karena nota pembatalan belum lengkap, dan Nota Kredit tetap Diajukan', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.submitted()),
      ),
      http.post('/api/v1/credit-notes/{creditNoteId}/post', ({ response }) =>
        response(422).json({
          type: 'about:blank',
          title: 'Unprocessable Entity',
          status: 422,
          code: 'CREDIT_NOTE_TAX_INCOMPLETE',
          errors: [
            {
              field: 'buyer_note_number',
              code: 'CREDIT_NOTE_TAX_INCOMPLETE',
              message: 'nomor dan tanggal nota pembatalan dari pembeli belum diisi',
            },
          ],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/credit-notes/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    await confirmPosting(user);

    expect(
      await screen.findByText('Nomor dan tanggal nota pembatalan dari pembeli belum diisi'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: cycle.post })).toBeInTheDocument();
  });

  /** The journal preview refuses a Nota Kredit for what its tax still lacks, as the server does. */
  function refusedPreview() {
    return http.get('/api/v1/credit-notes/{creditNoteId}/journal-preview', ({ response }) =>
      response(422).json({
        type: 'about:blank',
        title: 'Unprocessable Entity',
        status: 422,
        code: 'CREDIT_NOTE_TAX_INCOMPLETE',
        errors: [
          {
            field: 'buyer_note_number',
            code: 'CREDIT_NOTE_TAX_INCOMPLETE',
            message: 'nomor dan tanggal nota pembatalan dari pembeli belum diisi',
          },
        ],
      }),
    );
  }

  // The same reason was written twice: in the preview and in the warning (#710).
  it('menulis alasan nota pembatalan sekali bila pratinjau jurnal sudah menyebutnya, dan menyatakan tetap boleh disetujui', async () => {
    const waiting = {
      ...creditNote.submitted(),
      approval_state: 'WAITING' as const,
      invoice_tax: { total_ppn: '1440000', tax_invoice_number: '010.000-26.00000001' },
    };
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(waiting),
      ),
      refusedPreview(),
    );
    renderApp(`/sales/credit-notes/${documentId}`);

    expect(
      await screen.findByText('Nomor dan tanggal nota pembatalan dari pembeli belum diisi'),
    ).toBeInTheDocument();
    expect(screen.getByText(text.approvableWhileIncomplete)).toBeInTheDocument();
    expect(screen.queryByRole('alert', { name: text.buyerNoteIncomplete })).not.toBeInTheDocument();
    expect(screen.queryByText(text.buyerNoteMissing)).not.toBeInTheDocument();
  });

  it('tidak bicara soal persetujuan pada Nota Kredit yang tidak menunggunya', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json({ ...creditNote.submitted(), invoice_tax: { total_ppn: '1440000' } }),
      ),
      refusedPreview(),
    );
    renderApp(`/sales/credit-notes/${documentId}`);

    expect(
      await screen.findByText('Nomor dan tanggal nota pembatalan dari pembeli belum diisi'),
    ).toBeInTheDocument();
    expect(screen.queryByText(text.approvableWhileIncomplete)).not.toBeInTheDocument();
  });

  it('menampilkan di dialog Void Nota Kredit lain yang harus di-void lebih dulu', async () => {
    server.use(
      signedInAs(admin),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.posted()),
      ),
      http.post('/api/v1/credit-notes/{creditNoteId}/void', ({ response }) =>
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
                'Koreksi PPh 23 Nota Kredit NK/2026/03/0002 menjadi terlalu besar tanpa Nota Kredit ini; void Nota Kredit itu lebih dulu',
            },
          ],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/credit-notes/${documentId}`);
    await screen.findByRole('heading', { name: cycle.detailTitle('NK/2026/03/0001') });

    await chooseAction(user, cycle.void);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(messages.voidForm.reasonLabel), 'Salah nilai');
    await user.click(within(dialog).getByRole('button', { name: cycle.confirmVoid }));

    expect(await within(dialog).findByText(/Nota Kredit NK\/2026\/03\/0002/)).toBeInTheDocument();
  });
});
