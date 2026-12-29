import type {
  AccountRef,
  CashMovementCashAccount,
  CostCenterRef,
  Currency,
  CustomerRef,
  PaymentTermRef,
  TaxCodeRef,
  VendorRef,
  DocumentListSummary,
  InvoiceHandoverListSummary,
} from '../lib/api/client';

/** The Base Currency of every test Instance. */
export const idr: Currency = { code: 'IDR', minor_unit: 2 };

/** An Account of the standard chart, its id derived from its code. */
export function account(code: string, name: string): AccountRef {
  return { id: `0190f1d2-0000-7000-8000-0000000a${code}`, code, name };
}

export const cash = account('1101', 'Kas');
/** The Account of the Cash Account BCA. */
export const bankBca = account('1102', 'Bank BCA');
/** The control Account mapped to AR_TRADE. */
export const receivables = account('1201', 'Piutang Usaha');
/** The control Account mapped to AP_TRADE. */
export const payables = account('2001', 'Utang Usaha');
/** The Account mapped to PURCHASE_DEPOSIT. */
export const purchaseDeposit = account('1402', 'Uang Muka Pembelian');
export const salesDeposit = account('2201', 'Uang Muka Penjualan');
/** The Account mapped to PPN_IN. */
export const ppnIn = account('1401', 'PPN Masukan');
/** The Account mapped to PPH23_PAYABLE. */
export const pph23Payable = account('2110', 'Utang PPh 23');
/** The Account mapped to PPN_OUT. */
export const ppnOut = account('2101', 'PPN Keluaran');
/** The Account mapped to RETAINED_EARNINGS. */
export const retained = account('3201', 'Laba Ditahan');
/** The Account mapped to OPENING_BALANCE_EQUITY. */
export const openingEquity = account('3901', 'Ekuitas Saldo Awal');
export const revenue = account('4101', 'Pendapatan Jasa');
export const otherRevenue = account('4102', 'Pendapatan Lain');
export const salaries = account('6101', 'Beban Gaji');
export const rent = account('6201', 'Beban Sewa');
/** The Beban of the fee a bank charges for a transfer. */
export const bankCharges = account('6301', 'Beban Administrasi Bank');

export const bpo: CostCenterRef = {
  id: '0190f1d2-0000-7000-8000-00000000c001',
  code: 'BPO',
  name: 'Business Process',
};

export const sinar: CustomerRef = {
  id: '0190f1d2-0000-7000-8000-0000000c0001',
  code: 'SINAR',
  name: 'PT Sinar Jaya',
};
export const budi: CustomerRef = {
  id: '0190f1d2-0000-7000-8000-0000000c0002',
  code: 'BUDI',
  name: 'CV Budi',
};

export const mitra: VendorRef = {
  id: '0190f1d2-0000-7000-8000-0000000c0101',
  code: 'MT-01',
  name: 'PT Mitra Teknik',
};

export const sumber: VendorRef = {
  id: '0190f1d2-0000-7000-8000-0000000c0102',
  code: 'SB-02',
  name: 'CV Sumber Daya',
};

export const net14: PaymentTermRef = {
  id: '0190f1d2-0000-7000-8000-0000000d0014',
  name: 'Net 14',
  net_days: 14,
};
export const net30: PaymentTermRef = {
  id: '0190f1d2-0000-7000-8000-0000000d0030',
  name: 'Net 30',
  net_days: 30,
};
export const net45: PaymentTermRef = {
  id: '0190f1d2-0000-7000-8000-0000000d0045',
  name: 'Net 45',
  net_days: 45,
};

export const jasa = {
  id: '0190f1d2-0000-7000-8000-0000000b0001',
  code: 'JASA',
  name: 'Jasa Outsourcing',
};
export const reimb = {
  id: '0190f1d2-0000-7000-8000-0000000b0002',
  code: 'REIMB',
  name: 'Reimbursement',
};

/** PPN 12% on DPP Nilai Lain 11/12 (ADR 0011). */
export const ppn12: TaxCodeRef = {
  id: '0190f1d2-0000-7000-8000-0000000d0012',
  code: 'PPN12',
  name: 'PPN 12%',
  is_active: true,
};

/** A bank Cash Account as a document of cash refers to it. */
export const bcaRef: CashMovementCashAccount = {
  id: '0190f1d2-0000-7000-8000-0000000b0002',
  code: 'BCA',
  name: 'Bank BCA Operasional',
  kind: 'BANK',
  account: bankBca,
  allow_overdraft: false,
  is_active: true,
};

export const kasKecilRef: CashMovementCashAccount = {
  id: '0190f1d2-0000-7000-8000-0000000b0001',
  code: 'KAS',
  name: 'Kas Kecil',
  kind: 'CASH',
  account: cash,
  allow_overdraft: false,
  is_active: true,
};

/** What the list of a bill to a Customer answers beside its rows, for a test that does not read it. */
export const noListSummary: DocumentListSummary = {
  queues: { all: 0, open: 0, overdue: 0, submitted: 0, no_tax_invoice: 0 },
  posted: { count: 0, total: '0', outstanding: '0' },
};

export const noHandoverSummary: InvoiceHandoverListSummary = {
  queues: { all: 0, awaiting: 0 },
  counted: { count: 0, total: '0' },
};
