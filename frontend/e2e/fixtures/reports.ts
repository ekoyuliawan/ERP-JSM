// The eight reports: figures of 13 digits and names with no space to turn at are what an Akun or
// a Pelanggan can hold.
import { type Schemas, account, idr, longName, me, unbroken } from '../fixtures.ts';
import { costCenter, journal } from './documents.ts';
import { messages } from '../../src/lib/messages/index.ts';

export const big = '9999999999999';
export const names = (count: number, name: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => ({
    ...account(String(1101 + index), name(index)),
    id: `0190f1d2-0000-7000-8000-00000b${String(100000 + index)}`,
  }));
export const accounts = names(60, (index) =>
  index === 0 ? unbroken : `Beban Sewa Gudang dan Kantor Cabang ${String(index + 1)}`,
);
export const statementAccounts = accounts.map((each) => ({
  account: each,
  amount: big,
  comparative_amount: big,
}));

export const profitAndLoss: Schemas['ProfitAndLoss'] = {
  currency: idr,
  date_from: '2026-01-01',
  date_to: '2026-04-15',
  comparative: { date_from: '2025-01-01', date_to: '2025-04-15' },
  cost_center: null,
  has_unmapped: false,
  // The last row is Laba (Rugi) Bersih, the final total of the report, and the first Pendapatan,
  // which the others are shares of.
  rows: Array.from({ length: 30 }, (_, index) => {
    const subtotal = index % 5 === 4;
    const final = index === 29;
    return {
      kind: subtotal ? 'SUBTOTAL' : 'REPORT_LINE',
      code: index === 0 ? 'REVENUE' : final ? 'NET_PROFIT' : `POS_${String(index)}`,
      label: final
        ? 'Laba (Rugi) Bersih'
        : subtotal
          ? 'Laba (Rugi) Usaha'
          : `Beban umum dan administrasi ${String(index)}`,
      amount: subtotal ? `-${big}` : big,
      comparative_amount: big,
      accounts: index === 0 ? statementAccounts : [],
    };
  }),
};
export const balanceSheet: Schemas['BalanceSheet'] = {
  currency: idr,
  as_of: '2026-04-15',
  fiscal_year_start: '2026-01-01',
  comparative_as_of: '2025-12-31',
  has_unmapped: false,
  rows: Array.from({ length: 30 }, (_, index) => ({
    kind: index === 29 ? 'TOTAL' : 'REPORT_LINE',
    code: `POS_${String(index)}`,
    label: index === 29 ? 'Total Aset' : `Aset tetap dan akumulasi penyusutan ${String(index)}`,
    amount: big,
    comparative_amount: big,
    accounts: index === 0 ? statementAccounts : [],
  })),
};
export const cashFlow: Schemas['CashFlow'] = {
  currency: idr,
  date_from: '2026-01-01',
  date_to: '2026-04-15',
  comparative: { date_from: '2025-01-01', date_to: '2025-04-15' },
  has_unmapped: false,
  rows: Array.from({ length: 30 }, (_, index) => {
    const heading = index % 10 === 0;
    return {
      kind: index === 29 ? 'TOTAL' : heading ? 'HEADING' : index % 5 === 4 ? 'SUBTOTAL' : 'LINE',
      code: `BARIS_${String(index)}`,
      label:
        index === 29 ? 'Saldo akhir kas' : `Pembayaran beban usaha dan karyawan ${String(index)}`,
      amount: heading ? null : `-${big}`,
      comparative_amount: heading ? null : big,
      accounts: index === 1 ? statementAccounts : [],
    };
  }),
};
export const amounts = {
  opening_debit: big,
  opening_credit: big,
  debit: big,
  credit: big,
  closing_debit: big,
  closing_credit: big,
};
export const trialBalance: Schemas['TrialBalance'] = {
  currency: idr,
  date_from: '2026-04-01',
  date_to: '2026-04-30',
  rows: accounts.map((each) => ({ account: each, ...amounts })),
  totals: amounts,
};
export const balance: Schemas['Balance'] = { amount: big, side: 'DEBIT' };
const ledgerLines = (count: number): Schemas['GeneralLedger']['items'] =>
  Array.from({ length: count }, (_, index) => ({
    entry_date: '2026-04-10',
    source_type: 'MANUAL_JOURNAL',
    source_id: journal.id,
    source_number: `JV/2026/04/${String(1000 + index)}`,
    entry_kind: index === 1 ? 'REVERSAL' : 'ORIGINAL',
    description: index === 0 ? unbroken : 'Penyesuaian akrual gaji dan tunjangan karyawan',
    memo: index === 0 ? unbroken : 'Akrual bulan berjalan',
    cost_center: { ...costCenter, name: index === 0 ? unbroken : costCenter.name },
    side: 'DEBIT',
    amount: big,
    balance,
  }));
export const generalLedger: Schemas['GeneralLedger'] = {
  account: account('1102', 'Bank BCA'),
  currency: idr,
  date_from: '2026-04-01',
  date_to: '2026-04-30',
  opening_balance: balance,
  closing_balance: balance,
  total_debit: '9999999999999.99',
  total_credit: '9999999999999.99',
  total: 120,
  items: ledgerLines(50),
};
/** All 120 of them in one answer, as paper collects them in pages of 200. */
export const wholeGeneralLedger: Schemas['GeneralLedger'] = {
  ...generalLedger,
  items: ledgerLines(120),
};
/** A Pelanggan's or Vendor's name of 31 letters, the length an ordinary one may have. */
export const partyName = 'PT Graha Medika Sejahtera Utama';
/** What the server writes on a journal of each kind that reaches a bank account, by its number. */
export const journalsOfDocuments = (
  [
    ['PP/MANDIRIGIRO1/2026/12/0001', (n: string) => `Penerimaan Pelanggan ${n} dari ${partyName}`],
    [
      'PDP/MANDIRIGIRO1/2026/12/0001',
      (n: string) => `Pengembalian Dana Pelanggan ${n} kepada ${partyName}`,
    ],
    ['PV/MANDIRIGIRO1/2026/12/0001', (n: string) => `Pembayaran Vendor ${n} kepada ${partyName}`],
    ['BKK/MANDIRIGIRO1/2026/12/0001', (n: string) => `Kas Keluar ${n} kepada ${partyName}`],
    ['INV/2026/12/0001', (n: string) => `Faktur Penjualan ${n} - ${partyName}`],
    ['UMP/2026/12/0001', (n: string) => `Uang Muka Pelanggan ${n} - ${partyName}`],
  ] as const
).map(([number, say]) => ({ number, description: say(number) }));
/** A Buku Besar of those, with the figures of an ordinary company. */
export const namedLedger: Schemas['GeneralLedger'] = {
  ...generalLedger,
  opening_balance: { amount: '4269226500', side: 'DEBIT' },
  closing_balance: { amount: '6062572125', side: 'DEBIT' },
  total_debit: '2076407250',
  total_credit: '283061625',
  total: journalsOfDocuments.length,
  items: journalsOfDocuments.map(({ number, description }, index) => ({
    entry_date: '2026-04-10',
    source_type: 'MANUAL_JOURNAL',
    source_id: journal.id,
    source_number: number,
    entry_kind: 'ORIGINAL',
    description,
    side: index % 2 === 0 ? 'DEBIT' : 'CREDIT',
    amount: '248501250',
    balance: { amount: '4517727750', side: 'DEBIT' },
  })),
};
export const buckets: Schemas['AgingAmounts'] = {
  current: big,
  days_1_30: big,
  days_31_60: big,
  days_61_90: big,
  over_90: big,
  total: big,
};
export const receivablesAging: Schemas['ReceivablesAging'] = {
  currency: idr,
  as_of: '2026-04-15',
  customers: Array.from({ length: 12 }, (_, index) => ({
    customer: {
      id: `0190f1d2-0000-7000-8000-00000c${String(100000 + index)}`,
      code: `PLG-${String(index + 1)}`,
      name: index === 0 ? unbroken : longName,
    },
    invoices: (['CURRENT', 'DAYS_1_30', 'OVER_90'] as const).map((bucket, at) => ({
      kind: 'SALES_INVOICE',
      id: `0190f1d2-0000-7000-8000-00000d${String(100000 + index * 10 + at)}`,
      number: `INV/2026/03/${String(1000 + index * 10 + at)}`,
      invoice_date: '2026-03-10',
      due_date: '2026-04-09',
      days_overdue: 6,
      outstanding: big,
      bucket,
    })),
    buckets,
    credit: big,
    balance: big,
  })),
  totals: { buckets, credit: big, balance: big },
};

/** The number of an old invoice is typed by hand, so it can be as long as a name. */
export const agingWithOldInvoice: Schemas['ReceivablesAging'] = {
  ...receivablesAging,
  customers: receivablesAging.customers.map((each) => ({
    ...each,
    invoices: each.invoices.map((invoice, index) =>
      index === 0 ? { ...invoice, kind: 'OPENING_RECEIVABLE', number: unbroken } : invoice,
    ),
  })),
};

export const payablesAging: Schemas['PayablesAging'] = {
  currency: idr,
  as_of: '2026-04-15',
  vendors: Array.from({ length: 12 }, (_, index) => ({
    vendor: {
      id: `0190f1d2-0000-7000-8000-00000e${String(100000 + index)}`,
      code: `PMS-${String(index + 1)}`,
      name: index === 0 ? unbroken : longName,
    },
    bills: (['CURRENT', 'DAYS_1_30', 'OVER_90'] as const).map((bucket, at) => ({
      kind: 'AP_BILL',
      id: `0190f1d2-0000-7000-8000-00000f${String(100000 + index * 10 + at)}`,
      number: `TV/2026/03/${String(1000 + index * 10 + at)}`,
      vendor_bill_number: `INV-${String(index * 10 + at)}`,
      bill_date: '2026-03-10',
      due_date: '2026-04-09',
      days_overdue: 6,
      outstanding: big,
      bucket,
    })),
    buckets,
  })),
  totals: buckets,
};

/** The number a Vendor gave is typed by hand, so it can be as long as a name. */
export const payablesWithLongNumber: Schemas['PayablesAging'] = {
  ...payablesAging,
  vendors: payablesAging.vendors.map((each) => ({
    ...each,
    bills: each.bills.map((bill, index) =>
      index === 0 ? { ...bill, vendor_bill_number: unbroken } : bill,
    ),
  })),
};

const vatKinds = [
  'SALES_INVOICE',
  'CREDIT_NOTE',
  'AP_BILL',
  'VENDOR_DEPOSIT',
  'CUSTOMER_DEPOSIT',
] as const;
const vatSection = (kind: (typeof vatKinds)[number], count: number): Schemas['VATSection'] => ({
  rows: Array.from({ length: count }, (_, index) => ({
    kind,
    document_id: `0190f1d2-0000-7000-8000-0000${String(vatKinds.indexOf(kind))}a${String(100000 + index)}`,
    document_number: `INV/2026/04/${String(1000 + index)}`,
    document_date: '2026-04-10',
    party_name: index === 0 ? unbroken : longName,
    party_npwp: '01.234.567.8-901.000',
    tax_invoice_number: '010.000-26.00000001',
    tax_invoice_date: index === 1 ? null : '2026-04-10',
    void_date: null,
    dpp: big,
    ppn: big,
    late_credit: index === 2,
    receipt_voided: false,
  })),
  total_dpp: big,
  total_ppn: big,
});
const vatLedger: Schemas['VATLedger'] = {
  account: account('2103', 'PPN Keluaran'),
  reported: big,
  movement: big,
  difference: big,
};
export const vatReport: Schemas['VATReport'] = {
  currency: idr,
  period: '2026-04',
  date_from: '2026-04-01',
  date_to: '2026-04-30',
  output: vatSection('SALES_INVOICE', 12),
  output_not_received: vatSection('CUSTOMER_DEPOSIT', 3),
  credit_notes: vatSection('CREDIT_NOTE', 3),
  input: vatSection('AP_BILL', 12),
  input_without_tax_invoice: vatSection('AP_BILL', 3),
  input_not_creditable: vatSection('VENDOR_DEPOSIT', 3),
  // A Nota Kredit's amounts are negative here, so the widest figure is one with a minus.
  output_collected: {
    ...vatSection('CUSTOMER_DEPOSIT', 2),
    rows: [
      ...vatSection('CUSTOMER_DEPOSIT', 2).rows,
      ...vatSection('CREDIT_NOTE', 1).rows.map((row) => ({
        ...row,
        dpp: `-${big}`,
        ppn: `-${big}`,
      })),
    ],
  },
  voided_later: vatSection('SALES_INVOICE', 2).rows.map((row) => ({
    ...row,
    void_date: '2026-05-03',
  })),
  balance: `-${big}`,
  output_ledger: vatLedger,
  input_ledger: { ...vatLedger, account: account('1105', 'PPN Masukan') },
};

export const answers = {
  '/api/v1/me': { ...me, permissions: [...me.permissions, 'journal_entry.read'] },
  '/api/v1/reports/general-ledger/options': {
    accounts: [generalLedger.account],
    cost_centers: [costCenter],
  },
  '/api/v1/reports/profit-and-loss': profitAndLoss,
  '/api/v1/reports/balance-sheet': balanceSheet,
  '/api/v1/reports/cash-flow': cashFlow,
  '/api/v1/reports/trial-balance': trialBalance,
  '/api/v1/reports/general-ledger': generalLedger,
  '/api/v1/reports/receivables-aging': receivablesAging,
  '/api/v1/reports/payables-aging': payablesAging,
  '/api/v1/reports/vat': vatReport,
};

const text = messages.reports;
/** Each report with a figure it shows once loaded, and the text of its last row. */
export const reports = [
  {
    name: 'Laba Rugi',
    path: '/finance/profit-and-loss?compare=true',
    title: text.profitAndLossTitle,
    column: '1 Jan 2026 – 15 Apr 2026',
    last: 'Laba (Rugi) Usaha',
  },
  {
    name: 'Neraca',
    path: '/finance/balance-sheet?compare=true',
    title: text.balanceSheetTitle,
    column: '15 Apr 2026',
    last: 'Total Aset',
  },
  {
    name: 'Arus Kas',
    path: '/finance/cash-flow?compare=true',
    title: text.cashFlowTitle,
    column: '1 Jan 2026 – 15 Apr 2026',
    last: 'Saldo akhir kas',
  },
  {
    name: 'Laporan PPN',
    path: '/finance/vat-report?period=2026-04',
    title: messages.vatReport.title,
    column: messages.vatReport.dppColumn,
    last: messages.vatReport.input,
  },
  {
    name: 'Neraca Saldo',
    path: '/finance/trial-balance',
    title: text.trialBalanceTitle,
    column: text.openingGroup,
    last: text.totalLabel,
  },
  {
    name: 'Buku Besar',
    path: `/finance/general-ledger?account_id=${generalLedger.account.id}`,
    title: text.generalLedgerTitle,
    column: text.balanceLabel,
    last: 'JV/2026/04/1049',
  },
  {
    name: 'Umur Piutang',
    path: '/sales/receivables-aging',
    title: messages.receivablesAging.title,
    column: messages.receivablesAging.customerOrInvoiceLabel,
    last: text.totalLabel,
  },
  {
    name: 'Umur Utang',
    path: '/purchasing/payables-aging',
    title: messages.payablesAging.title,
    column: messages.payablesAging.vendorOrBillLabel,
    last: text.totalLabel,
  },
] as const;

// Paper has one width, so a print is opened with figures and names of an ordinary length.
const toOrdinary = (worst: Record<string, unknown>) =>
  JSON.parse(
    JSON.stringify(worst).replaceAll(big, '1284990000').replaceAll(unbroken, longName),
  ) as Record<string, unknown>;

/** What a printed report is answered with, at its worst and on an ordinary day. */
export const paperAnswers = {
  ...answers,
  '/api/v1/reports/general-ledger': wholeGeneralLedger,
};
export const ordinary = toOrdinary(answers);
export const ordinaryPaper = toOrdinary(paperAnswers);

const rows = names(4, (index) => ['Kas', 'Bank BCA', 'Piutang Usaha', 'Utang Usaha'][index] ?? '');
// Opening balance, movement, and closing balance of each, on the Debit or the Credit side.
const side = (debit: boolean, amount: string) => (debit ? [amount, '0'] : ['0', amount]);
const each = (
  debit: boolean,
  opening: string,
  moved: [string, string],
  closing: string,
): Schemas['TrialBalanceAmounts'] => {
  const [opening_debit = '0', opening_credit = '0'] = side(debit, opening);
  const [closing_debit = '0', closing_credit = '0'] = side(debit, closing);
  return {
    opening_debit,
    opening_credit,
    debit: moved[0],
    credit: moved[1],
    closing_debit,
    closing_credit,
  };
};
const figures = [
  each(true, '12500000.5', ['0', '4000000'], '8500000.5'),
  each(true, '98071750', ['13320000', '10000000'], '101391750'),
  each(true, '0', ['750000', '0'], '750000'),
  each(false, '110571750.5', ['4000000', '4070000'], '110641750.5'),
];
export const shownTrialBalance: Schemas['TrialBalance'] = {
  ...trialBalance,
  rows: rows.map((account, index) => ({ account, ...figures[index] })),
  totals: {
    opening_debit: '110571750.5',
    opening_credit: '110571750.5',
    debit: '18070000',
    credit: '18070000',
    closing_debit: '110641750.5',
    closing_credit: '110641750.5',
  },
};
