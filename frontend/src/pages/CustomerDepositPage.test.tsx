import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { CustomerDeposit, Settlement } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { customerDeposits, cycleText } from '../lib/sourceDocuments';
import { amountText } from '../test/amount';
import { admin, signedInAs } from '../test/auth';
import { chooseAction } from '../test/cycle';
import { typeDate } from '../test/date';
import { customerDeposit } from '../test/documents';
import { renderApp } from '../test/renderApp';
import { http, server } from '../test/server';
import { figure, head } from '../test/sheet';

const text = messages.customerDeposits;
const cycle = cycleText(customerDeposits);

function open(deposit: CustomerDeposit) {
  server.use(
    signedInAs(admin),
    http.get('/api/v1/customer-deposits/{customerDepositId}', ({ response }) =>
      response(200).json(deposit),
    ),
  );
  renderApp(`/sales/deposits/${deposit.id}`);
}

const unpaid: Settlement = {
  outstanding: '13320000',
  status: 'UNPAID',
  payments: [],
  credit_notes: [],
  pending_payments: [],
};

const received: Settlement = {
  outstanding: '0',
  status: 'PAID',
  payments: [
    {
      customer_payment_id: '0190f1d2-0000-7000-8000-00000000b101',
      number: 'BKM/2026/03/0001',
      document_date: '2026-03-20',
      settled: '13320000',
    },
  ],
  credit_notes: [],
  pending_payments: [],
};

describe('Detail Uang Muka Pelanggan', () => {
  it('menampilkan Pelanggan, satu nilai uang muka, dan pajaknya', async () => {
    open(customerDeposit.draft());
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(figure(text.totalLabel)).toHaveTextContent('13.320.000,00');
    expect(head().getByText('SINAR — PT Sinar Jaya')).toBeInTheDocument();
    const row = screen.getByRole('cell', { name: 'Uang muka jasa outsourcing' }).closest('tr');
    if (row === null) {
      throw new Error('no row of the value');
    }
    expect(within(row).getByText(amountText('12.000.000,00'))).toBeInTheDocument();
  });

  it('menandai Draf yang belum lengkap, tanpa Nominal 0 di bawah Nominal yang diisi', async () => {
    open(
      customerDeposit.draft({
        provisional: true,
        description: '',
        dpp_amount: '0',
        ppn_amount: '0',
        total: '0',
      }),
    );
    await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });

    expect(figure(messages.documentForm.provisionalTotalLabel)).toHaveTextContent('0,00');
    expect(screen.queryByRole('status', { name: text.amountLabel })).not.toBeInTheDocument();
    // Beside its status, and on its value.
    expect(screen.getAllByText(messages.documentForm.incompleteLabel)).toHaveLength(2);
    expect(screen.getByRole('button', { name: cycle.submit })).not.toHaveClass('ant-btn-primary');
  });

  it('menawarkan Buat Penerimaan selama belum lunas', async () => {
    const posted = customerDeposit.posted({ settlement: unpaid });
    open(posted);

    expect(
      await screen.findByRole('link', { name: messages.customerPayments.createFromInvoice }),
    ).toHaveAttribute('href', `/sales/customer-payments/new?customer_deposit_id=${posted.id}`);
  });

  it('tidak menawarkan Nota Kredit, yang tidak berlaku untuk uang muka', async () => {
    open(customerDeposit.posted({ settlement: unpaid }));

    expect(await screen.findByText(text.noPayments)).toBeInTheDocument();
    expect(figure(text.outstandingLabel)).toHaveTextContent('13.320.000,00');
    expect(
      screen.queryByRole('heading', { name: messages.creditNotes.title }),
    ).not.toBeInTheDocument();
  });

  it('tidak dapat di-Void selama ada Penerimaan, dan menautkannya', async () => {
    const user = userEvent.setup();
    open(customerDeposit.posted({ settlement: received }));
    await screen.findByText(messages.settlement.status.PAID);

    await chooseAction(user, messages.sourceDocument('').void);

    const dialog = await screen.findByRole('dialog', { name: text.voidPaidTitle });
    expect(within(dialog).getByRole('link', { name: /BKM\/2026\/03\/0001/ })).toBeInTheDocument();
  });

  it('mencatat Faktur Pajak uang muka yang ber-PPN', async () => {
    const user = userEvent.setup();
    const posted = customerDeposit.posted({ settlement: unpaid });
    let sent: unknown;
    server.use(
      http.put(
        '/api/v1/customer-deposits/{customerDepositId}/tax-invoice',
        async ({ request, response }) => {
          sent = await request.json();
          return response(200).json(posted);
        },
      ),
    );
    open(posted);
    await screen.findByText(messages.settlement.status.UNPAID);

    await chooseAction(user, text.recordTaxInvoice);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(text.taxInvoiceNumberLabel), '01000000000000001');
    await typeDate(user, within(dialog).getByLabelText(text.taxInvoiceDateLabel), '10/3/2026');
    await user.click(within(dialog).getByRole('button', { name: text.saveTaxInvoice }));

    await waitFor(() => {
      expect(sent).toMatchObject({ number: '01000000000000001', date: '2026-03-10' });
    });
  });
});

describe('Sisa uang muka di Detail Uang Muka Pelanggan', () => {
  it('menampilkan sisanya dan faktur yang memotongnya', async () => {
    const invoiceId = '0190f1d2-0000-7000-8000-00000000f001';
    open(
      customerDeposit.posted({
        settlement: received,
        balance: {
          remaining: '7000000',
          uses: [
            {
              sales_invoice_id: invoiceId,
              number: 'INV/2026/03/0001',
              invoice_date: '2026-03-25',
              amount: '5000000',
            },
          ],
        },
      }),
    );

    expect(await screen.findByRole('link', { name: /INV\/2026\/03\/0001/ })).toHaveAttribute(
      'href',
      `/sales/invoices/${invoiceId}`,
    );
    expect(figure(text.depositRemainingLabel)).toHaveTextContent('7.000.000,00');
    expect(screen.getByRole('heading', { name: text.usesTitle })).toBeInTheDocument();
  });
});

describe('Uang Muka Pelanggan yang PPN-nya dipungut Pelanggan', () => {
  const collected = {
    vat_collector: 'OTHER',
    ppn_collected_by_customer: true,
    ppn_collected: '1320000',
    net_total: '12000000',
  } as const;

  it('menampilkan Total, PPN dipungut, Tagihan bersih, kode Faktur Pajak, dan menagih Tagihan bersih', async () => {
    open(
      customerDeposit.posted({
        ...collected,
        settlement: { ...unpaid, outstanding: '12000000' },
      }),
    );
    await screen.findByLabelText(text.ppnCollectedLabel);

    expect(screen.getByLabelText(text.totalLabel)).toHaveTextContent('13.320.000,00');
    expect(screen.getByLabelText(text.ppnCollectedLabel)).toHaveTextContent('1.320.000,00');
    expect(screen.getAllByLabelText(text.netTotalLabel).at(-1)).toHaveTextContent('12.000.000,00');
    expect(figure(text.netTotalLabel)).toHaveTextContent('12.000.000,00');
    expect(screen.getByText(text.fakturCodeLabel).parentElement).toHaveTextContent('03');
  });

  it('menghitung bagian terbayar dari Tagihan bersih', async () => {
    open(
      customerDeposit.posted({
        ...collected,
        settlement: {
          ...received,
          payments: [
            {
              customer_payment_id: '0190f1d2-0000-7000-8000-00000000b102',
              number: 'BKM/2026/03/0002',
              document_date: '2026-03-20',
              settled: '12000000',
            },
          ],
        },
      }),
    );

    expect(
      await screen.findByText(messages.salesInvoices.paidShare('100', '12.000.000,00')),
    ).toBeInTheDocument();
  });

  it('tidak menampilkan apa pun tentang pemungut bila PPN-nya tidak dipungut Pelanggan', async () => {
    open(customerDeposit.posted());
    await screen.findByRole('heading', { level: 1 });

    expect(screen.queryByText(text.ppnCollectedLabel)).not.toBeInTheDocument();
    expect(screen.queryByText(text.netTotalLabel)).not.toBeInTheDocument();
  });
});

describe('Peringatan Faktur Pajak uang muka yang terlambat', () => {
  const recordedOn = (date: string) => ({
    number: '04002600000012345',
    date,
    first_date: date,
    recorded_at: '2026-06-01T03:00:00Z',
    recorded_by: { id: admin.id, email: admin.email, name: admin.name },
  });
  const twice: Settlement = {
    ...received,
    payments: ['2026-04-05', '2026-03-20'].map((document_date, i) => ({
      customer_payment_id: `0190f1d2-0000-7000-8000-00000000b10${String(i + 2)}`,
      number: `BKM/2026/0${String(4 - i)}/0002`,
      document_date,
      settled: '6660000',
    })),
  };
  const region = () => screen.getByRole('region', { name: text.taxInvoiceColumn });

  it('membandingkannya dengan Penerimaan yang paling awal', async () => {
    open(customerDeposit.posted({ settlement: twice, tax_invoice: recordedOn('2026-04-02') }));
    await screen.findByRole('region', { name: text.taxInvoiceColumn });

    expect(region()).toHaveTextContent(text.taxInvoiceLate(formatDate('2026-03-20')));
  });

  it('memperingatkan di dialog sesudah 3 bulan dari uang diterima', async () => {
    const user = userEvent.setup();
    open(customerDeposit.posted({ settlement: received }));
    await screen.findByText(messages.settlement.status.PAID);
    await chooseAction(user, text.recordTaxInvoice);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(text.taxInvoiceNumberLabel), '01000000000000001');
    await typeDate(user, within(dialog).getByLabelText(text.taxInvoiceDateLabel), '21/6/2026');

    expect(
      await within(dialog).findByText(
        text.taxInvoiceLapsed(formatDate('2026-03-20')),
        {},
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
  });

  it('diam selama uang muka belum diterima', async () => {
    open(customerDeposit.posted({ settlement: unpaid, tax_invoice: recordedOn('2026-09-01') }));
    await screen.findByRole('region', { name: text.taxInvoiceColumn });

    expect(region()).not.toHaveTextContent(/denda|tidak dibuat/);
  });
});
