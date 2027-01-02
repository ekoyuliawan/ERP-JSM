import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Me, SalesInvoice, Settlement } from '../lib/api/client';
import { formatDate, formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';
import { admin, salesInvoiceReader, signedInAs, without } from '../test/auth';
import { chooseAction, moreActions } from '../test/cycle';
import { salesInvoice } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { figure, head, sheetArrived } from '../test/sheet';

// The arrangement of a detail page (#272): its head, figures, sheet, and the column beside it.

const text = messages.salesInvoices;
const settlementText = messages.settlement;
const cycle = cycleText(salesInvoices);
const invoiceId = salesInvoice.draft().id;
const taxInvoice: SalesInvoice['tax_invoice'] = {
  number: '04002600000012345',
  date: '2026-03-12',
  first_date: '2026-03-12',
  recorded_at: '2026-03-12T03:00:00Z',
  recorded_by: { id: admin.id, email: admin.email, name: admin.name },
};

/** 100.000 of 13.320.000 received: 0,75%. */
const partly = (settled: string, outstanding: string): Settlement => ({
  outstanding,
  status: 'PARTIAL',
  payments: [
    {
      customer_payment_id: '0190f1d2-0000-7000-8000-00000000f101',
      number: 'PP/BCA/2026/03/0001',
      document_date: '2026-03-31',
      settled,
    },
  ],
  credit_notes: [],
  pending_payments: [],
});

/** One card, or one row of a card, named by its heading. */
const region = (name: string) => within(screen.getByRole('region', { name }));
const payments = () => region(messages.customerPayments.title);
const taxRow = () => screen.queryByRole('region', { name: text.taxInvoiceColumn });

async function openDetail(invoice: SalesInvoice, me: Me = admin) {
  server.use(
    signedInAs(me),
    http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ response }) =>
      response(200).json(invoice),
    ),
  );
  const user = userEvent.setup();
  renderApp(`/sales/invoices/${invoiceId}`);
  await screen.findByRole('heading', {
    name: cycle.detailTitle(invoice.number ?? invoice.draft_code),
  });
  await sheetArrived();
  return user;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-20T05:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Kepala detail Faktur Penjualan', () => {
  it('memuat status, pelunasan, Pelanggan, sisa, jatuh tempo, dan Faktur Pajak yang Diposting', async () => {
    await openDetail(salesInvoice.posted({ settlement: partly('3330000', '9990000') }));

    expect(head().getByText(messages.documentStatus.POSTED)).toBeInTheDocument();
    expect(head().getByText(settlementText.status.PARTIAL)).toBeInTheDocument();
    expect(head().getByText('SINAR — PT Sinar Jaya')).toBeInTheDocument();
    expect(figure(settlementText.outstandingLabel)).toHaveTextContent('9.990.000,00');
    expect(payments().getByText(text.paidShare('25', '13.320.000,00'))).toBeInTheDocument();
    expect(figure(text.dueDateLabel)).toHaveTextContent(formatDate('2026-04-09'));
    expect(figure(text.dueDateLabel)).toHaveTextContent(text.dueIn(20));
    expect(taxRow()).toHaveTextContent(text.taxInvoiceMissing);
    expect(figure(text.totalLabel)).toHaveTextContent('13.320.000,00');
  });

  it('menulis bagian yang dilunasi di bawah 1% sebagai kurang dari 1%, bukan 0%', async () => {
    await openDetail(salesInvoice.posted({ settlement: partly('100000', '13220000') }));

    expect(payments().getByText(text.paidShareUnderOne('13.320.000,00'))).toBeInTheDocument();
  });

  it('membulatkan bagian yang dilunasi ke persen terdekat', async () => {
    // 5.982.000 of 13.320.000 is 44,9%.
    await openDetail(salesInvoice.posted({ settlement: partly('5982000', '7338000') }));

    expect(payments().getByText(text.paidShare('45', '13.320.000,00'))).toBeInTheDocument();
  });

  it('tidak membulatkan sisa yang kecil menjadi 100% dilunasi', async () => {
    await openDetail(salesInvoice.posted({ settlement: partly('13319999', '1') }));

    expect(payments().getByText(text.paidShare('99', '13.320.000,00'))).toBeInTheDocument();
  });

  it.each([
    { today: '2026-04-09', note: text.dueToday },
    { today: '2026-04-12', note: text.overdueBy(3) },
  ])('menulis "$note" pada $today', async ({ today, note }) => {
    vi.setSystemTime(new Date(`${today}T05:00:00Z`));
    await openDetail(salesInvoice.posted({ settlement: partly('100000', '13220000') }));

    expect(figure(text.dueDateLabel)).toHaveTextContent(note);
  });

  it('tidak menghitung hari untuk faktur yang sudah lunas', async () => {
    await openDetail(
      salesInvoice.posted({
        settlement: { ...partly('13320000', '0'), status: 'PAID' },
        tax_invoice: taxInvoice,
      }),
    );

    expect(figure(text.dueDateLabel)).toHaveTextContent(/^Jatuh tempo9 Apr 2026$/);
    expect(taxRow()).toHaveTextContent('04002600000012345');
    expect(taxRow()).toHaveTextContent(formatDate('2026-03-12'));
  });

  it('memuat Total dan jatuh tempo pada Draf, tanpa sisa dan Faktur Pajak', async () => {
    await openDetail(salesInvoice.draft());

    expect(figure(text.totalLabel)).toHaveTextContent('13.320.000,00');
    expect(figure(text.dueDateLabel)).toHaveTextContent(/^Jatuh tempo9 Apr 2026$/);
    expect(figure(settlementText.outstandingLabel)).not.toBeInTheDocument();
    expect(taxRow()).not.toBeInTheDocument();
  });

  it('mencoret Total faktur yang Dibatalkan', async () => {
    await openDetail(salesInvoice.voided());

    expect(
      within(figure(text.totalLabel) ?? document.body).getByRole('deletion'),
    ).toHaveTextContent('13.320.000,00');
    expect(figure(settlementText.outstandingLabel)).not.toBeInTheDocument();
  });
});

describe('Aksi detail Faktur Penjualan', () => {
  const unpaid: Settlement = {
    outstanding: '13320000',
    status: 'UNPAID',
    payments: [],
    credit_notes: [],
    pending_payments: [],
  };

  it.each([
    { name: 'Draf', invoice: salesInvoice.draft(), primary: [cycle.submit], more: [text.copy] },
    {
      name: 'Diajukan',
      invoice: salesInvoice.submitted(),
      primary: [cycle.post],
      more: [text.copy],
    },
    {
      name: 'Diposting tanpa Faktur Pajak',
      invoice: salesInvoice.posted({ settlement: unpaid }),
      primary: [],
      more: [messages.creditNotes.create, text.copy, cycle.void],
    },
    {
      name: 'Diposting dengan Faktur Pajak',
      invoice: salesInvoice.posted({ settlement: unpaid, tax_invoice: taxInvoice }),
      primary: [],
      more: [text.recordTaxInvoice, messages.creditNotes.create, text.copy, cycle.void],
    },
    { name: 'Dibatalkan', invoice: salesInvoice.voided(), primary: [], more: [text.copy] },
  ])(
    'menampilkan paling banyak satu tombol utama dan sisanya di Aksi lain: $name',
    async ({ invoice, primary, more }) => {
      const user = await openDetail(invoice);

      expect(
        head()
          .queryAllByRole('button')
          .filter((button) => button.classList.contains('ant-btn-primary'))
          .map((button) => button.textContent),
      ).toEqual(primary);
      expect(await moreActions(user)).toEqual(more);
    },
  );

  it('memberi aksi yang membuka halaman lain tautan ke form tujuannya', async () => {
    const user = await openDetail(salesInvoice.posted({ settlement: unpaid }));
    await moreActions(user);
    const item = (name: string) => within(screen.getByRole('menuitem', { name }));

    expect(item(messages.creditNotes.create).getByRole('link')).toHaveAttribute(
      'href',
      `/sales/credit-notes/new?sales_invoice_id=${invoiceId}`,
    );
    expect(item(text.copy).getByRole('link')).toHaveAttribute(
      'href',
      `/sales/invoices/new?copy_of=${invoiceId}`,
    );
    expect(item(cycle.void).queryByRole('link')).not.toBeInTheDocument();
  });

  it('menampilkan Catat Faktur Pajak sebagai tombol selama belum dicatat', async () => {
    await openDetail(salesInvoice.posted({ settlement: unpaid }));

    expect(head().getByRole('button', { name: text.recordTaxInvoice })).toBeInTheDocument();
  });

  it('tidak menawarkan Aksi lain kepada User yang hanya boleh membaca', async () => {
    await openDetail(salesInvoice.posted({ settlement: unpaid }), salesInvoiceReader);

    expect(head().queryByRole('button', { name: cycle.moreActions })).not.toBeInTheDocument();
  });
});

describe('Lembar dan kolom samping detail Faktur Penjualan', () => {
  it.each([
    { term: { net_days: 30 }, shown: text.paymentTermNet(30) },
    {
      term: { net_days: 30, discount_percent: '2.500000', discount_days: 10 },
      shown: text.paymentTermDiscount('2,5', 10, 30),
    },
  ])('menampilkan Termin pembayaran yang dibekukan sebagai $shown', async ({ term, shown }) => {
    await openDetail(salesInvoice.submitted({ payment_term: term }));

    expect(screen.getByText(messages.customers.paymentTermLabel)).toBeInTheDocument();
    expect(screen.getByText(shown)).toBeInTheDocument();
  });

  it('menampilkan Jejak Dokumen di samping, menurut waktu, dengan waktu dan User tiap langkah', async () => {
    await openDetail(salesInvoice.voided());

    const trail = within(screen.getByRole('region', { name: cycle.trailTitle }));
    const steps = trail.getAllByRole('listitem');
    expect(steps.map((step) => step.querySelector('strong')?.textContent)).toEqual([
      cycle.createdLabel,
      // No Terakhir diubah: the server's last change is the Void itself.
      cycle.submittedLabel,
      cycle.postedLabel,
      cycle.voidedLabel,
    ]);
    const voided = steps.at(-1);
    expect(voided).toHaveTextContent(formatDateTime('2026-04-02T02:00:00Z'));
    expect(voided).toHaveTextContent(admin.name);
    expect(voided).toHaveTextContent(`${cycle.voidDateLabel}: ${formatDate('2026-04-02')}`);
    expect(voided).toHaveTextContent(`${cycle.voidReasonShownLabel}: Salah harga`);
  });

  it('menulis tiap langkah berurutan: nama langkah, waktunya, nama User, lalu alasannya', async () => {
    await openDetail(salesInvoice.voided());

    const voided = within(screen.getByRole('region', { name: cycle.trailTitle }))
      .getByText(cycle.voidedLabel)
      .closest('li');
    expect(voided).toHaveTextContent(
      new RegExp(
        `^${cycle.voidedLabel}${formatDateTime('2026-04-02T02:00:00Z')}${admin.name}${cycle.voidDateLabel}`,
      ),
    );
  });

  it('menaruh Penerimaan Pelanggan, dokumen terkait, dan Jejak Dokumen di kolom samping', async () => {
    await openDetail(salesInvoice.posted({ settlement: partly('100000', '13220000') }));

    const aside = within(screen.getByRole('complementary'));
    for (const name of [
      messages.customerPayments.title,
      messages.sourceDocument('').relatedTitle,
      messages.creditNotes.title,
      text.taxInvoiceColumn,
      cycle.trailTitle,
    ]) {
      expect(aside.getByRole('region', { name })).toBeInTheDocument();
    }
    expect(
      aside.getByRole('link', { name: 'PP/BCA/2026/03/0001' }).closest('li'),
    ).toHaveTextContent('PP/BCA/2026/03/000131 Mar 2026100.000,00');
  });
});

describe('Baris detail Faktur Penjualan', () => {
  const lineOf = () => screen.getByRole('row', { name: /PPN12/ });

  it('menulis Kode Pajak sebagai kode, DPP, lalu PPN, dengan nama pajaknya saat berfokus', async () => {
    await openDetail(salesInvoice.posted());

    const code = within(lineOf()).getByText('PPN12');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    await userEvent.setup().click(code);

    expect(await screen.findByRole('tooltip')).toHaveTextContent('PPN 12%');
    expect(code).toHaveFocus();
  });

  it('menulis Pusat Biaya sebagai kode, dengan namanya saat berfokus', async () => {
    await openDetail(salesInvoice.posted());

    const code = within(lineOf()).getByText('BPO');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    await userEvent.setup().click(code);

    expect(await screen.findByRole('tooltip')).toHaveTextContent('BPO — Business Process');
    expect(code).toHaveFocus();
  });
});

describe('Susunan detail 4B', () => {
  const unpaid: Settlement = {
    outstanding: '13320000',
    status: 'UNPAID',
    payments: [],
    credit_notes: [],
    pending_payments: [],
  };
  const journal = () => screen.getByRole('region', { name: cycle.journalEntryTitle });

  it('menutup pita fakta dengan Total lalu Sisa', async () => {
    await openDetail(salesInvoice.posted({ settlement: partly('100000', '13220000') }));

    expect(
      head()
        .getAllByRole('group')
        .map((fact) => fact.firstElementChild?.textContent),
    ).toEqual([
      text.customerLabel,
      text.invoiceDateLabel,
      text.dueDateLabel,
      text.totalLabel,
      settlementText.outstandingLabel,
    ]);
  });

  it('menaruh Entri Jurnal di bawah baris, dengan jumlah Debit dan Kredit', async () => {
    await openDetail(salesInvoice.posted({ settlement: unpaid }));

    expect(screen.getByRole('complementary')).not.toContainElement(journal());
    const total = within(journal()).getAllByRole('row').at(-1);
    expect(total).toHaveTextContent(
      `${messages.sourceDocument('').journalTotalLabel}13.320.000,0013.320.000,00`,
    );
  });

  it('menaut ke Buku Besar bagi yang boleh membaca jurnal', async () => {
    await openDetail(salesInvoice.posted({ settlement: unpaid }));

    expect(
      within(journal()).getByRole('link', { name: messages.sourceDocument('').ledgerLink }),
    ).toHaveAttribute('href', expect.stringContaining('/finance/general-ledger?account_id='));
  });

  it('menulis Akun tanpa tautan bagi yang tidak boleh membaca jurnal', async () => {
    await openDetail(salesInvoice.posted({ settlement: unpaid }), salesInvoiceReader);

    expect(journal()).toHaveTextContent('13.320.000,00');
    expect(within(journal()).queryByRole('link')).not.toBeInTheDocument();
  });

  it('menampilkan 12 baris pertama dokumen panjang sampai diminta semuanya', async () => {
    const [line] = salesInvoice.draft().lines;
    const lines = Array.from({ length: 60 }, (_, index) => ({
      ...(line ?? expect.fail('the fixture has a line')),
      line_no: index + 1,
      description: `Baris uji ${String(index + 1)}`,
    }));
    const user = await openDetail(salesInvoice.draft({ lines }));
    const shown = () => screen.queryAllByRole('row', { name: /Baris uji/ });

    expect(shown()).toHaveLength(12);

    await user.click(screen.getByRole('button', { name: messages.documentForm.showAllLines(60) }));

    expect(shown()).toHaveLength(60);
    expect(screen.getByRole('row', { name: /Baris uji 13 / })).toHaveFocus();
  });

  it('menaruh Sesudah Posting di kolom samping dokumen yang Diajukan', async () => {
    await openDetail(salesInvoice.submitted());

    const title = messages.sourceDocument('').afterPostingTitle;
    expect(screen.getByRole('complementary')).toContainElement(
      screen.getByRole('region', { name: title }),
    );
  });

  it('membaca ulang dokumen dan Jurnal Pembalik di dialog Void', async () => {
    const user = await openDetail(
      salesInvoice.posted({ settlement: unpaid, tax_invoice: taxInvoice }),
    );

    await chooseAction(user, cycle.void);

    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('SINAR — PT Sinar Jaya')).toBeInTheDocument();
    expect(
      dialog.getByText(messages.taxInvoiceVoid.issued('04002600000012345')),
    ).toBeInTheDocument();
    // The Piutang line was a Debit, so its reversal is a Kredit.
    const [, receivable] = dialog.getAllByRole('row');
    const cells = within(receivable ?? expect.fail('the reversal has lines')).getAllByRole('cell');
    expect(cells.map((cell) => cell.textContent).slice(1)).toEqual(['–', '13.320.000,00']);
  });
});

const depositId = '0190f1d2-0000-7000-8000-00000000c401';
/** 6.000.000 of a Uang Muka off the 13.320.000, with its PPN. */
const deducted: Partial<SalesInvoice> = {
  deposits: [
    {
      customer_deposit_id: depositId,
      number: 'UMP/2026/03/0001',
      amount: '6000000',
      ppn_amount: '660000',
      pph23_amount: '120000',
      ppn_collected_by_customer: false,
    },
  ],
  total_deposit: '6000000',
  total_deposit_ppn: '660000',
  net_total: '6660000',
};

describe('Uang muka di Detail Faktur Penjualan', () => {
  it('menampilkan uang muka yang dipotong, ringkasannya, dan Tagihan bersih', async () => {
    await openDetail(salesInvoice.draft(deducted));

    expect(figure(text.netTotalLabel)).toHaveTextContent('6.660.000,00');
    expect(figure(text.totalLabel)).toBeNull();
    expect(screen.getByRole('link', { name: 'UMP/2026/03/0001' })).toHaveAttribute(
      'href',
      `/sales/deposits/${depositId}`,
    );
    expect(screen.getByLabelText(text.totalDepositLabel)).toHaveTextContent('6.000.000,00');
    expect(screen.getByLabelText(text.totalDepositPpnLabel)).toHaveTextContent('660.000,00');
    // The head's figure is named by it too; this one is the row under the sheet's Total.
    expect(
      document.querySelector('output[aria-labelledby="sales-invoice-net-total"]'),
    ).toHaveTextContent('6.660.000,00');
    expect(screen.queryByText(text.depositsUndeducted)).not.toBeInTheDocument();
  });

  it('menulis nomor uang muka tanpa tautan bagi User yang tidak boleh membukanya', async () => {
    await openDetail(salesInvoice.draft(deducted), without(admin, 'customer_deposit.read'));

    expect(screen.getByText('UMP/2026/03/0001')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'UMP/2026/03/0001' })).not.toBeInTheDocument();
  });

  it('menulis nomor penerimaan di kolom samping tanpa tautan bagi User yang tidak boleh membukanya', async () => {
    await openDetail(
      salesInvoice.posted({ settlement: partly('100000', '13220000') }),
      without(admin, 'customer_payment.read'),
    );

    expect(payments().getByText('PP/BCA/2026/03/0001')).toBeInTheDocument();
    expect(payments().queryByRole('link')).not.toBeInTheDocument();
  });

  it('memperingatkan sebelum Ajukan bila uang muka Pelanggan belum dipotong', async () => {
    server.use(
      http.get('/api/v1/sales-invoices/open-deposits', ({ response }) =>
        response(200).json({
          items: [
            {
              id: depositId,
              number: 'UMP/2026/03/0001',
              description: 'Uang muka',
              invoice_date: '2026-03-01',
              amount: '6000000',
              ppn_amount: '660000',
              pph23_amount: '120000',
              remaining: '6000000',
              remaining_ppn: '660000',
              remaining_pph23: '120000',
              paid_on: '2026-03-05',
              ppn_collected_by_customer: false,
            },
          ],
        }),
      ),
    );
    // openDetail registers its handler for one invoice after this one.
    server.use(
      signedInAs(admin),
      http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ params, response }) =>
        params.salesInvoiceId === 'open-deposits'
          ? undefined
          : response(200).json(salesInvoice.draft()),
      ),
    );
    renderApp(`/sales/invoices/${invoiceId}`);

    expect(await screen.findByText(text.depositsUndeducted)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: cycle.submit })).toBeEnabled();
  });
});

describe('Hal dan Periode jasa di detail', () => {
  // In the head, beside whom the invoice bills.
  const head = () => screen.getByRole('group', { name: text.customerLabel });

  it('menampilkan keduanya di kepala faktur, bersama Pelanggan', async () => {
    await openDetail(
      salesInvoice.posted({
        subject: 'Jasa keamanan gedung',
        service_period_from: '2026-10-01',
        service_period_to: '2026-12-01',
      }),
    );

    expect(head()).toHaveTextContent(`${text.subjectLabel} Jasa keamanan gedung`);
    expect(head()).toHaveTextContent(`${text.servicePeriodLabel} Oktober sampai Desember 2026`);
  });

  it('tidak menampilkan yang kosong', async () => {
    await openDetail(salesInvoice.posted());

    expect(head()).not.toHaveTextContent(text.servicePeriodLabel);
    expect(screen.queryByText(text.subjectLabel)).not.toBeInTheDocument();
  });
});
