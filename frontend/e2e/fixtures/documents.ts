// One document of each kind other than Faktur Penjualan: listed, posted, and waiting.
import { type Schemas, account, customer, idr, line, posted, settlement } from '../fixtures.ts';
import { bankAccount } from './records.ts';

// One Draf of each document, every text short enough for one line.
export const listed = {
  id: '0190f1d2-0000-7000-8000-00000000f101',
  draft_code: 'DRAFT-0101',
  status: 'DRAFT' as const,
  currency: idr,
  returned: false,
  provisional: false,
};
export const openingReceivables: Schemas['OpeningReceivableSummary'][] = [
  { ...listed, document_date: '2026-01-01', total: '5000000', line_count: 2 },
];
export const openingPayables: Schemas['OpeningPayableSummary'][] = [
  { ...listed, document_date: '2026-01-01', total: '5000000', line_count: 2 },
];
export const customerPayments: Schemas['CustomerPaymentSummary'][] = [
  {
    ...listed,
    customer,
    cash_account: bankAccount,
    document_date: '2026-03-10',
    cash_received: '5000000',
    total_settled: '5000000',
  },
];
export const creditNotes: Schemas['CreditNoteSummary'][] = [
  {
    ...listed,
    customer,
    sales_invoice: {
      id: '0190f1d2-0000-7000-8000-00000000f003',
      number: 'INV/2026/03/0003',
      invoice_date: '2026-03-10',
    },
    document_date: '2026-03-10',
    total: '1110000',
  },
];
export const customerRefunds: Schemas['CustomerRefundSummary'][] = [
  {
    ...listed,
    customer,
    cash_account: bankAccount,
    document_date: '2026-03-10',
    amount: '1110000',
  },
];
export const cashReceipts: Schemas['CashReceiptSummary'][] = [
  { ...listed, cash_account: bankAccount, document_date: '2026-03-10', net_total: '750000' },
];
export const cashDisbursements: Schemas['CashDisbursementSummary'][] = [
  { ...listed, cash_account: bankAccount, document_date: '2026-03-10', net_total: '750000' },
];
export const cashTransfers: Schemas['CashTransferSummary'][] = [
  {
    ...listed,
    source_cash_account: bankAccount,
    destination_cash_account: { ...bankAccount, code: 'KAS', name: 'Kas Kecil' },
    document_date: '2026-03-10',
    amount: '750000',
  },
];
export const manualJournals: Schemas['ManualJournalSummary'][] = [
  {
    ...listed,
    journal_date: '2026-03-10',
    description: 'Gaji Maret',
    total_debit: '750000',
    total_credit: '750000',
  },
];

export const vendor: Schemas['VendorRef'] = {
  id: '0190f1d2-0000-7000-8000-0000000c0101',
  code: 'MT-01',
  name: 'PT Mitra Teknik',
};
export const apBills: Schemas['APBillSummary'][] = [
  {
    ...listed,
    vendor,
    vendor_bill_number: 'INV/2026/031',
    bill_date: '2026-03-10',
    posting_date: '2026-03-12',
    due_date: '2026-04-09',
    total: '11100000',
    awaiting_tax_invoice: false,
  },
];

export const customerDeposits: Schemas['SalesInvoiceSummary'][] = [
  {
    ...listed,
    customer,
    invoice_date: '2026-03-10',
    due_date: '2026-04-09',
    total: '13320000',
    awaiting_tax_invoice: true,
    outstanding: '13320000',
    settlement_status: 'UNPAID',
  },
];

export const vendorDeposits: Schemas['APBillSummary'][] = [
  {
    ...listed,
    vendor,
    vendor_bill_number: 'DP/2026/007',
    bill_date: '2026-03-10',
    posting_date: '2026-03-12',
    due_date: '2026-04-09',
    total: '11100000',
    awaiting_tax_invoice: false,
  },
];

export const vendorWithholdings: Schemas['VendorWithholdingPage'] = {
  items: [
    {
      ap_bill_id: listed.id,
      kind: 'AP_BILL',
      bill_number: 'TV/2026/03/0001',
      vendor,
      npwp: '0123456789012345',
      posting_date: '2026-03-12',
      base: '10000000',
      pph23: '200000',
    },
    {
      ap_bill_id: '0190f1d2-0000-7000-8000-00000000f102',
      kind: 'AP_BILL',
      bill_number: 'TV/2026/03/0002',
      vendor,
      npwp: '0123456789012345',
      posting_date: '2026-03-20',
      base: '5000000',
      pph23: '100000',
      certificate_number: '2600001234',
      certificate_date: '2026-03-31',
    },
  ],
  total: 2,
  total_base: '15000000',
  total_pph23: '300000',
  currency: idr,
};

export const vendorPayments: Schemas['VendorPaymentSummary'][] = [
  {
    ...listed,
    vendor,
    cash_account: bankAccount,
    document_date: '2026-03-20',
    total_cash: '10900000',
  },
];

// One posted document of each of the other four Sales kinds, with the columns that are widest.
export const postedTrail: Schemas['DocumentTrail'] = { ...posted.trail };
export const numbered = (id: string, number: string) => ({
  id: `0190f1d2-0000-7000-8000-00000000${id}`,
  draft_code: 'DRAFT-0009',
  number,
  status: 'POSTED' as const,
  currency: idr,
  exchange_rate: '1',
  version: 3,
  trail: postedTrail,
});
export const paidInvoice = {
  kind: 'SALES_INVOICE' as const,
  id: posted.id,
  number: 'INV/2026/03/0003',
  invoice_date: '2026-03-10',
  due_date: '2026-04-09',
};
export const payment: Schemas['CustomerPayment'] = {
  ...numbered('a101', 'PP/BCA/2026/03/0001'),
  customer,
  cash_account: bankAccount,
  document_date: '2026-03-20',
  cash_received: '98071750',
  reference: 'TRF-001',
  notes: 'Pelunasan bulan Maret',
  allocations: [1, 2].map((line_no) => ({
    line_no,
    invoice: { ...paidInvoice, number: `INV/2026/03/000${String(line_no)}` },
    cash: '49710000',
    discount: '0',
    pph23_withheld: '0',
    credit_used: '0',
    settled: '49710000',
    pending_payments: [],
  })),
  total_settled: '99420000',
  overpayment: '71750',
};
export const note: Schemas['CreditNote'] = {
  provisional: false,
  ...numbered('a201', 'NK/2026/03/0001'),
  customer,
  sales_invoice: paidInvoice,
  invoice_tax: { total_ppn: '1320000', tax_invoice_number: '04002600000012345' },
  document_date: '2026-03-20',
  reason: 'Jasa dibatalkan sebagian',
  vat_collector: 'NONE',
  buyer_note_number: 'NP-0042',
  buyer_note_date: '2026-03-20',
  lines: [
    {
      incomplete: false,
      line_no: 1,
      invoice_line_no: 1,
      item: line.item,
      description: line.description,
      invoice_line_amount: '12000000',
      tax_code: line.tax_code,
      amount: '5000000',
      dpp_amount: '4583333.33',
      ppn_amount: '550000',
      revenue_account: line.revenue_account,
    },
  ],
  subtotal: '5000000',
  total_dpp: '4583333.33',
  total_ppn: '550000',
  total: '5550000',
  ppn_collected_by_customer: false,
  ppn_collected: '0',
  net_total: '5550000',
  invoice_reduction: '1000000',
  credit_amount: '4450000',
  pph23_correction: '100000',
};
export const refund: Schemas['CustomerRefund'] = {
  ...numbered('a301', 'PDP/BCA/2026/03/0001'),
  customer,
  cash_account: bankAccount,
  document_date: '2026-03-21',
  amount: '4450000',
  reference: 'TRF-RFD-001',
  pending_refunds: [],
  credit_sources: [
    {
      kind: 'CREDIT_NOTE',
      document_id: note.id,
      number: 'NK/2026/03/0001',
      amount: '4450000',
    },
  ],
};
export const opening: Schemas['OpeningReceivable'] = {
  ...numbered('a401', 'SAP/2026/0001'),
  document_date: '2026-01-01',
  notes: 'Go-live Januari',
  lines: [1, 2].map((line_no) => ({
    id: `0190f1d2-0000-7000-8000-00000000a41${String(line_no)}`,
    line_no,
    customer,
    invoice_number: `INV-2025/041${String(line_no)}`,
    invoice_date: '2025-11-20',
    due_date: '2025-12-20',
    outstanding_amount: '98071750',
    estimated_pph23: '1961435',
    settlement,
  })),
  total: '196143500',
};

export const oldPayable: Schemas['OpeningPayable'] = {
  ...numbered('a402', 'SAU/2026/0001'),
  document_date: '2026-01-01',
  notes: 'Go-live Januari',
  lines: [1, 2].map((line_no) => ({
    id: `0190f1d2-0000-7000-8000-00000000a42${String(line_no)}`,
    line_no,
    vendor,
    vendor_bill_number: `INV-2025/041${String(line_no)}`,
    bill_date: '2025-11-20',
    due_date: '2025-12-20',
    outstanding_amount: '98071750',
    settlement: {
      outstanding: '3320000',
      status: 'PARTIAL',
      pending_payments: [],
      payments: [
        {
          vendor_payment_id: '0190f1d2-0000-7000-8000-0000000f0002',
          number: 'PV/BCA/2026/03/0001',
          document_date: '2026-03-10',
          settled: '94751750',
        },
      ],
    },
  })),
  total: '196143500',
};

// One posted document of each Kas & Bank kind and a Jurnal Umum, with long names beside their
// figures (#274).
export const costCenter = {
  id: '0190f1d2-0000-7000-8000-0000000cc001',
  code: 'OPS-JKT',
  name: 'Operasional Jakarta',
};
export const longAccount = account('6301', 'Beban Administrasi Bank dan Biaya Transfer Antarbank');
export const cashLines: Schemas['CashMovementLine'][] = [
  {
    incomplete: false,
    line_no: 1,
    account: account('6201', 'Beban Sewa Gudang dan Kantor Cabang'),
    account_type: 'EXPENSE',
    description: 'Sewa gudang Cakung periode Maret 2026 termasuk biaya keamanan',
    side: 'DEBIT',
    amount: '98071750.5',
    cost_center: costCenter,
  },
  {
    incomplete: false,
    line_no: 2,
    account: longAccount,
    account_type: 'EXPENSE',
    side: 'CREDIT',
    amount: '500000',
  },
];
export const movement = {
  cash_account: bankAccount,
  document_date: '2026-03-20',
  reference: 'CEK-2026-000123',
  notes: 'Pembayaran sesuai kontrak sewa nomor 014/JSM/III/2026',
  lines: cashLines,
  net_total: '97571750.5',
};
export const receipt: Schemas['CashReceipt'] = {
  provisional: false,
  ...numbered('a501', 'BKM/BCA/2026/03/0001'),
  ...movement,
  payer: 'PT Nusantara Logistik Prima',
};
export const disbursement: Schemas['CashDisbursement'] = {
  provisional: false,
  ...numbered('a601', 'BKK/BCA/2026/03/0001'),
  ...movement,
  payee: 'PT Graha Sewa Properti Indonesia',
};
export const transfer: Schemas['CashTransfer'] = {
  ...numbered('a701', 'TRF/BCA/2026/03/0001'),
  source_cash_account: bankAccount,
  destination_cash_account: { ...bankAccount, code: 'KAS', name: 'Kas Kecil Cabang Surabaya' },
  document_date: '2026-03-20',
  amount: '98071750',
  reference: 'TRF-000123',
  notes: 'Pengisian kas kecil cabang',
  fee_account: longAccount,
  fee_amount: '6500',
  fee_cost_center: costCenter,
  fee_bearer: 'SOURCE',
  outflow_amount: '98078250',
  inflow_amount: '98071750',
};
export const journal: Schemas['ManualJournal'] = {
  provisional: false,
  ...numbered('a801', 'JV/2026/03/0001'),
  journal_date: '2026-03-31',
  description: 'Penyesuaian akrual gaji dan tunjangan karyawan outsourcing Maret 2026',
  external_reference: 'PAYROLL-2026-03',
  reverse_next_month: false,
  total_debit: '98071750.5',
  total_credit: '98071750.5',
  lines: [
    {
      incomplete: false,
      account: account('6101', 'Beban Gaji dan Tunjangan Karyawan Outsourcing'),
      account_type: 'EXPENSE',
      side: 'DEBIT',
      amount: '98071750.5',
      cost_center: costCenter,
      memo: 'Akrual gaji bulan berjalan untuk seluruh penempatan',
    },
    {
      incomplete: false,
      account: account('2101', 'Utang Gaji'),
      account_type: 'LIABILITY',
      side: 'CREDIT',
      amount: '98071750.5',
    },
  ],
};

/**
 * A posted Jurnal Umum with its pembalikan bulan berikutnya, and that Draf (#607): each names the
 * other under Dokumen terkait. Ids of their own, so `npm run shoot` opens them by their addresses.
 */
const reversedId = '0190f1d2-0000-7000-8000-00000000a826';
const reversalId = '0190f1d2-0000-7000-8000-00000000a827';
export const reversedJournal: Schemas['ManualJournal'] = {
  ...journal,
  id: reversedId,
  reversals: [
    {
      id: reversalId,
      draft_code: 'DRAFT-0827',
      journal_date: '2026-04-01',
      status: 'DRAFT',
    },
  ],
};
/** A Jurnal Umum whose mark Perlu dibalik was removed once posted (#795). */
export const unmarkedJournal: Schemas['ManualJournal'] = {
  ...journal,
  id: '0190f1d2-0000-7000-8000-00000000a804',
  reversal_mark_removed_at: '2026-04-02T02:00:00Z',
  ...(postedTrail.posted_by !== undefined && { reversal_mark_removed_by: postedTrail.posted_by }),
};

export const journalReversal: Schemas['ManualJournal'] = {
  ...journal,
  id: reversalId,
  draft_code: 'DRAFT-0827',
  number: undefined,
  status: 'DRAFT',
  journal_date: '2026-04-01',
  description: `Pembalikan JV/2026/03/0001: ${journal.description}`,
  external_reference: undefined,
  trail: {
    ...journal.trail,
    // Made after its journal was posted.
    created_at: '2026-03-13T02:00:00Z',
    updated_at: '2026-03-13T02:00:00Z',
    submitted_at: undefined,
    submitted_by: undefined,
    posted_at: undefined,
    posted_by: undefined,
    journal_entry: undefined,
  },
  lines: journal.lines.map((line) => ({
    ...line,
    side: line.side === 'DEBIT' ? 'CREDIT' : 'DEBIT',
  })),
  reverses: {
    id: reversedId,
    draft_code: journal.draft_code,
    number: 'JV/2026/03/0001',
    journal_date: journal.journal_date,
    status: 'POSTED',
  },
};

/** The documents other than Faktur Penjualan, each under its own address. */
export const others = [
  { path: `/sales/customer-payments/${payment.id}`, print: true },
  { path: `/sales/credit-notes/${note.id}`, print: true },
  { path: `/sales/customer-refunds/${refund.id}`, print: false },
  { path: `/sales/opening-receivables/${opening.id}`, print: false },
  { path: `/cash-bank/receipts/${receipt.id}`, print: true },
  { path: `/cash-bank/disbursements/${disbursement.id}`, print: true },
  { path: `/cash-bank/transfers/${transfer.id}`, print: false },
  { path: `/finance/manual-journals/${journal.id}`, print: false },
];

/** The same while they wait to be posted, which have the widest buttons. */
export const waiting = [
  { at: '/sales/customer-payments', document: payment },
  { at: '/sales/credit-notes', document: note },
  { at: '/sales/customer-refunds', document: refund },
  { at: '/sales/opening-receivables', document: opening },
  { at: '/cash-bank/receipts', document: receipt },
  { at: '/cash-bank/disbursements', document: disbursement },
  { at: '/cash-bank/transfers', document: transfer },
  { at: '/finance/manual-journals', document: journal },
].map(({ at, document }) => {
  const { created_at, created_by, updated_at, updated_by, submitted_at, submitted_by } =
    postedTrail;
  const id = `0190f1d2-0000-7000-8000-00000000b${document.id.slice(-3)}`;
  // The API names the Kas & Bank documents with "cash-" in front.
  const kind = at.split('/')[2] ?? at;
  const api = at.startsWith('/cash-bank/') ? `cash-${kind}` : kind;
  return {
    path: `${at}/${id}`,
    api: `/api/v1/${api}/${id}`,
    body: {
      ...document,
      id,
      status: 'SUBMITTED',
      number: undefined,
      trail: { created_at, created_by, updated_at, updated_by, submitted_at, submitted_by },
    },
  };
});

export const apBill: Schemas['APBill'] = {
  provisional: false,
  ...numbered('a901', 'TV/2026/03/0001'),
  vendor,
  vendor_bill_number: 'INV/2026/031',
  bill_date: '2026-03-10',
  posting_date: '2026-03-12',
  due_date: '2026-04-09',
  notes: 'Pemeliharaan bulan Maret',
  lines: [
    {
      incomplete: false,
      line_no: 1,
      description: 'Jasa pemeliharaan gudang',
      account: account('6201', 'Beban Sewa Gudang dan Kantor Cabang'),
      quantity: '1',
      unit_price: '10000000',
      amount: '10000000',
      tax_code: line.tax_code,
      dpp_amount: '9166667',
      ppn_amount: '1100000',
      pph23_amount: '200000',
      ppn_computed: '1100000',
      pph23_computed: '200000',
      ppn_overridden: false,
      pph23_overridden: false,
      ppn_creditable: true,
      cost_center: costCenter,
    },
  ],
  subtotal: '10000000',
  total_dpp: '9166667',
  total_ppn: '1100000',
  total: '11100000',
  total_pph23: '200000',
  deductions: [],
  total_deductions: '0',
  deposits: [],
  total_deposit: '0',
  total_deposit_ppn: '0',
  total_deposit_pph23: '0',
  net_payable: '10900000',
  billed_vendor: {
    name: vendor.name,
    vendor_type: 'COMPANY',
    npwp: '0098765432101000',
    nitku: '0098765432101000000000',
    is_pkp: true,
    payment_term: { net_days: 30, discount_percent: '2', discount_days: 10 },
  },
  duplicates: [],
};

export const vendorDeposit: Schemas['VendorDeposit'] = {
  provisional: false,
  ...numbered('a902', 'UMV/2026/03/0001'),
  vendor,
  vendor_bill_number: 'DP/2026/007',
  bill_date: '2026-03-10',
  posting_date: '2026-03-12',
  due_date: '2026-04-09',
  notes: 'Uang muka pemeliharaan bulan April',
  description: 'Uang muka jasa pemeliharaan gudang',
  amount: '10000000',
  tax_code: line.tax_code,
  dpp_amount: '9166667',
  ppn_amount: '1100000',
  pph23_amount: '200000',
  ppn_computed: '1100000',
  pph23_computed: '200000',
  ppn_overridden: false,
  pph23_overridden: false,
  ppn_creditable: true,
  total: '11100000',
  net_payable: '10900000',
  billed_vendor: apBill.billed_vendor,
  duplicates: [],
};

export const customerDeposit: Schemas['CustomerDeposit'] = {
  ...numbered('a903', 'UMP/2026/03/0001'),
  customer,
  invoice_date: '2026-03-10',
  due_date: '2026-04-09',
  notes: 'Uang muka kontrak tahun 2026',
  provisional: false,
  description: 'Uang muka jasa pemeliharaan gudang',
  amount: '12000000',
  tax_code: line.tax_code,
  dpp_amount: '11000000',
  ppn_amount: '1320000',
  total: '13320000',
  net_total: '13320000',
  vat_collector: 'NONE',
  ppn_collected_by_customer: false,
  ppn_collected: '0',
  estimated_pph23: '240000',
  billed_customer: {
    name: customer.name,
    npwp: '0012345678901000',
    billing_address: 'Jl. Gatot Subroto 1, Jakarta',
  },
  settlement: {
    outstanding: '13320000',
    status: 'UNPAID',
    payments: [],
    credit_notes: [],
    pending_payments: [],
  },
};

export const vendorPayment: Schemas['VendorPayment'] = {
  ...numbered('a951', 'PV/BCA/2026/03/0001'),
  vendor,
  vendor_bank: {
    bank_name: 'Bank Mandiri',
    account_number: '1310099887766',
    account_holder: 'PT Mitra Teknik',
  },
  cash_account: bankAccount,
  document_date: '2026-03-20',
  reference: 'TRF-002',
  notes: 'Pelunasan bulan Maret',
  allocations: [1, 2].map((line_no) => ({
    line_no,
    bill: {
      kind: 'AP_BILL',
      id: apBill.id,
      document_id: apBill.id,
      number: `TV/2026/03/000${String(line_no)}`,
      vendor_bill_number: `INV/2026/03${String(line_no)}`,
      posting_date: '2026-03-12',
      due_date: '2026-04-09',
    },
    cash: '5450000',
    discount: '0',
    settled: '5450000',
    pending_payments: [],
  })),
  total_cash: '10900000',
  total_discount: '0',
};
