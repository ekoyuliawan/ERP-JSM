import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { CreditNote, Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { company, creditNoteReader, signedInAs } from '../test/auth';
import { approvedBy, creditNote } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';

const text = messages.creditNotePrint;
const posted = creditNote.posted({
  buyer_note_number: 'NP-0042',
  buyer_note_date: '2026-03-20',
  notes: 'Disepakati dengan pembeli',
});

async function openPrint(document: CreditNote, me: Me = creditNoteReader) {
  server.use(
    signedInAs(me),
    http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) => response(200).json(document)),
  );
  renderApp(`/print/sales/credit-notes/${document.id}`);
  // The heading also stands while it loads; only the loaded print has the button.
  await screen.findByRole('button', { name: messages.reports.print });
  return screen.getByRole('heading', { name: text.title });
}

/** The value next to a label in the document's heading block. */
function valueOf(label: string): string | null {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent ?? null;
}

describe('Cetak Nota Kredit', () => {
  it('mencetak kop, rujukan faktur, Faktur Pajak, nota pembatalan, baris, Total, terbilang, dan tanda tangan', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const user = userEvent.setup();
    await openPrint(posted);

    const kop = screen.getByRole('banner');
    expect(within(kop).getByText(company.legal_name)).toBeInTheDocument();
    expect(within(kop).getByText(messages.reports.printNpwp(company.npwp))).toBeInTheDocument();
    expect(valueOf(text.numberLabel)).toBe('NK/2026/03/0001');
    expect(valueOf(text.dateLabel)).toBe('20 Mar 2026');
    expect(valueOf(text.customerLabel)).toBe('SINAR — PT Sinar Jaya');
    expect(valueOf(text.invoiceLabel)).toBe('INV/2026/03/0001, 10 Mar 2026');
    expect(valueOf(text.taxInvoiceLabel)).toBe('04002600000012345');
    expect(valueOf(text.buyerNoteNumberLabel)).toBe('NP-0042');
    expect(valueOf(text.buyerNoteDateLabel)).toBe('20 Mar 2026');
    expect(valueOf(text.reasonLabel)).toBe('Jasa dibatalkan sebagian');
    expect(valueOf(text.notesLabel)).toBe('Disepakati dengan pembeli');

    const lineRow = screen.getByText(/Jasa Outsourcing Maret/).closest('tr');
    if (lineRow === null) {
      throw new Error('no printed line');
    }
    expect(
      within(lineRow)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['1', '1. Jasa Outsourcing Maret', '5.000.000,00', '4.583.333,33', '550.000,00']);
    const totals = within(screen.getByRole('region', { name: text.totalsTitle }));
    expect(totals.getByText(text.subtotalLabel).closest('tr')).toHaveTextContent('5.000.000,00');
    expect(totals.getByText(text.dppLabel).closest('tr')).toHaveTextContent('4.583.333,33');
    expect(totals.getByText(text.ppnLabel).closest('tr')).toHaveTextContent('550.000,00');
    expect(totals.getByText(text.totalLabel).closest('tr')).toHaveTextContent('5.550.000,00');
    expect(
      screen.getByText(text.inWords('Lima juta lima ratus lima puluh ribu rupiah')),
    ).toBeInTheDocument();
    for (const role of [text.preparedBy, text.approvedBy]) {
      expect(screen.getByText(role)).toBeInTheDocument();
    }
    expect(screen.queryByText(text.voided)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: messages.reports.print }));
    expect(print).toHaveBeenCalledOnce();
    print.mockRestore();
  });

  it('tidak mencetak Faktur Pajak dan nota pembatalan yang belum tercatat, seperti pada faktur tanpa PPN', async () => {
    await openPrint(creditNote.posted({ invoice_tax: { total_ppn: '0' } }));

    expect(screen.queryByText(text.taxInvoiceLabel)).not.toBeInTheDocument();
    expect(screen.queryByText(text.buyerNoteNumberLabel)).not.toBeInTheDocument();
    expect(screen.queryByText(text.buyerNoteDateLabel)).not.toBeInTheDocument();
    expect(screen.queryByText(text.notesLabel)).not.toBeInTheDocument();
  });

  it.each([
    ['GOVERNMENT', '02'],
    ['OTHER', '03'],
  ] as const)(
    'Pemungut PPN %s: baris PPN dipungut (kode %s), lalu yang mengurangi tagihan dan Terbilangnya',
    async (collector, code) => {
      await openPrint({
        ...posted,
        vat_collector: collector,
        ppn_collected_by_customer: true,
        ppn_collected: '550000',
        net_total: '5000000',
      });

      const totals = within(screen.getByRole('region', { name: text.totalsTitle }));
      expect(
        totals
          .getAllByRole('row')
          .map((row) => row.textContent)
          .slice(3),
      ).toEqual([
        `${text.totalLabel}5.550.000,00`,
        `PPN dipungut dan disetor oleh Pelanggan (kode ${code})550.000,00`,
        `${text.netTotalLabel}5.000.000,00`,
      ]);
      expect(screen.getByText(text.inWords('Lima juta rupiah'))).toBeInTheDocument();
    },
  );

  it('mencetak nama penyetuju di kolom Disetujui oleh, dan hanya di situ', async () => {
    await openPrint(approvedBy(posted, 'Ratna Wulandari'));

    expect(screen.getByText(text.approvedBy).parentElement).toHaveTextContent('Ratna Wulandari');
    expect(screen.getAllByText('Ratna Wulandari')).toHaveLength(1);
  });

  it('membiarkan kolom Disetujui oleh kosong tanpa persetujuan', async () => {
    await openPrint(posted);

    expect(screen.getByText(text.approvedBy).parentElement?.textContent).toBe(text.approvedBy);
  });

  it('tetap memakai penanda tangan perusahaan, tanpa nama penyetuju', async () => {
    await openPrint(approvedBy(posted, 'Ratna Wulandari'), {
      ...creditNoteReader,
      company: { ...creditNoteReader.company, signatory_name: 'Budi Santoso' },
    });

    expect(screen.getByText('Budi Santoso')).toBeInTheDocument();
    expect(screen.queryByText('Ratna Wulandari')).not.toBeInTheDocument();
  });

  it('menandai Nota Kredit yang di-void', async () => {
    await openPrint(creditNote.voided());

    expect(screen.getByText(text.voided)).toBeInTheDocument();
  });

  it('menolak mencetak Nota Kredit yang belum diposting', async () => {
    server.use(
      signedInAs(creditNoteReader),
      http.get('/api/v1/credit-notes/{creditNoteId}', ({ response }) =>
        response(200).json(creditNote.submitted()),
      ),
    );
    renderApp(`/print/sales/credit-notes/${creditNote.draft().id}`);

    expect(await screen.findByText(text.notPrintable)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: text.title })).not.toBeInTheDocument();
  });
});
