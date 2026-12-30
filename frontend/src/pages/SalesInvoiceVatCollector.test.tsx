import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import type {
  OpenCustomerDeposit,
  SalesInvoice,
  SalesInvoiceFormOptions,
  SalesInvoiceInput,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';
import { admin, signedInAs } from '../test/auth';
import { salesInvoice } from '../test/documents';
import { bpo, budi, idr, jasa, net30, ppn12, reimb, sinar } from '../test/fixtures';
import { renderApp } from '../test/renderApp';
import { chooseOption } from '../test/select';
import { http, server } from '../test/server';

const text = messages.salesInvoices;
const shared = messages.documentForm;
const cycle = cycleText(salesInvoices);

const bumn = { id: '0190f1d2-0000-7000-8000-0000000c0011', code: 'PLN', name: 'PT PLN' };
const dinas = { id: '0190f1d2-0000-7000-8000-0000000c0012', code: 'DINAS', name: 'Dinas Cipta' };

const customerOf = (
  ref: typeof budi,
  vat_collector: SalesInvoiceFormOptions['customers'][number]['vat_collector'],
) => ({
  ...ref,
  billing_address: 'Jakarta',
  payment_term: net30,
  withholds_pph23: false,
  vat_collector,
});

const formOptions: SalesInvoiceFormOptions = {
  currency: idr,
  customers: [
    customerOf(sinar, 'NONE'),
    customerOf(bumn, 'OTHER'),
    customerOf(dinas, 'GOVERNMENT'),
  ],
  items: [
    { ...jasa, unit: 'Orang', default_tax_code_id: ppn12.id },
    { ...reimb, unit: 'Paket' },
  ],
  tax_codes: [
    { ...ppn12, dpp_numerator: 11, dpp_denominator: 12, ppn_rate: '0.12', pph23_rate: '0.02' },
  ],
  cost_centers: [bpo],
};

const deposit: OpenCustomerDeposit = {
  id: '0190f1d2-0000-7000-8000-00000000c401',
  number: 'UMP/2026/03/0001',
  description: 'Uang muka jasa outsourcing',
  invoice_date: '2026-03-01',
  amount: '30000000',
  ppn_amount: '3300000',
  pph23_amount: '600000',
  remaining: '30000000',
  remaining_ppn: '3300000',
  remaining_pph23: '600000',
  paid_on: '2026-03-05',
  ppn_collected_by_customer: true,
};

const invoiceId = salesInvoice.draft().id;

const serveOptions = http.get('/api/v1/sales-invoices/form-options', ({ response }) =>
  response(200).json(formOptions),
);
const serveDeposits = (items: OpenCustomerDeposit[]) =>
  http.get('/api/v1/sales-invoices/open-deposits', ({ response }) => response(200).json({ items }));
const serveInvoice = (current: SalesInvoice) =>
  http.get('/api/v1/sales-invoices/{salesInvoiceId}', ({ params, response }) =>
    // The path also matches the open deposits and the form options, which others answer.
    ['open-deposits', 'form-options'].includes(params.salesInvoiceId)
      ? undefined
      : response(200).json(current),
  );

beforeEach(() => {
  server.use(signedInAs(admin), serveOptions, serveDeposits([]));
});

type User = ReturnType<typeof userEvent.setup>;

const field = (label: string, line = 1) =>
  screen.getByRole('textbox', { name: shared.inLine(label, line) });
const total = (label: string) => screen.getByLabelText(label).textContent;
const choice = () => screen.queryByRole('checkbox', { name: text.ppnCollectedChoiceLabel });

const chooseCustomer = (user: User, ref: typeof budi) =>
  chooseOption(user, document.body, text.customerLabel, shared.refLabel(ref.code, ref.name));

async function setPrice(user: User, price: string) {
  await user.clear(field(text.unitPriceLabel));
  await user.type(field(text.unitPriceLabel), price);
  await user.tab();
}

/** One Barang/Jasa at `price` billed to `ref`; `item` decides whether it bears PPN. */
async function bill(user: User, ref: typeof budi, price: string, item: typeof jasa = jasa) {
  await chooseCustomer(user, ref);
  await chooseOption(
    user,
    document.body,
    shared.inLine(text.itemLabel, 1),
    shared.refLabel(item.code, item.name),
  );
  await user.type(field(text.quantityLabel), '1');
  await setPrice(user, price);
}

const deduct = async (user: User, chosen: OpenCustomerDeposit) => {
  await user.click(
    await screen.findByRole('checkbox', { name: text.deductDeposit(chosen.number) }),
  );
};

/** What the row of a deposit says when its PPN is paid by the other one. */
const mismatch = (depositByCustomer: boolean) => text.depositCollectedBy(depositByCustomer);

async function openNew() {
  const user = userEvent.setup();
  renderApp('/sales/invoices/new');
  await screen.findByRole('button', { name: shared.save });
  return user;
}

function serveSaving() {
  const bodies: SalesInvoiceInput[] = [];
  server.use(
    http.post('/api/v1/sales-invoices', async ({ request, response }) => {
      bodies.push(await request.json());
      return response(201).json(salesInvoice.draft());
    }),
    serveInvoice(salesInvoice.draft()),
  );
  return bodies;
}

async function save(user: User) {
  await user.click(screen.getByRole('button', { name: shared.save }));
  await screen.findByRole('heading', { name: cycle.detailTitle('DRAFT-0001') });
}

describe('PPN dipungut Pelanggan di Form Faktur Penjualan', () => {
  it.each([
    { of: dinas, price: '2000000', all: '2.220.000,00', collected: false },
    { of: dinas, price: '2000001', all: '2.220.001,00', collected: true },
    { of: bumn, price: '9009009', all: '10.000.000,00', collected: false },
    { of: bumn, price: '9009010', all: '10.000.001,00', collected: true },
  ])(
    'mengisi pilihan dari batas pemungut: $of.code dengan harga $price',
    async ({ of, price, all, collected }) => {
      const bodies = serveSaving();
      const user = await openNew();

      await bill(user, of, price);

      expect(total(text.totalLabel)).toBe(all);
      expect(choice()).toHaveProperty('checked', collected);
      if (collected) {
        expect(screen.getByLabelText(text.ppnCollectedLabel)).toBeInTheDocument();
        expect(screen.getByLabelText(text.netTotalLabel)).toBeInTheDocument();
        expect(
          screen.getByText(text.fakturCodeNote(of === dinas ? '02' : '03')),
        ).toBeInTheDocument();
      } else {
        expect(screen.queryByLabelText(text.netTotalLabel)).not.toBeInTheDocument();
      }
      await save(user);
      expect(bodies.map((body) => body.ppn_collected_by_customer)).toEqual([collected]);
    },
  );

  it('mengikuti baris sampai diubah sendiri, memperingatkan, dan menghitung ulang saat Pelanggan diganti', async () => {
    const bodies = serveSaving();
    const user = await openNew();
    await bill(user, bumn, '20000000');
    expect(choice()).toBeChecked();
    expect(total(text.netTotalLabel)).toBe('20.000.000,00');
    expect(total(text.ppnCollectedLabel)).toBe('2.200.000,00');

    await setPrice(user, '1000000');
    expect(choice()).not.toBeChecked();
    await setPrice(user, '20000000');
    expect(choice()).toBeChecked();
    const warning = text.otherCollectorLimit('10.000.000');
    expect(screen.queryByText(warning)).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: text.ppnCollectedChoiceLabel }));

    expect(screen.getByText(warning)).toBeInTheDocument();
    expect(screen.queryByLabelText(text.netTotalLabel)).not.toBeInTheDocument();
    await setPrice(user, '30000000');
    expect(choice()).not.toBeChecked();

    await chooseCustomer(user, dinas);
    expect(choice()).toBeChecked();
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
    await chooseCustomer(user, sinar);
    expect(choice()).not.toBeInTheDocument();
    await save(user);
    expect(bodies.map((body) => body.ppn_collected_by_customer)).toEqual([false]);
  });

  it('tidak menawarkan pilihan pada faktur tanpa PPN', async () => {
    const user = await openNew();

    await bill(user, bumn, '20000000', reimb);

    expect(choice()).not.toBeInTheDocument();
    expect(screen.queryByLabelText(text.netTotalLabel)).not.toBeInTheDocument();
  });

  it.each([
    { stored: false, followsLines: false },
    { stored: true, followsLines: true },
  ])(
    'membuka Draf dengan pilihan tersimpan $stored; hanya yang sama dengan isian otomatis mengikuti baris',
    async ({ stored, followsLines }) => {
      // 13.320.000 is above the limit of a BUMN, so the fill-in is yes.
      server.use(
        serveInvoice(
          salesInvoice.draft({
            customer: bumn,
            vat_collector: 'OTHER',
            ppn_collected_by_customer: stored,
          }),
        ),
      );
      const user = userEvent.setup();
      renderApp(`/sales/invoices/${invoiceId}/edit`);
      await screen.findByRole('button', { name: shared.save });
      expect(choice()).toHaveProperty('checked', stored);
      expect(screen.queryByText(text.otherCollectorLimit('10.000.000')) !== null).toBe(!stored);

      await setPrice(user, '1000000');

      expect(choice()).not.toBeChecked();
      await setPrice(user, '20000000');
      expect(choice()).toHaveProperty('checked', followsLines);
    },
  );

  it('menahan Ajukan untuk pilihan ya pada Pelanggan yang bukan pemungut', async () => {
    server.use(
      serveInvoice(salesInvoice.draft({ vat_collector: 'NONE', ppn_collected_by_customer: true })),
    );
    renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('button', { name: shared.save });

    expect(choice()).toBeChecked();
    expect(screen.getByText(text.collectedNotCollector)).toBeInTheDocument();
    expect(screen.getByText(shared.notSubmittable)).toBeInTheDocument();
  });

  it.each([
    { by: true, price: '5000000' },
    { by: false, price: '100000000' },
  ])(
    'mengikuti pilihan uang muka yang dipotong ($by), bukan batas nominal, dan menyimpannya',
    async ({ by, price }) => {
      server.use(serveDeposits([{ ...deposit, ppn_collected_by_customer: by }]));
      const bodies = serveSaving();
      const user = await openNew();
      await bill(user, bumn, price);
      expect(choice()).toHaveProperty('checked', !by);

      await deduct(user, deposit);

      expect(choice()).toHaveProperty('checked', by);
      expect(screen.queryByText(text.otherCollectorLimit('10.000.000'))).not.toBeInTheDocument();
      expect(screen.queryByText(mismatch(by))).not.toBeInTheDocument();
      await save(user);
      expect(bodies.map((body) => body.ppn_collected_by_customer)).toEqual([by]);
    },
  );

  it.each([true, false])(
    'menandai uang muka yang pemungut PPN-nya (%s) berbeda dan menahan Ajukan',
    async (by) => {
      server.use(serveDeposits([{ ...deposit, ppn_collected_by_customer: by }]));
      const user = await openNew();
      await bill(user, bumn, '100000000');
      await deduct(user, deposit);

      await user.click(screen.getByRole('checkbox', { name: text.ppnCollectedChoiceLabel }));

      expect(screen.getByText(mismatch(by))).toBeInTheDocument();
      expect(screen.getByText(text.collectedDepositsDiffer(deposit.number))).toBeInTheDocument();
      expect(screen.getByText(shared.notSubmittable)).toBeInTheDocument();
    },
  );

  it('memakai batas nominal bila pilihan uang mukanya berlainan, dan menandai yang berbeda', async () => {
    const own = {
      ...deposit,
      id: '0190f1d2-0000-7000-8000-00000000c402',
      number: 'UMP/2026/03/0002',
      ppn_collected_by_customer: false,
    };
    server.use(serveDeposits([deposit, own]));
    const user = await openNew();
    await bill(user, bumn, '100000000');

    await deduct(user, deposit);
    await setPrice(user, '5000000');
    expect(choice()).toBeChecked();
    await deduct(user, own);

    expect(choice()).not.toBeChecked();
    expect(screen.getByText(text.collectedDepositsDiffer(deposit.number))).toBeInTheDocument();
  });

  it('mengikuti uang muka pada Draf tersimpan, tanpa peringatan batas nominal', async () => {
    const own = { ...deposit, ppn_collected_by_customer: false };
    server.use(
      serveDeposits([own]),
      // Its lines are above the limit of a BUMN, so only the deposit keeps the choice at no.
      serveInvoice(
        salesInvoice.draft({
          customer: bumn,
          vat_collector: 'OTHER',
          ppn_collected_by_customer: false,
          deposits: [
            {
              customer_deposit_id: own.id,
              number: own.number,
              amount: '1000000',
              ppn_amount: '110000',
              pph23_amount: '20000',
              ppn_collected_by_customer: false,
            },
          ],
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/sales/invoices/${invoiceId}/edit`);
    await screen.findByRole('button', { name: shared.save });
    expect(choice()).not.toBeChecked();
    expect(screen.queryByText(text.otherCollectorLimit('10.000.000'))).not.toBeInTheDocument();

    await deduct(user, own);

    // Released, the choice is filled from the limit again.
    expect(choice()).toBeChecked();
  });

  it('tidak menampilkan PPN dipungut negatif saat baris baru menanggung PPN lebih kecil dari uang mukanya', async () => {
    server.use(serveDeposits([deposit]));
    const user = await openNew();
    await bill(user, bumn, '100000000');
    await user.click(
      await screen.findByRole('checkbox', { name: text.deductDeposit(deposit.number) }),
    );
    // Chosen by hand, so the choice no longer follows the lines.
    await user.click(screen.getByRole('checkbox', { name: text.ppnCollectedChoiceLabel }));
    await user.click(screen.getByRole('checkbox', { name: text.ppnCollectedChoiceLabel }));

    await setPrice(user, '1000000');

    expect(total(text.ppnCollectedLabel)).toBe('0,00');
  });

  it('mengisi ulang pilihan faktur salinan dari Pelanggan sekarang', async () => {
    server.use(
      serveInvoice(
        salesInvoice.posted({
          customer: bumn,
          vat_collector: 'NONE',
          ppn_collected_by_customer: false,
        }),
      ),
    );
    renderApp(`/sales/invoices/new?copy_of=${invoiceId}`);
    await screen.findByRole('button', { name: shared.save });

    expect(choice()).toBeChecked();
  });
});

describe('PPN dipungut Pelanggan di rincian Faktur Penjualan', () => {
  it('menampilkan Total, PPN dipungut Pelanggan, Tagihan bersih, dan kode Faktur Pajak', async () => {
    server.use(
      serveInvoice(
        salesInvoice.posted({
          vat_collector: 'GOVERNMENT',
          ppn_collected_by_customer: true,
          ppn_collected: '1320000',
          net_total: '12000000',
        }),
      ),
    );
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByLabelText(text.ppnCollectedLabel);

    expect(total(text.totalLabel)).toBe('13.320.000,00');
    expect(total(text.ppnCollectedLabel)).toBe('1.320.000,00');
    expect(screen.getAllByText(text.netTotalLabel)[0]).toBeInTheDocument();
    expect(screen.getByText(text.fakturCodeLabel).parentElement).toHaveTextContent('02');
  });

  it('tidak menampilkan apa pun tentang pemungut pada faktur yang PPN-nya tidak dipungut Pelanggan', async () => {
    server.use(serveInvoice(salesInvoice.posted()));
    renderApp(`/sales/invoices/${invoiceId}`);
    await screen.findByRole('heading', { level: 1 });
    await screen.findAllByText(text.totalPpnLabel);

    expect(screen.queryByText(text.ppnCollectedLabel)).not.toBeInTheDocument();
    expect(screen.queryByText(text.fakturCodeLabel)).not.toBeInTheDocument();
    expect(screen.queryByText(text.netTotalLabel)).not.toBeInTheDocument();
  });
});
