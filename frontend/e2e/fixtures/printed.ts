// A document of an ordinary day, printed by a company that filled in all of Pengaturan Perusahaan:
// what has to fit on one sheet (#512).
import { type Schemas, line, me, posted, user } from '../fixtures.ts';
import { note, payment, vendorPayment } from './documents.ts';

/** Every part of the kop and of the signature block, so each takes its room on paper. */
export const company: Schemas['Me']['company'] = {
  ...me.company,
  address: 'Jl. Industri Selatan No. 7 Blok C, Kawasan Industri Jababeka\nCikarang, Bekasi 17530',
  phone: '(021) 8983 1234',
  email: 'finance@jayasentosa.co.id',
  payment_instructions:
    'Transfer ke BCA 123-456-7890\na.n. PT Jaya Sentosa Makmur\nCantumkan nomor faktur pada berita transfer.',
  signing_city: 'Bekasi',
  signatory_name: 'Rina Wulandari',
  signatory_title: 'Manajer Keuangan',
  logo_version: '1',
};

/** Stands for a company's logo, about square. */
export const logo =
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="180"><rect width="200" height="180"/></svg>';

const services = ['Tenaga Keamanan', 'Tenaga Kebersihan', 'Operator Produksi'];

/** Three lines less two Uang Muka, with everything a Faktur may say above and below them. */
export const invoice: Schemas['SalesInvoice'] = {
  ...posted,
  customer_reference: 'PO-2026/SINAR/0042',
  tax_invoice: {
    number: '04002600000012345',
    date: '2026-03-12',
    first_date: '2026-03-12',
    recorded_at: '2026-03-12T02:00:00Z',
    recorded_by: user,
  },
  billed_customer: {
    name: 'PT Sinar Jaya Abadi Sentosa',
    billing_address: 'Jl. Raya Narogong Km 12 No. 8, Bantargebang\nBekasi 17151',
    npwp: '0012345678901000',
    nitku: '0012345678901000000001',
  },
  payment_term: {
    net_days: 30,
    discount_percent: '2',
    discount_days: 10,
    discount_deadline: '2026-03-20',
  },
  lines: services.map((service, index) => ({
    ...line,
    line_no: index + 1,
    description: `Jasa Outsourcing ${service} periode Maret 2026`,
  })),
  subtotal: '36000000',
  total_dpp: '33000000',
  total_ppn: '3960000',
  total: '39960000',
  deposits: [1, 2].map((index) => ({
    customer_deposit_id: `0190f1d2-0000-7000-8000-00000000d00${String(index)}`,
    number: `UM/2026/02/000${String(index)}`,
    amount: '4000000',
    ppn_amount: '440000',
    pph23_amount: '80000',
    ppn_collected_by_customer: false,
  })),
  total_deposit: '8000000',
  total_deposit_ppn: '880000',
  net_total: '31080000',
};

/**
 * The same Faktur for a Pemungut PPN, with 13 digits whose words run long: the collected PPN row
 * and Tagihan bersih must still leave the signature on the one sheet (#551).
 */
export const collectedInvoice: Schemas['SalesInvoice'] = {
  ...invoice,
  vat_collector: 'OTHER',
  subtotal: '8888888888888',
  total_dpp: '8148148148147',
  total_ppn: '977777777778',
  total: '9866666666666',
  deposits: invoice.deposits.map((deposit) => ({
    ...deposit,
    amount: '555555555555',
    ppn_amount: '61111111111',
    ppn_collected_by_customer: true,
  })),
  total_deposit: '1111111111110',
  total_deposit_ppn: '122222222222',
  ppn_collected_by_customer: true,
  ppn_collected: '855555555556',
  net_total: '7777777777778',
  total_after_credit_notes: '7777777777778',
  settlement: {
    outstanding: '7777777777778',
    status: 'UNPAID',
    payments: [],
    credit_notes: [],
    pending_payments: [],
  },
};

/** A Nota Kredit of that Faktur. */
export const collectedNote: Schemas['CreditNote'] = {
  ...note,
  vat_collector: 'OTHER',
  subtotal: '7777777777777',
  total_dpp: '7129629629629',
  total_ppn: '855555555555',
  total: '8633333333332',
  ppn_collected_by_customer: true,
  ppn_collected: '855555555555',
  net_total: '7777777777777',
};

const five = [1, 2, 3, 4, 5];

/** Five invoices paid at once, with PPh 23 withheld: A4 upright. */
export const receipt: Schemas['CustomerPayment'] = {
  ...payment,
  allocations: five.flatMap((line_no) =>
    payment.allocations.slice(0, 1).map((each) => ({
      ...each,
      line_no,
      invoice: { ...each.invoice, number: `INV/2026/03/000${String(line_no)}` },
      pph23_withheld: '1000000',
    })),
  ),
};

/** Three invoices with a discount and a Kredit Pelanggan as well, which turn the paper on its side. */
export const wideReceipt: Schemas['CustomerPayment'] = {
  ...receipt,
  allocations: receipt.allocations
    .slice(0, 3)
    .map((each) => ({ ...each, discount: '500000', credit_used: '250000' })),
};

/** Five bills paid at once, less a discount, with a transfer fee. */
export const voucher: Schemas['VendorPayment'] = {
  ...vendorPayment,
  fee_amount: '6500',
  total_discount: '250000',
  allocations: five.flatMap((line_no) =>
    vendorPayment.allocations.slice(0, 1).map((each) => ({
      ...each,
      line_no,
      bill: {
        ...each.bill,
        number: `TV/2026/03/000${String(line_no)}`,
        vendor_bill_number: `INV/2026/03/${String(line_no)}`,
      },
      discount: '50000',
    })),
  ),
};
