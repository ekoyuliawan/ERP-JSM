import type {
  CustomerDeposit,
  AccountRef,
  APBill,
  CashDisbursement,
  CashReceipt,
  CashTransfer,
  CostCenterRef,
  CreditNote,
  CustomerPayment,
  CustomerRefund,
  DocumentStatus,
  DocumentTrail,
  JournalEntry,
  JournalEntryLine,
  JournalSide,
  ManualJournal,
  Me,
  OpeningPayable,
  OpeningReceivable,
  SalesInvoice,
  VendorDeposit,
  VendorPayment,
} from '../lib/api/client';
import { admin } from './auth';
import {
  bankBca,
  bankCharges,
  bcaRef,
  bpo,
  budi,
  cash,
  idr,
  jasa,
  kasKecilRef,
  mitra,
  openingEquity,
  payables,
  pph23Payable,
  ppn12,
  ppnIn,
  ppnOut,
  purchaseDeposit,
  receivables,
  rent,
  revenue,
  salaries,
  salesDeposit,
  sinar,
  sumber,
} from './fixtures';

/** What every Source Document carries apart from its own fields (ADR 0015). */
interface SourceDocument {
  id: string;
  status: DocumentStatus;
  number?: string;
  currency: { code: string };
  exchange_rate: string;
  version: number;
  trail: DocumentTrail;
}

/** Who submitted and who posted; anyone left out is admin, who also voids. */
export interface Actors {
  submittedBy?: Me;
  postedBy?: Me;
}

/**
 * Builds one Source Document at each status of its cycle, each from the Draf before it: Diajukan
 * adds who submitted it, Diposting its official number and the Journal Entry it wrote, and
 * Dibatalkan the void date, reason and Jurnal Pembalik. Fields given to any stage change the Draf
 * every later stage is built from, so the Journal Entry always matches the lines it posts; a
 * version given is the version of the document returned.
 */
export interface DocumentFixtures<D extends SourceDocument> {
  draft(fields?: Partial<D>): D;
  submitted(fields?: Partial<D>, actors?: Actors): D;
  posted(fields?: Partial<D>, actors?: Actors): D;
  voided(fields?: Partial<D>, actors?: Actors): D;
}

/** The parts of a Journal Entry a document decides; the rest follows from the document. */
interface EntryPlan {
  entry_date: string;
  description: string;
  lines: {
    account: AccountRef;
    side: JournalSide;
    amount: string;
    cost_center?: CostCenterRef;
    memo?: string;
  }[];
}

interface Cycle<D extends SourceDocument> {
  draft: D;
  sourceType: string;
  number: string;
  /** The moments the cycle steps happen at, in order. */
  submittedAt: string;
  postedAt: string;
  voidedAt: string;
  voidDate: string;
  voidReason: string;
  entryOf(posted: D): EntryPlan;
  /** What submitting adds besides the trail, such as the billed customer a Sales Invoice freezes. */
  onSubmit?: Partial<D>;
}

function actor(me: Me): DocumentTrail['created_by'] {
  return { id: me.id, email: me.email, name: me.name };
}

/** The builders post at rate 1 only, so the base amount is the transaction amount. */
function entryLine(document: SourceDocument, line: EntryPlan['lines'][number]): JournalEntryLine {
  if (!/^1(\.0*)?$/.test(document.exchange_rate)) {
    throw new Error('the document builders post at exchange rate 1 only');
  }
  return {
    account: given(line.account),
    side: line.side,
    currency_code: document.currency.code,
    exchange_rate: document.exchange_rate,
    amount_tx: line.amount,
    amount_base: line.amount,
    ...(line.cost_center === undefined ? {} : { cost_center: line.cost_center }),
    ...(line.memo === undefined ? {} : { memo: line.memo }),
  };
}

function opposite(side: JournalSide): JournalSide {
  return side === 'DEBIT' ? 'CREDIT' : 'DEBIT';
}

function documentFixtures<D extends SourceDocument>(cycle: Cycle<D>): DocumentFixtures<D> {
  const entryId = `${cycle.draft.id.slice(0, -4)}e001`;
  const reversalId = `${cycle.draft.id.slice(0, -4)}e002`;

  function draft(fields: Partial<D> = {}): D {
    return { ...cycle.draft, ...fields };
  }

  /** The Draf the fields describe, at the Draf's own version whatever version they give. */
  function content(fields: Partial<D>): D {
    return { ...draft(fields), version: cycle.draft.version };
  }

  function withVersion(document: D, fields: Partial<D>): D {
    return fields.version === undefined ? document : { ...document, version: fields.version };
  }

  function submit(before: D, actors: Actors): D {
    return {
      ...cycle.onSubmit,
      ...before,
      status: 'SUBMITTED',
      version: before.version + 1,
      trail: {
        ...before.trail,
        updated_at: cycle.submittedAt,
        updated_by: actor(actors.submittedBy ?? admin),
        submitted_at: cycle.submittedAt,
        submitted_by: actor(actors.submittedBy ?? admin),
      },
    };
  }

  function post(before: D, actors: Actors): D {
    const numbered = { ...before, number: cycle.number, status: 'POSTED' as const };
    const entry = cycle.entryOf(numbered);
    const journalEntry: JournalEntry = {
      id: entryId,
      entry_date: entry.entry_date,
      entry_kind: 'ORIGINAL',
      source_type: cycle.sourceType,
      source_number: cycle.number,
      description: entry.description,
      lines: entry.lines.map((line) => entryLine(numbered, line)),
    };
    return {
      ...numbered,
      version: before.version + 1,
      trail: {
        ...before.trail,
        updated_at: cycle.postedAt,
        updated_by: actor(actors.postedBy ?? admin),
        posted_at: cycle.postedAt,
        posted_by: actor(actors.postedBy ?? admin),
        journal_entry: journalEntry,
      },
    };
  }

  function voidPosted(before: D): D {
    const original = before.trail.journal_entry;
    if (original === undefined) {
      throw new Error('a posted document carries its Journal Entry');
    }
    return {
      ...before,
      status: 'VOIDED',
      version: before.version + 1,
      trail: {
        ...before.trail,
        updated_at: cycle.voidedAt,
        updated_by: actor(admin),
        voided_at: cycle.voidedAt,
        voided_by: actor(admin),
        void_date: cycle.voidDate,
        void_reason: cycle.voidReason,
        reversal_journal_entry: {
          ...original,
          id: reversalId,
          entry_date: cycle.voidDate,
          entry_kind: 'REVERSAL',
          description: cycle.voidReason,
          reverses_journal_entry_id: original.id,
          lines: original.lines.map((line) => ({ ...line, side: opposite(line.side) })),
        },
      },
    };
  }

  function submitted(fields: Partial<D> = {}, actors: Actors = {}): D {
    return withVersion(submit(content(fields), actors), fields);
  }

  function posted(fields: Partial<D> = {}, actors: Actors = {}): D {
    return withVersion(post(submit(content(fields), actors), actors), fields);
  }

  function voided(fields: Partial<D> = {}, actors: Actors = {}): D {
    return withVersion(voidPosted(post(submit(content(fields), actors), actors)), fields);
  }

  return { draft, submitted, posted, voided };
}

/** The trail of a Draf created on day at 09:00 WIB and last changed an hour later. */
function draftTrail(day: string): DocumentTrail {
  return {
    created_at: `${day}T02:00:00Z`,
    created_by: actor(admin),
    updated_at: `${day}T03:00:00Z`,
    updated_by: actor(admin),
  };
}

/** The document as approved by a User of that name (spec 675). */
export function approvedBy<D extends { trail: DocumentTrail }>(document: D, name: string): D {
  return {
    ...document,
    trail: {
      ...document.trail,
      approved_at: '2026-12-11T03:00:00Z',
      approved_by: { ...actor(admin), name },
    },
  };
}

/** Gaji Desember: Beban Gaji against Kas, balanced, so every stage can post it. */
export const manualJournal = documentFixtures<ManualJournal>({
  draft: {
    provisional: false,
    reverse_next_month: false,
    id: '0190f1d2-0000-7000-8000-00000000a001',
    draft_code: 'DRAFT-0007',
    journal_date: '2026-12-10',
    description: 'Gaji Desember',
    status: 'DRAFT',
    currency: idr,
    exchange_rate: '1',
    total_debit: '1500000.5',
    total_credit: '1500000.5',
    lines: [
      {
        incomplete: false,
        account: salaries,
        account_type: 'EXPENSE',
        side: 'DEBIT',
        amount: '1500000.5',
        cost_center: bpo,
        memo: 'BPO',
      },
      {
        incomplete: false,
        account: cash,
        account_type: 'ASSET',
        side: 'CREDIT',
        amount: '1500000.5',
      },
    ],
    version: 3,
    trail: draftTrail('2026-12-10'),
  },
  sourceType: 'MANUAL_JOURNAL',
  number: 'JV/2026/12/0001',
  submittedAt: '2026-12-11T01:00:00Z',
  postedAt: '2026-12-11T02:00:00Z',
  voidedAt: '2026-12-15T03:00:00Z',
  voidDate: '2026-12-15',
  voidReason: 'Salah Akun',
  entryOf: (journal) => ({
    entry_date: journal.journal_date,
    description: journal.description,
    lines: journal.lines.map(({ account, side, amount, cost_center, memo }) => ({
      account: given(account),
      side,
      amount: given(amount),
      ...(cost_center === undefined ? {} : { cost_center }),
      ...(memo === undefined ? {} : { memo }),
    })),
  }),
});

/** What a posted document always names, which a Draf saved incomplete may not. */
function given<Value>(value: Value | undefined): Value {
  if (value === undefined) {
    throw new Error('the fixture leaves out what a posted document names');
  }
  return value;
}

function isZero(amount: string): boolean {
  return /^0(\.0*)?$/.test(amount);
}

/**
 * One month of outsourcing for PT Sinar Jaya, taxed PPN 12% on DPP Nilai Lain 11/12. Posting
 * writes the Journal Entry the server would (spec #54): Piutang Usaha debited by the Total, each
 * line's Revenue Account credited by its amount, and PPN Keluaran by the total PPN.
 */
export const salesInvoice = documentFixtures<SalesInvoice>({
  draft: {
    id: '0190f1d2-0000-7000-8000-00000000f001',
    draft_code: 'DRAFT-0001',
    status: 'DRAFT',
    customer: sinar,
    invoice_date: '2026-03-10',
    due_date: '2026-04-09',
    currency: idr,
    exchange_rate: '1',
    lines: [
      {
        line_no: 1,
        item: jasa,
        description: 'Jasa Outsourcing Maret',
        quantity: '1',
        unit: 'Orang',
        unit_price: '12000000',
        amount: '12000000',
        tax_code: ppn12,
        dpp_amount: '11000000',
        ppn_amount: '1320000',
        revenue_account: revenue,
        cost_center: bpo,
        cancelled: '0',
        incomplete: false,
      },
    ],
    provisional: false,
    subtotal: '12000000',
    total_dpp: '11000000',
    total_ppn: '1320000',
    total: '13320000',
    deposits: [],
    total_deposit: '0',
    total_deposit_ppn: '0',
    vat_collector: 'NONE',
    ppn_collected_by_customer: false,
    ppn_collected: '0',
    net_total: '13320000',
    version: 3,
    trail: draftTrail('2026-03-10'),
  },
  onSubmit: {
    billed_customer: {
      name: 'PT Sinar Jaya',
      npwp: '0012345678901000',
      nitku: '0012345678901000000000',
      billing_address: 'Jl. Gatot Subroto 1, Jakarta',
    },
  },
  sourceType: 'SALES_INVOICE',
  number: 'INV/2026/03/0001',
  submittedAt: '2026-03-11T02:00:00Z',
  postedAt: '2026-03-12T02:00:00Z',
  voidedAt: '2026-04-02T02:00:00Z',
  voidDate: '2026-04-02',
  voidReason: 'Salah harga',
  entryOf: (invoice) => ({
    entry_date: invoice.invoice_date,
    description: `Faktur Penjualan ${invoice.number ?? ''} - ${invoice.billed_customer?.name ?? invoice.customer.name}`,
    lines: [
      {
        account: receivables,
        side: 'DEBIT',
        amount: invoice.total,
        ...(invoice.customer_reference === undefined ? {} : { memo: invoice.customer_reference }),
      },
      ...invoice.lines
        .filter((line) => !isZero(line.amount ?? '0'))
        .map((line) => ({
          // Only a complete invoice is posted, whose lines have an account and an amount.
          account: line.revenue_account ?? revenue,
          side: 'CREDIT' as const,
          amount: line.amount ?? '0',
          ...(line.cost_center === undefined ? {} : { cost_center: line.cost_center }),
          memo: line.description,
        })),
      ...(isZero(invoice.total_ppn)
        ? []
        : [{ account: ppnOut, side: 'CREDIT' as const, amount: invoice.total_ppn }]),
    ],
  }),
});

/**
 * The advance asked of PT Sinar Jaya before the service of salesInvoice, taxed like it (spec #488).
 * Posting debits Piutang Usaha and credits Uang Muka Penjualan and PPN Keluaran.
 */
export const customerDeposit = documentFixtures<CustomerDeposit>({
  draft: {
    id: '0190f1d2-0000-7000-8000-00000000f401',
    draft_code: 'DRAFT-0001',
    status: 'DRAFT',
    customer: sinar,
    invoice_date: '2026-03-10',
    due_date: '2026-04-09',
    currency: idr,
    exchange_rate: '1',
    description: 'Uang muka jasa outsourcing',
    amount: '12000000',
    tax_code: ppn12,
    dpp_amount: '11000000',
    ppn_amount: '1320000',
    total: '13320000',
    net_total: '13320000',
    vat_collector: 'NONE',
    ppn_collected_by_customer: false,
    ppn_collected: '0',
    provisional: false,
    version: 3,
    trail: draftTrail('2026-03-10'),
  },
  onSubmit: {
    billed_customer: {
      name: 'PT Sinar Jaya',
      npwp: '0012345678901000',
      nitku: '0012345678901000000000',
      billing_address: 'Jl. Gatot Subroto 1, Jakarta',
    },
  },
  sourceType: 'CUSTOMER_DEPOSIT',
  number: 'UMP/2026/03/0001',
  submittedAt: '2026-03-11T02:00:00Z',
  postedAt: '2026-03-12T02:00:00Z',
  voidedAt: '2026-04-02T02:00:00Z',
  voidDate: '2026-04-02',
  voidReason: 'Salah harga',
  entryOf: (deposit) => ({
    entry_date: deposit.invoice_date,
    description: `Uang Muka Pelanggan ${deposit.number ?? ''} - ${deposit.billed_customer?.name ?? deposit.customer.name}`,
    lines: [
      { account: receivables, side: 'DEBIT', amount: deposit.total },
      {
        account: salesDeposit,
        side: 'CREDIT',
        amount: deposit.amount ?? '0',
        memo: deposit.description,
      },
      { account: ppnOut, side: 'CREDIT', amount: deposit.ppn_amount ?? '0' },
    ],
  }),
});

/**
 * A month of maintenance by PT Mitra Teknik, taxed PPN 12% on DPP Nilai Lain 11/12 with PPh 23 2%
 * withheld (spec #436). Posting writes the Journal Entry the server would: Beban and PPN Masukan
 * debited, Utang PPh 23 and Utang Usaha credited.
 */
export const apBill = documentFixtures<APBill>({
  draft: {
    provisional: false,
    id: '0190f1d2-0000-7000-8000-00000000b001',
    draft_code: 'DRAFT-0001',
    status: 'DRAFT',
    vendor: mitra,
    vendor_bill_number: 'INV/2026/031',
    bill_date: '2026-03-10',
    posting_date: '2026-03-12',
    due_date: '2026-04-09',
    currency: idr,
    exchange_rate: '1',
    lines: [
      {
        incomplete: false,
        line_no: 1,
        description: 'Jasa pemeliharaan',
        account: salaries,
        quantity: '1',
        unit_price: '10000000',
        amount: '10000000',
        tax_code: ppn12,
        dpp_amount: '9166667',
        ppn_amount: '1100000',
        pph23_amount: '200000',
        ppn_computed: '1100000',
        pph23_computed: '200000',
        ppn_overridden: false,
        pph23_overridden: false,
        ppn_creditable: true,
        cost_center: bpo,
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
      name: 'PT Mitra Teknik',
      vendor_type: 'COMPANY',
      npwp: '0098765432101000',
      is_pkp: true,
      payment_term: { net_days: 30 },
    },
    duplicates: [],
    version: 3,
    trail: draftTrail('2026-03-10'),
  },
  sourceType: 'AP_BILL',
  number: 'TV/2026/03/0001',
  submittedAt: '2026-03-12T02:00:00Z',
  postedAt: '2026-03-13T02:00:00Z',
  voidedAt: '2026-04-02T02:00:00Z',
  voidDate: '2026-04-02',
  voidReason: 'Salah input',
  entryOf: (bill) => ({
    entry_date: bill.posting_date,
    description: `Tagihan Vendor ${bill.number ?? ''} - ${bill.billed_vendor.name}`,
    lines: [
      ...bill.lines.map((line) => ({
        account: given(line.account),
        side: 'DEBIT' as const,
        amount: given(line.amount),
        ...(line.cost_center === undefined ? {} : { cost_center: line.cost_center }),
        memo: line.description,
      })),
      { account: ppnIn, side: 'DEBIT' as const, amount: bill.total_ppn },
      { account: pph23Payable, side: 'CREDIT' as const, amount: bill.total_pph23 },
      {
        account: payables,
        side: 'CREDIT' as const,
        amount: bill.net_payable,
        memo: bill.vendor_bill_number,
      },
    ],
  }),
});

/**
 * The advance PT Mitra Teknik asks before its maintenance, taxed like apBill (spec #436). Posting
 * debits Uang Muka Pembelian and PPN Masukan, and credits Utang PPh 23 and Utang Usaha.
 */
export const vendorDeposit = documentFixtures<VendorDeposit>({
  draft: {
    provisional: false,
    id: '0190f1d2-0000-7000-8000-00000000b401',
    draft_code: 'DRAFT-0001',
    status: 'DRAFT',
    vendor: mitra,
    vendor_bill_number: 'DP/2026/007',
    bill_date: '2026-03-10',
    posting_date: '2026-03-12',
    due_date: '2026-04-09',
    currency: idr,
    exchange_rate: '1',
    description: 'Uang muka jasa pemeliharaan',
    amount: '10000000',
    tax_code: ppn12,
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
    billed_vendor: {
      name: 'PT Mitra Teknik',
      vendor_type: 'COMPANY',
      npwp: '0098765432101000',
      is_pkp: true,
      payment_term: { net_days: 30 },
    },
    duplicates: [],
    version: 3,
    trail: draftTrail('2026-03-10'),
  },
  sourceType: 'VENDOR_DEPOSIT',
  number: 'UMV/2026/03/0001',
  submittedAt: '2026-03-12T02:00:00Z',
  postedAt: '2026-03-13T02:00:00Z',
  voidedAt: '2026-04-02T02:00:00Z',
  voidDate: '2026-04-02',
  voidReason: 'Salah input',
  entryOf: (deposit) => ({
    entry_date: deposit.posting_date,
    description: `Uang Muka Vendor ${deposit.number ?? ''} - ${deposit.billed_vendor.name}`,
    lines: [
      {
        account: purchaseDeposit,
        side: 'DEBIT' as const,
        amount: given(deposit.amount),
        memo: deposit.description,
      },
      { account: ppnIn, side: 'DEBIT' as const, amount: given(deposit.ppn_amount) },
      { account: pph23Payable, side: 'CREDIT' as const, amount: given(deposit.pph23_amount) },
      {
        account: payables,
        side: 'CREDIT' as const,
        amount: deposit.net_payable,
        memo: deposit.vendor_bill_number,
      },
    ],
  }),
});

/**
 * Two old invoices of two Customers carried into the books at go-live. Posting writes the
 * Journal Entry the server would (spec #144): Piutang Usaha debited once per row, Ekuitas Saldo
 * Awal credited by the total.
 */
export const openingReceivable = documentFixtures<OpeningReceivable>({
  draft: {
    id: '0190f1d2-0000-7000-8000-00000000d001',
    draft_code: 'DRAFT-0001',
    status: 'DRAFT',
    document_date: '2026-01-01',
    currency: idr,
    exchange_rate: '1',
    lines: [
      {
        id: '0190f1d2-0000-7000-8000-00000000d101',
        line_no: 1,
        customer: sinar,
        invoice_number: 'INV-2025/0412',
        invoice_date: '2025-11-20',
        due_date: '2025-12-20',
        outstanding_amount: '13320000',
        estimated_pph23: '240000',
      },
      {
        id: '0190f1d2-0000-7000-8000-00000000d102',
        line_no: 2,
        customer: budi,
        invoice_number: 'FP-0099',
        invoice_date: '2025-12-05',
        due_date: '2026-01-04',
        outstanding_amount: '5000000.5',
        estimated_pph23: '0',
      },
    ],
    total: '18320000.5',
    version: 3,
    trail: draftTrail('2025-12-28'),
  },
  sourceType: 'OPENING_RECEIVABLE',
  number: 'SAP/2026/0001',
  submittedAt: '2025-12-29T02:00:00Z',
  postedAt: '2025-12-30T02:00:00Z',
  voidedAt: '2026-01-05T02:00:00Z',
  voidDate: '2026-01-05',
  voidReason: 'Salah angka',
  entryOf: (document) => ({
    entry_date: document.document_date,
    description: `Saldo Awal Piutang ${document.number ?? ''}`,
    lines: [
      ...document.lines.map((line) => ({
        account: receivables,
        side: 'DEBIT' as const,
        amount: line.outstanding_amount,
        memo: `${line.customer.code} ${line.invoice_number}`,
      })),
      {
        account: openingEquity,
        side: 'CREDIT' as const,
        amount: document.total,
        memo: 'Saldo awal piutang',
      },
    ],
  }),
});

/**
 * A payment out of the bank BCA: a rent bill of 1.500.000,50 with a 500.000 discount given back,
 * so the net total that leaves the bank, and is credited to its Account when posted, is
 * 1.000.000,50.
 */
export const cashDisbursement = documentFixtures<CashDisbursement>({
  draft: {
    provisional: false,
    id: '0190f1d2-0000-7000-8000-00000000e001',
    draft_code: 'DRAFT-0001',
    status: 'DRAFT',
    cash_account: bcaRef,
    document_date: '2026-12-10',
    payee: 'PT Graha Sewa',
    reference: 'CEK-001',
    currency: idr,
    exchange_rate: '1',
    lines: [
      {
        incomplete: false,
        line_no: 1,
        account: rent,
        account_type: 'EXPENSE',
        description: 'Sewa Desember',
        side: 'DEBIT',
        amount: '1500000.5',
        cost_center: bpo,
      },
      {
        incomplete: false,
        line_no: 2,
        account: rent,
        account_type: 'EXPENSE',
        description: 'Potongan sewa',
        side: 'CREDIT',
        amount: '500000',
      },
    ],
    net_total: '1000000.5',
    version: 3,
    trail: draftTrail('2026-12-10'),
  },
  sourceType: 'CASH_DISBURSEMENT',
  number: 'BKK/BCA/2026/12/0001',
  submittedAt: '2026-12-11T02:00:00Z',
  postedAt: '2026-12-12T02:00:00Z',
  voidedAt: '2026-12-15T02:00:00Z',
  voidDate: '2026-12-15',
  voidReason: 'Salah penerima',
  entryOf: (document) => ({
    entry_date: document.document_date,
    description: `Kas Keluar ${document.number ?? ''}`,
    lines: [
      ...document.lines.map((line) => ({
        account: given(line.account),
        side: line.side,
        amount: given(line.amount),
        ...(line.cost_center === undefined ? {} : { cost_center: line.cost_center }),
        ...(line.description === undefined ? {} : { memo: line.description }),
      })),
      { account: bankBca, side: 'CREDIT' as const, amount: document.net_total },
    ],
  }),
});

/**
 * A jasa giro credited to the bank BCA: 250.000, less the 50.000 the bank withholds as tax, so
 * the net total that enters the bank, and is debited to its Account when posted, is 200.000.
 */
export const cashReceipt = documentFixtures<CashReceipt>({
  draft: {
    provisional: false,
    id: '0190f1d2-0000-7000-8000-00000000f001',
    draft_code: 'DRAFT-0001',
    status: 'DRAFT',
    cash_account: bcaRef,
    document_date: '2026-12-10',
    payer: 'Bank BCA',
    reference: 'REK-001',
    currency: idr,
    exchange_rate: '1',
    lines: [
      {
        incomplete: false,
        line_no: 1,
        account: revenue,
        account_type: 'REVENUE',
        description: 'Jasa giro Desember',
        side: 'CREDIT',
        amount: '250000',
        cost_center: bpo,
      },
      {
        incomplete: false,
        line_no: 2,
        account: salaries,
        account_type: 'EXPENSE',
        description: 'Pajak jasa giro',
        side: 'DEBIT',
        amount: '50000',
      },
    ],
    net_total: '200000',
    version: 3,
    trail: draftTrail('2026-12-10'),
  },
  sourceType: 'CASH_RECEIPT',
  number: 'BKM/BCA/2026/12/0001',
  submittedAt: '2026-12-11T02:00:00Z',
  postedAt: '2026-12-12T02:00:00Z',
  voidedAt: '2026-12-15T02:00:00Z',
  voidDate: '2026-12-15',
  voidReason: 'Salah pemberi',
  entryOf: (document) => ({
    entry_date: document.document_date,
    description: `Kas Masuk ${document.number ?? ''}`,
    lines: [
      ...document.lines.map((line) => ({
        account: given(line.account),
        side: line.side,
        amount: given(line.amount),
        ...(line.cost_center === undefined ? {} : { cost_center: line.cost_center }),
        ...(line.description === undefined ? {} : { memo: line.description }),
      })),
      { account: bankBca, side: 'DEBIT' as const, amount: document.net_total },
    ],
  }),
});

/**
 * A receipt of 1.000.000 from PT Sinar Jaya into the bank BCA that settles 600.000 of a Sales
 * Invoice and the 400.000 left of an old invoice: the bank is debited, Piutang Usaha credited.
 */
export const customerPayment = documentFixtures<CustomerPayment>({
  draft: {
    id: '0190f1d2-0000-7000-8000-00000000f101',
    draft_code: 'DRAFT-0001',
    status: 'DRAFT',
    customer: sinar,
    cash_account: bcaRef,
    document_date: '2026-12-10',
    cash_received: '1000000',
    reference: 'TRF-001',
    currency: idr,
    exchange_rate: '1',
    allocations: [
      {
        line_no: 1,
        invoice: {
          kind: 'SALES_INVOICE',
          id: '0190f1d2-0000-7000-8000-00000000a001',
          number: 'INV/2026/12/0001',
          invoice_date: '2026-12-01',
          due_date: '2026-12-31',
        },
        cash: '600000',
        discount: '0',
        pph23_withheld: '0',
        credit_used: '0',
        settled: '600000',
        pending_payments: [],
      },
      {
        line_no: 2,
        invoice: {
          kind: 'OPENING_RECEIVABLE',
          id: '0190f1d2-0000-7000-8000-00000000d101',
          number: 'INV-2025/0412',
          invoice_date: '2025-11-20',
          due_date: '2025-12-20',
        },
        cash: '400000',
        discount: '0',
        pph23_withheld: '0',
        credit_used: '0',
        settled: '400000',
        pending_payments: [],
      },
    ],
    total_settled: '1000000',
    overpayment: '0',
    version: 3,
    trail: draftTrail('2026-12-10'),
  },
  sourceType: 'CUSTOMER_PAYMENT',
  number: 'PP/BCA/2026/12/0001',
  submittedAt: '2026-12-11T02:00:00Z',
  postedAt: '2026-12-12T02:00:00Z',
  voidedAt: '2026-12-15T02:00:00Z',
  voidDate: '2026-12-15',
  voidReason: 'Salah Pelanggan',
  entryOf: (document) => ({
    entry_date: document.document_date,
    description: `Penerimaan Pelanggan ${document.number ?? ''} dari ${document.customer.code}`,
    lines: [
      { account: bankBca, side: 'DEBIT' as const, amount: document.cash_received },
      { account: receivables, side: 'CREDIT' as const, amount: document.total_settled },
    ],
  }),
});

/**
 * A payment of the whole AP Bill of PT Mitra Teknik (10.900.000) from the bank BCA to the Vendor's
 * account: Utang Usaha is debited, the bank credited.
 */
export const vendorPayment = documentFixtures<VendorPayment>({
  draft: {
    id: '0190f1d2-0000-7000-8000-00000000b101',
    draft_code: 'DRAFT-0001',
    status: 'DRAFT',
    vendor: mitra,
    vendor_bank: {
      bank_name: 'Bank Mandiri',
      account_number: '1310099887766',
      account_holder: 'PT Mitra Teknik',
    },
    cash_account: bcaRef,
    document_date: '2026-03-20',
    reference: 'TRF-V-001',
    currency: idr,
    exchange_rate: '1',
    allocations: [
      {
        line_no: 1,
        bill: {
          kind: 'AP_BILL',
          id: '0190f1d2-0000-7000-8000-00000000b001',
          document_id: '0190f1d2-0000-7000-8000-00000000b001',
          number: 'TV/2026/03/0001',
          vendor_bill_number: 'INV/2026/031',
          posting_date: '2026-03-12',
          due_date: '2026-04-09',
        },
        cash: '10900000',
        discount: '0',
        settled: '10900000',
        pending_payments: [],
      },
    ],
    total_cash: '10900000',
    total_discount: '0',
    version: 3,
    trail: draftTrail('2026-03-20'),
  },
  sourceType: 'VENDOR_PAYMENT',
  number: 'PV/BCA/2026/03/0001',
  submittedAt: '2026-03-20T02:00:00Z',
  postedAt: '2026-03-21T02:00:00Z',
  voidedAt: '2026-04-02T02:00:00Z',
  voidDate: '2026-04-02',
  voidReason: 'Salah bayar',
  entryOf: (document) => ({
    entry_date: document.document_date,
    description: `Pembayaran Vendor ${document.number ?? ''} kepada ${document.vendor.name}`,
    lines: [
      { account: payables, side: 'DEBIT' as const, amount: document.total_cash },
      { account: bankBca, side: 'CREDIT' as const, amount: document.total_cash },
    ],
  }),
});

/**
 * Two old bills of two Vendors carried into the books at go-live. Posting writes the Journal Entry
 * the server would (spec #436): Ekuitas Saldo Awal debited by the total, Utang Usaha credited once
 * per row.
 */
export const openingPayable = documentFixtures<OpeningPayable>({
  draft: {
    id: '0190f1d2-0000-7000-8000-00000000d201',
    draft_code: 'DRAFT-0001',
    status: 'DRAFT',
    document_date: '2026-01-01',
    currency: idr,
    exchange_rate: '1',
    lines: [
      {
        id: '0190f1d2-0000-7000-8000-00000000d211',
        line_no: 1,
        vendor: mitra,
        vendor_bill_number: 'LAMA-0412',
        bill_date: '2025-11-20',
        due_date: '2025-12-20',
        outstanding_amount: '13320000',
      },
      {
        id: '0190f1d2-0000-7000-8000-00000000d212',
        line_no: 2,
        vendor: sumber,
        vendor_bill_number: 'TG-0099',
        bill_date: '2025-12-05',
        due_date: '2026-01-04',
        outstanding_amount: '5000000.5',
      },
    ],
    total: '18320000.5',
    version: 3,
    trail: draftTrail('2025-12-28'),
  },
  sourceType: 'OPENING_PAYABLE',
  number: 'SAU/2026/0001',
  submittedAt: '2025-12-29T02:00:00Z',
  postedAt: '2025-12-30T02:00:00Z',
  voidedAt: '2026-01-05T02:00:00Z',
  voidDate: '2026-01-05',
  voidReason: 'Salah angka',
  entryOf: (document) => ({
    entry_date: document.document_date,
    description: `Saldo Awal Utang ${document.number ?? ''}`,
    lines: [
      {
        account: openingEquity,
        side: 'DEBIT' as const,
        amount: document.total,
        memo: 'Saldo awal utang',
      },
      ...document.lines.map((line) => ({
        account: payables,
        side: 'CREDIT' as const,
        amount: line.outstanding_amount,
        memo: `${line.vendor.code} ${line.vendor_bill_number}`,
      })),
    ],
  }),
});

/**
 * 500.000 of PT Sinar Jaya's Kredit Pelanggan paid back from the bank BCA, drawn from two
 * overpayments oldest first: Piutang Usaha is debited and the bank credited. Only a posted refund
 * names the overpayments it drew from, so a Draf shows none.
 */
export const customerRefund = documentFixtures<CustomerRefund>({
  draft: {
    id: '0190f1d2-0000-7000-8000-00000000f301',
    draft_code: 'DRAFT-0001',
    status: 'DRAFT',
    customer: sinar,
    cash_account: bcaRef,
    document_date: '2026-12-10',
    amount: '500000',
    reference: 'TRF-RFD-001',
    currency: idr,
    exchange_rate: '1',
    credit_sources: [],
    pending_refunds: [],
    version: 3,
    trail: draftTrail('2026-12-10'),
  },
  sourceType: 'CUSTOMER_REFUND',
  number: 'PDP/BCA/2026/12/0001',
  submittedAt: '2026-12-11T02:00:00Z',
  postedAt: '2026-12-12T02:00:00Z',
  voidedAt: '2026-12-15T02:00:00Z',
  voidDate: '2026-12-15',
  voidReason: 'Salah Pelanggan',
  entryOf: (document) => ({
    entry_date: document.document_date,
    description: `Pengembalian Dana Pelanggan ${document.number ?? ''} kepada ${document.customer.code}`,
    lines: [
      { account: receivables, side: 'DEBIT' as const, amount: document.amount },
      { account: bankBca, side: 'CREDIT' as const, amount: document.amount },
    ],
  }),
});

/**
 * A Nota Kredit cancelling 5.000.000 of the 12.000.000 Jasa Outsourcing line of invoice
 * INV/2026/03/0001, with the PPN 12% of that line (DPP 11/12). Posting writes the Journal Entry the
 * server would: Pendapatan and PPN Keluaran debited, Piutang Usaha credited by the total.
 */
export const creditNote = documentFixtures<CreditNote>({
  draft: {
    provisional: false,
    id: '0190f1d2-0000-7000-8000-00000000f201',
    draft_code: 'DRAFT-0001',
    status: 'DRAFT',
    customer: sinar,
    sales_invoice: {
      id: '0190f1d2-0000-7000-8000-00000000f001',
      number: 'INV/2026/03/0001',
      invoice_date: '2026-03-10',
    },
    // The invoice has PPN, and its Faktur Pajak is recorded.
    invoice_tax: { total_ppn: '1440000', tax_invoice_number: '04002600000012345' },
    document_date: '2026-03-20',
    reason: 'Jasa dibatalkan sebagian',
    currency: idr,
    exchange_rate: '1',
    lines: [
      {
        incomplete: false,
        line_no: 1,
        invoice_line_no: 1,
        item: jasa,
        description: 'Jasa Outsourcing Maret',
        invoice_line_amount: '12000000',
        tax_code: ppn12,
        amount: '5000000',
        dpp_amount: '4583333.33',
        ppn_amount: '550000',
        revenue_account: revenue,
        cost_center: bpo,
      },
    ],
    subtotal: '5000000',
    total_dpp: '4583333.33',
    total_ppn: '550000',
    total: '5550000',
    vat_collector: 'NONE',
    ppn_collected_by_customer: false,
    ppn_collected: '0',
    net_total: '5550000',
    version: 3,
    trail: draftTrail('2026-03-20'),
  },
  sourceType: 'CREDIT_NOTE',
  number: 'NK/2026/03/0001',
  submittedAt: '2026-03-21T02:00:00Z',
  postedAt: '2026-03-22T02:00:00Z',
  voidedAt: '2026-03-25T02:00:00Z',
  voidDate: '2026-03-25',
  voidReason: 'Salah faktur',
  entryOf: (note) => ({
    entry_date: note.document_date,
    description: `Nota Kredit ${note.number ?? ''} atas ${note.sales_invoice.number} - ${note.customer.name}`,
    lines: [
      ...note.lines.map((line) => ({
        account: line.revenue_account,
        side: 'DEBIT' as const,
        amount: given(line.amount),
        ...(line.cost_center === undefined ? {} : { cost_center: line.cost_center }),
        memo: line.description,
      })),
      ...(isZero(note.total_ppn)
        ? []
        : [{ account: ppnOut, side: 'DEBIT' as const, amount: note.total_ppn }]),
      { account: receivables, side: 'CREDIT' as const, amount: note.net_total },
      ...(note.ppn_collected_by_customer
        ? [{ account: ppnOut, side: 'CREDIT' as const, amount: note.ppn_collected }]
        : []),
    ],
  }),
});

/**
 * One million moved from the bank BCA to Kas Kecil, with the bank's 6.500 fee borne by the
 * Rekening asal: 1.006.500 leaves BCA, 1.000.000 reaches Kas Kecil.
 */
export const cashTransfer = documentFixtures<CashTransfer>({
  draft: {
    id: '0190f1d2-0000-7000-8000-00000000f001',
    draft_code: 'DRAFT-0001',
    status: 'DRAFT',
    source_cash_account: bcaRef,
    destination_cash_account: kasKecilRef,
    document_date: '2026-12-10',
    amount: '1000000',
    reference: 'TRF-001',
    fee_account: bankCharges,
    fee_amount: '6500',
    fee_bearer: 'SOURCE',
    outflow_amount: '1006500',
    inflow_amount: '1000000',
    currency: idr,
    exchange_rate: '1',
    version: 3,
    trail: draftTrail('2026-12-10'),
  },
  sourceType: 'CASH_TRANSFER',
  number: 'TRF/BCA/2026/12/0001',
  submittedAt: '2026-12-11T02:00:00Z',
  postedAt: '2026-12-12T02:00:00Z',
  voidedAt: '2026-12-15T02:00:00Z',
  voidDate: '2026-12-15',
  voidReason: 'Salah rekening tujuan',
  entryOf: (document) => ({
    entry_date: document.document_date,
    description: `Transfer Kas/Bank ${document.number ?? ''}`,
    lines: [
      {
        account: document.destination_cash_account.account,
        side: 'DEBIT' as const,
        amount: document.inflow_amount,
      },
      ...(document.fee_account === undefined || document.fee_amount === undefined
        ? []
        : [{ account: document.fee_account, side: 'DEBIT' as const, amount: document.fee_amount }]),
      {
        account: document.source_cash_account.account,
        side: 'CREDIT' as const,
        amount: document.outflow_amount,
      },
    ],
  }),
});
