// Every route of the router with the answers that open it: what `setiap halaman` of pages-frame.spec.ts
// checks and what `npm run shoot` photographs. A new route gets its entry here; the last test of
// pages-frame.spec.ts holds the list to src/router.tsx.
import type { components } from '../src/lib/api/schema.d.ts';
import { worstOf } from './browser.ts';
import {
  account,
  customer,
  draft,
  formOptions,
  huge,
  idr,
  journalPreview,
  line,
  longName,
  me,
  posted,
  submitted,
  unbroken,
  user,
} from './fixtures.ts';
import {
  apBill,
  costCenter,
  customerDeposit,
  disbursement,
  journal,
  journalReversal,
  unmarkedJournal,
  reversedJournal,
  longAccount,
  note,
  oldPayable,
  opening,
  payment,
  receipt,
  refund,
  transfer,
  vendor,
  vendorDeposit,
  vendorPayment,
} from './fixtures/documents.ts';
import { handover } from './fixtures/handovers.ts';
import * as masterData from './fixtures/masters.ts';
import * as ownPages from './fixtures/ownPages.ts';
import { bankAccount, reconciliation, unreceived } from './fixtures/records.ts';
import { reconciliationAnswers } from './fixtures/reconciliation.ts';
import * as reportData from './fixtures/reports.ts';
import * as roleData from './fixtures/roles.ts';
import { big, receiptClaims, refundClaims, vendorClaims } from './fixtures/invoiceForms.ts';
import {
  crowdedReview,
  long as longInvoice,
  widestLastPrices,
  worst as worstInvoice,
} from './fixtures/invoices.ts';
import * as userData from './fixtures/users.ts';
import { homeOverdue, responses, summed } from './fixtures/responses.ts';

type Schemas = components['schemas'];

export type Answers = Record<string, unknown>;

export interface Visit {
  route: string;
  path: string;
  /** Names a second visit of a route, for a state its pages draw differently. */
  state?: string;
  /** Answers of an ordinary day, over `responses`. */
  instead?: Answers;
  /** The answers that crowd the page, or its paper, most. */
  worst?: Answers;
  /** `setiap halaman` opens the page with `worst`; a print it checks with both. */
  checkedWorst?: true;
}

const everything: Schemas['Me'] = {
  ...me,
  permissions: [
    ...me.permissions,
    'opening_receivable.create',
    'opening_receivable.submit',
    'opening_payable.create',
    'opening_payable.submit',
    'customer_payment.create',
    'customer_payment.submit',
    'customer_refund.create',
    'customer_refund.submit',
    'credit_note.create',
    'credit_note.submit',
    'ap_bill.create',
    'ap_bill.submit',
    'vendor_deposit.create',
    'vendor_deposit.submit',
    'vendor_payment.create',
    'vendor_payment.submit',
    'sales_invoice.submit',
    'customer_deposit.create',
    'customer_deposit.submit',
    'cash_receipt.create',
    'cash_receipt.submit',
    'cash_disbursement.create',
    'cash_disbursement.submit',
    'cash_transfer.create',
    'cash_transfer.submit',
    'manual_journal.create',
    'manual_journal.submit',
  ],
};
const cashForm = {
  currency: idr,
  cash_accounts: [bankAccount],
  accounts: [longAccount],
  cost_centers: [costCenter],
};
/** The lines of `from` a Nota Kredit can still cancel. */
const cancellable = (from: Schemas['CreditNote']): { items: Schemas['CancellableLine'][] } => ({
  items: from.lines.map((each, index) => ({
    invoice_line_no: index + 1,
    item: each.item,
    description: each.description,
    tax_code: formOptions.tax_codes[0],
    amount: each.invoice_line_amount,
    cancelled: '0',
    dpp_left: each.dpp_amount ?? '0',
    ppn_left: each.ppn_amount ?? '0',
    revenue_account: each.revenue_account,
  })),
});
const formAnswers = {
  '/api/v1/me': everything,
  '/api/v1/customer-payments/form-options': {
    currency: idr,
    customers: [customer],
    cash_accounts: [bankAccount],
  },
  '/api/v1/customer-payments/open-invoices': { items: [] },
  [`/api/v1/customers/${customer.id}/credit`]: {
    currency: idr,
    available: '0',
    sources: [],
    pending_refunds: [],
  },
  '/api/v1/customer-refunds/form-options': {
    currency: idr,
    customers: [customer],
    cash_accounts: [bankAccount],
  },
  '/api/v1/credit-notes/form-options': { currency: idr, invoices: [] },
  '/api/v1/credit-notes/invoice-lines': cancellable(note),
  '/api/v1/customer-deposits/form-options': {
    currency: idr,
    customers: formOptions.customers,
    tax_codes: formOptions.tax_codes,
  },
  '/api/v1/vendor-deposits/form-options': {
    currency: idr,
    vendors: [
      {
        ...vendor,
        vendor_type: 'COMPANY',
        npwp: '0098765432101000',
        is_pkp: true,
        payment_term: { id: '0190f1d2-0000-7000-8000-0000000d0030', name: 'Net 30', net_days: 30 },
      },
    ],
    tax_codes: formOptions.tax_codes,
  },
  '/api/v1/ap-bills/form-options': {
    currency: idr,
    vendors: [
      {
        ...vendor,
        vendor_type: 'COMPANY',
        npwp: '0098765432101000',
        is_pkp: true,
        payment_term: { id: '0190f1d2-0000-7000-8000-0000000d0030', name: 'Net 30', net_days: 30 },
      },
    ],
    accounts: [longAccount],
    deduction_accounts: [longAccount],
    tax_codes: formOptions.tax_codes,
    cost_centers: [costCenter],
  },
  '/api/v1/vendor-payments/form-options': {
    currency: idr,
    vendors: [vendor],
    cash_accounts: [bankAccount],
    fee_accounts: [longAccount],
    cost_centers: [costCenter],
  },
  '/api/v1/vendor-payments/open-bills': { items: [] },
  '/api/v1/ap-bills/open-deposits': { items: [] },
  '/api/v1/cash-receipts/form-options': cashForm,
  '/api/v1/cash-disbursements/form-options': cashForm,
  '/api/v1/cash-transfers/form-options': {
    currency: idr,
    cash_accounts: [bankAccount],
    fee_accounts: [longAccount],
    cost_centers: [costCenter],
  },
  '/api/v1/manual-journals/form-options': {
    currency: idr,
    accounts: [longAccount],
    cost_centers: [costCenter],
  },
  '/api/v1/opening-receivables/form-options': { currency: idr, customers: [customer] },
  '/api/v1/opening-payables/form-options': { currency: idr, vendors: [vendor] },
};
/** The forms of a Nota Kredit of 60 lines, and every other form as above. */
const crowdedFormAnswers = {
  ...formAnswers,
  '/api/v1/credit-notes/invoice-lines': cancellable(worstOf(note)),
  '/api/v1/sales-invoices/last-prices': widestLastPrices,
  [`/api/v1/customers/${customer.id}/credit`]: {
    currency: idr,
    available: big,
    sources: [],
    pending_refunds: refundClaims,
  },
};

/** An unpaid document two other Diajukan receipts name (#825), and a bill two payments name (#821). */
const unpaid = { outstanding: big, status: 'UNPAID', payments: [] };
const claimedReceivable = { ...unpaid, credit_notes: [], pending_payments: receiptClaims };
const claimedBill = { ...unpaid, pending_payments: vendorClaims };

const documents = [
  {
    at: '/sales/invoices',
    api: 'sales-invoices',
    param: 'salesInvoiceId',
    document: draft,
    // Its detail on an ordinary day is a posted Faktur; `document` is a Draf.
    shown: posted,
    claimed: { settlement: claimedReceivable },
  },
  {
    at: '/sales/deposits',
    api: 'customer-deposits',
    param: 'customerDepositId',
    document: customerDeposit,
    claimed: { settlement: claimedReceivable },
  },
  {
    at: '/sales/opening-receivables',
    api: 'opening-receivables',
    param: 'openingReceivableId',
    document: opening,
    claimed: {
      lines: worstOf(opening).lines.map((each) => ({ ...each, settlement: claimedReceivable })),
    },
  },
  {
    at: '/sales/customer-payments',
    api: 'customer-payments',
    param: 'customerPaymentId',
    document: payment,
    claimed: {
      allocations: worstOf(payment).allocations.map((each) => ({
        ...each,
        outstanding: big,
        pending_payments: receiptClaims,
      })),
    },
  },
  {
    at: '/sales/customer-refunds',
    api: 'customer-refunds',
    param: 'customerRefundId',
    document: refund,
    claimed: { available_credit: big, pending_refunds: refundClaims },
  },
  { at: '/sales/credit-notes', api: 'credit-notes', param: 'creditNoteId', document: note },
  {
    at: '/purchasing/bills',
    api: 'ap-bills',
    param: 'apBillId',
    document: apBill,
    claimed: { settlement: claimedBill },
  },
  {
    at: '/purchasing/deposits',
    api: 'vendor-deposits',
    param: 'vendorDepositId',
    document: vendorDeposit,
  },
  {
    at: '/purchasing/opening-payables',
    api: 'opening-payables',
    param: 'openingPayableId',
    document: oldPayable,
  },
  {
    at: '/purchasing/payments',
    api: 'vendor-payments',
    param: 'vendorPaymentId',
    document: vendorPayment,
  },
  { at: '/cash-bank/receipts', api: 'cash-receipts', param: 'cashReceiptId', document: receipt },
  {
    at: '/cash-bank/disbursements',
    api: 'cash-disbursements',
    param: 'cashDisbursementId',
    document: disbursement,
  },
  {
    at: '/cash-bank/transfers',
    api: 'cash-transfers',
    param: 'cashTransferId',
    document: transfer,
  },
  {
    at: '/finance/manual-journals',
    api: 'manual-journals',
    param: 'manualJournalId',
    document: journal,
  },
];
const printed = [
  'salesInvoiceId',
  'customerPaymentId',
  'vendorPaymentId',
  'creditNoteId',
  'cashReceiptId',
  'cashDisbursementId',
  'customerDepositId',
];

/** The printed documents a Kuitansi is also printed from, with what its answer must add. */
const receipted: Partial<Record<string, (document: object) => object>> = {
  salesInvoiceId: (document) => {
    const { total } = document as Schemas['SalesInvoice'];
    return {
      total_after_credit_notes: total,
      settlement: {
        outstanding: total,
        status: 'UNPAID',
        payments: [],
        credit_notes: [],
        pending_payments: [],
      },
    };
  },
  customerDepositId: (document) => {
    const { total } = document as Schemas['CustomerDeposit'];
    return {
      settlement: {
        outstanding: total,
        status: 'UNPAID',
        payments: [],
        credit_notes: [],
        pending_payments: [],
      },
    };
  },
  customerPaymentId: () => ({}),
};

function documentVisits({ at, api, param, document, shown, claimed }: (typeof documents)[number]) {
  const detail = `${at}/$${param}`;
  const draftId = `${document.id.slice(0, -3)}f${document.id.slice(-2)}`;
  const postedOne = { ...worstOf(document), ...claimed, id: document.id, status: 'POSTED' };
  const asDraft = { id: draftId, status: 'DRAFT', number: undefined };
  const listed = `/api/v1/${api}`;
  const visits: Visit[] = [
    {
      route: at,
      path: at,
      instead: { '/api/v1/me': everything },
      worst: { '/api/v1/me': everything, [listed]: worstOf(responses[listed]) },
      checkedWorst: true,
    },
    {
      route: `${at}/new`,
      path: `${at}/new`,
      instead: formAnswers,
      worst: worstOf(crowdedFormAnswers),
      checkedWorst: true,
    },
    {
      route: detail,
      path: `${at}/${document.id}`,
      instead: {
        '/api/v1/me': everything,
        [`${listed}/${document.id}`]: { ...(shown ?? document), id: document.id, status: 'POSTED' },
      },
      worst: { '/api/v1/me': everything, [`${listed}/${document.id}`]: postedOne },
      checkedWorst: true,
    },
    {
      route: `${detail}/edit`,
      path: `${at}/${draftId}/edit`,
      instead: { ...formAnswers, [`${listed}/${draftId}`]: { ...document, ...asDraft } },
      worst: {
        ...crowdedFormAnswers,
        [`${listed}/${draftId}`]: { ...worstOf(document), ...asDraft },
      },
      checkedWorst: true,
    },
  ];
  if (printed.includes(param)) {
    visits.push({
      route: `/print${detail}`,
      path: `/print${at}/${document.id}`,
      instead: { [`${listed}/${document.id}`]: { ...document, status: 'POSTED' } },
      worst: {
        '/api/v1/me': { ...everything, company: worstOf(everything.company) },
        [`${listed}/${document.id}`]: postedOne,
      },
    });
  }
  const receiptOf = receipted[param];
  if (receiptOf !== undefined) {
    // An unpaid invoice billing all it says, so its Kuitansi carries the note too.
    const answer = (of: object) => ({ ...of, id: document.id, status: 'POSTED', ...receiptOf(of) });
    visits.push({
      route: `/print${detail}/receipt`,
      path: `/print${at}/${document.id}/receipt`,
      instead: { [`${listed}/${document.id}`]: answer(document) },
      worst: {
        '/api/v1/me': { ...everything, company: worstOf(everything.company) },
        [`${listed}/${document.id}`]: answer(worstOf(document)),
      },
    });
  }
  return visits;
}

function reconciliationVisits(): Visit[] {
  const detail = `/cash-bank/reconciliations/${reconciliation.id}`;
  // Not checked with its crowded data: that would be another check than the one it has.
  const crowded = worstOf(reconciliationAnswers);
  const screen = (route: string, path: string): Visit => ({
    route,
    path,
    instead: reconciliationAnswers,
    worst: crowded,
  });
  return [
    screen('/cash-bank/reconciliations', '/cash-bank/reconciliations'),
    screen('/cash-bank/reconciliations/$bankReconciliationId', detail),
    screen('/sales/withholding-certificates', '/sales/withholding-certificates'),
    screen('/purchasing/withholding-certificates', '/purchasing/withholding-certificates'),
    screen('/print/cash-bank/reconciliations/$bankReconciliationId', `/print${detail}`),
  ];
}

function reportVisits(): Visit[] {
  const { agingWithOldInvoice, answers, ordinary, payablesWithLongNumber, reports } = reportData;
  const { ordinaryPaper, paperAnswers } = reportData;
  return reports.flatMap(({ path }) => {
    const route = path.split('?')[0] ?? path;
    const screen: Visit = { route, path, instead: ordinary, worst: answers, checkedWorst: true };
    const paper: Visit = {
      route: `/print${route}`,
      path: `/print${path}`,
      instead: ordinaryPaper,
      worst: {
        ...paperAnswers,
        '/api/v1/reports/receivables-aging': agingWithOldInvoice,
        '/api/v1/reports/payables-aging': payablesWithLongNumber,
      },
    };
    return [screen, paper];
  });
}

function masterVisits(): Visit[] {
  const { accounts, answers, masters, short, worst, worstTerms } = masterData;
  return masters.map(({ path }) => ({
    route: path,
    path,
    instead: answers(short),
    worst: answers(worst, worstTerms, accounts(huge, unbroken)),
    checkedWorst: true,
  }));
}

/** The pages that add and change a Pelanggan or a Vendor. */
function masterPageVisits(): Visit[] {
  const { answers, short, worst } = masterData;
  return (
    [
      ['/sales/customers', '$customerId', short.customers],
      ['/purchasing/vendors', '$vendorId', short.vendors],
    ] as const
  ).flatMap(([at, param, listed]) => {
    const shown = { instead: answers(short), worst: answers(worst), checkedWorst: true as const };
    return [
      { route: `${at}/new`, path: `${at}/new`, ...shown },
      { route: `${at}/${param}`, path: `${at}/${listed.items[0]?.id ?? ''}`, ...shown },
    ];
  });
}

function ownPageVisits(): Visit[] {
  // The fixtures hold a name without spaces already, which an ordinary day does not.
  const ordinary = JSON.parse(
    JSON.stringify(ownPages.instead).replaceAll(unbroken, longName),
  ) as Answers;
  return ownPages.pages.map(({ path }) => ({
    route: path,
    path,
    instead: ordinary,
    // A chart's worst is its length; the other pages of the group don't read it.
    worst: { ...worstOf(ownPages.instead), '/api/v1/accounts': ownPages.largeChart },
    checkedWorst: true,
  }));
}

const worstAging = {
  count: 60,
  total: huge,
  age_0_30: huge,
  age_31_60: huge,
  age_61_90: huge,
  age_over_90: huge,
};
const worstCertificates = {
  '/api/v1/reports/unreceived-withholding-certificates': {
    ...unreceived,
    rows: [{ customer: { ...customer, name: unbroken }, aging: worstAging }],
    totals: worstAging,
  },
};

function handoverVisits(): Visit[] {
  const at = '/sales/invoice-handovers';
  const detail = `${at}/$invoiceHandoverId`;
  const listed = '/api/v1/invoice-handovers';
  const one = `${listed}/${handover.id}`;
  const allowed = {
    ...everything,
    permissions: [
      ...everything.permissions,
      'invoice_handover.create',
      'invoice_handover.read',
      'invoice_handover.update',
      'invoice_handover.void',
    ],
  };
  const me = { '/api/v1/me': allowed };
  const crowded = {
    '/api/v1/me': { ...allowed, company: worstOf(everything.company) },
    [one]: worstOf(handover),
  };
  return [
    {
      route: at,
      path: at,
      instead: me,
      worst: { ...me, [listed]: worstOf(responses[listed]) },
      checkedWorst: true,
    },
    {
      route: `${at}/new`,
      path: `${at}/new?customer_id=${handover.customer.id}`,
      instead: me,
      worst: { ...me, [`${listed}/form-options`]: worstOf(responses[`${listed}/form-options`]) },
      checkedWorst: true,
    },
    {
      route: detail,
      path: `${at}/${handover.id}`,
      instead: me,
      worst: crowded,
      checkedWorst: true,
    },
    { route: `/print${detail}`, path: `/print${at}/${handover.id}`, instead: me, worst: crowded },
  ];
}

/** The Faktur waiting for Posting: the Entri Jurnal it would write, and its place in the queue. */
function examinationVisits(): Visit[] {
  const waitingList = summed(
    ['f011', submitted.id.slice(-4), 'f014', 'f015'].map((end, index) => ({
      id: `${submitted.id.slice(0, -4)}${end}`,
      draft_code: `DRAFT-000${String(index + 1)}`,
      status: 'SUBMITTED',
      customer,
      invoice_date: '2026-03-10',
      due_date: '2026-04-09',
      currency: idr,
      total: '13320000',
      awaiting_tax_invoice: false,
    })),
  );
  // Not yet posted: no number, no settlement, and no Entri Jurnal.
  const { trail } = submitted;
  const unnumbered: Schemas['SalesInvoice'] = {
    ...submitted,
    number: undefined,
    settlement: undefined,
    trail: { ...trail, posted_at: undefined, posted_by: undefined, journal_entry: undefined },
  };
  const answers = {
    '/api/v1/me': everything,
    '/api/v1/sales-invoices': waitingList,
    [`/api/v1/sales-invoices/${submitted.id}`]: unnumbered,
    [`/api/v1/sales-invoices/${submitted.id}/journal-preview`]: journalPreview,
  };
  return [
    {
      route: '/sales/invoices/$salesInvoiceId',
      state: 'Diajukan',
      path: `/sales/invoices/${submitted.id}`,
      instead: answers,
      worst: {
        ...answers,
        [`/api/v1/sales-invoices/${submitted.id}`]: { ...worstOf(unnumbered), id: submitted.id },
        [`/api/v1/sales-invoices/${submitted.id}/journal-preview`]: worstOf(journalPreview),
        [`/api/v1/sales-invoices/${submitted.id}/review`]: crowdedReview,
      },
      checkedWorst: true,
    },
  ];
}

/** A User who also approves. */
const approving: Schemas['Me'] = {
  ...everything,
  permissions: [
    ...everything.permissions,
    'sales_invoice.approve',
    'ap_bill.approve',
    'manual_journal.approve',
  ],
};

/** The Faktur Penjualan list with its Menunggu persetujuan queue, counted as long as it gets. */
const awaitingApproval = (() => {
  const list = summed(
    ['f013', 'f021', 'f022'].map((end, index) => ({
      id: `0190f1d2-0000-7000-8000-00000000${end}`,
      draft_code: `DRAFT-000${String(index + 1)}`,
      status: 'SUBMITTED',
      approval_state: 'WAITING',
      customer,
      invoice_date: '2026-03-10',
      due_date: '2026-04-09',
      currency: idr,
      total: '13320000',
      awaiting_tax_invoice: false,
    })),
  );
  const queues = { ...list.summary.queues, submitted: 1284, awaiting_approval: 1284 };
  // Nothing that waits is posted, so the queue adds up to nothing.
  const posted = { count: 0, total: '0', outstanding: '0' };
  return { ...list, summary: { queues, posted } };
})();

/** A Diajukan Faktur that needs an Approval: as its approver sees it, and as who would post it. */
function approvalVisits(): Visit[] {
  const at = (id: string, state: string, permissions: Schemas['Me']['permissions']): Visit => {
    const listed = `/api/v1/sales-invoices/${id}`;
    const waiting: Schemas['SalesInvoice'] = {
      ...submitted,
      id,
      number: undefined,
      settlement: undefined,
      approval_state: 'WAITING',
      trail: {
        ...submitted.trail,
        submitted_by: { ...submitted.trail.updated_by, id: id, name: 'Dewi Anggraini' },
        posted_at: undefined,
        posted_by: undefined,
        journal_entry: undefined,
      },
    };
    const answers = {
      '/api/v1/me': { ...everything, permissions },
      '/api/v1/sales-invoices': awaitingApproval,
      [listed]: waiting,
      [`${listed}/journal-preview`]: journalPreview,
      [`${listed}/review`]: responses[`/api/v1/sales-invoices/${submitted.id}/review`],
    };
    return {
      route: '/sales/invoices/$salesInvoiceId',
      state,
      path: `/sales/invoices/${id}`,
      instead: answers,
      worst: { ...answers, [listed]: { ...worstOf(waiting), id } },
      checkedWorst: true,
    };
  };
  return [
    at('0190f1d2-0000-7000-8000-00000000f013', 'perlu disetujui', approving.permissions),
    at('0190f1d2-0000-7000-8000-00000000f014', 'menunggu persetujuan', everything.permissions),
  ];
}

/** The list opened on Menunggu persetujuan. */
function approvalQueueVisit(): Visit {
  const answers = { '/api/v1/me': approving, '/api/v1/sales-invoices': awaitingApproval };
  return {
    route: '/sales/invoices',
    state: 'antrean persetujuan',
    path: '/sales/invoices?queue=AWAITING_APPROVAL',
    instead: answers,
    worst: { ...answers, '/api/v1/sales-invoices': worstOf(awaitingApproval) },
    checkedWorst: true,
  };
}

const approvalSettings: Schemas['ApprovalSettings'] = {
  version: 2,
  required_document_types: ['SALES_INVOICE', 'AP_BILL'],
  forbid_posting_own_submission: false,
  approvable_document_types: [
    'SALES_INVOICE',
    'CUSTOMER_DEPOSIT',
    'CUSTOMER_PAYMENT',
    'CREDIT_NOTE',
    'CUSTOMER_REFUND',
    'OPENING_RECEIVABLE',
    'AP_BILL',
    'VENDOR_DEPOSIT',
    'VENDOR_PAYMENT',
    'OPENING_PAYABLE',
    'CASH_RECEIPT',
    'CASH_DISBURSEMENT',
    'CASH_TRANSFER',
    'MANUAL_JOURNAL',
  ],
  updated_at: '2026-04-01T02:00:00Z',
  updated_by: user,
};
const approvalAdmin: Schemas['Me'] = {
  ...me,
  permissions: [...me.permissions, 'approval_settings.read', 'approval_settings.update'],
};

/**
 * A Draf sent back, its reason above the detail and the form (#532). The worst is the longest name
 * one has, and a reason at the server's limit that opens with a word nothing can break.
 */
function returnedVisits(): Visit[] {
  // An id of its own, so `npm run shoot` opens this state by its address.
  const id = '0190f1d2-0000-7000-8000-00000000f012';
  const listed = `/api/v1/sales-invoices/${id}`;
  const sentBack = (name: string, reason: string): Schemas['SalesInvoice'] => ({
    ...draft,
    id,
    draft_code: 'DRAFT-0012',
    trail: {
      ...draft.trail,
      submitted_at: undefined,
      submitted_by: undefined,
      posted_at: undefined,
      posted_by: undefined,
      journal_entry: undefined,
      returned_at: draft.trail.updated_at,
      returned_by: { ...draft.trail.updated_by, name },
      return_reason: reason,
    },
  });
  const ordinary = sentBack(
    'Dewi Anggraini',
    'Harga baris 2 belum sesuai PO-SJ/2026/1204, mohon dicocokkan dengan penawaran terakhir.',
  );
  const worst = sentBack(
    longName,
    `${unbroken} ${'harga belum sesuai PO '.repeat(20)}`.slice(0, 500),
  );
  return [
    { route: '/sales/invoices/$salesInvoiceId', path: `/sales/invoices/${id}` },
    { route: '/sales/invoices/$salesInvoiceId/edit', path: `/sales/invoices/${id}/edit` },
  ].map((visit) => ({
    ...visit,
    state: 'Dikembalikan',
    instead: { ...formAnswers, [listed]: ordinary },
    worst: { ...formAnswers, [listed]: worst },
    checkedWorst: true,
  }));
}

/** Two Faktur printed in one go (#536); the worst is two of the longest there is. */
function batchPrintVisits(): Visit[] {
  const route = '/print/documents';
  const ids = [posted.id, longInvoice.id];
  const path = `${route}?type=SALES_INVOICE&ids=${encodeURIComponent(JSON.stringify(ids))}`;
  const answers = (invoices: Schemas['SalesInvoice'][]) =>
    Object.fromEntries(
      invoices.map((invoice, at) => [`/api/v1/sales-invoices/${ids[at] ?? ''}`, invoice]),
    );
  return [
    {
      route,
      path,
      instead: answers([posted, longInvoice]),
      worst: answers([worstInvoice, worstInvoice]),
    },
  ];
}

/**
 * The other documents a Draf may be saved incomplete (#535), each with a complete line and one that
 * lacks its value, without the header text Ajukan asks for.
 */
function otherIncompleteRecords(trail: Schemas['DocumentTrail']) {
  const unfinished = {
    status: 'DRAFT' as const,
    number: undefined,
    draft_code: 'DRAFT-0016',
    provisional: true,
    trail,
  };
  const [billLine, noteLine, cashLine, receiptLine, journalLine] = [
    apBill.lines[0],
    note.lines[0],
    disbursement.lines[0],
    receipt.lines[0],
    journal.lines[0],
  ];
  // A second line with an amount and no Akun, and a total of the first alone.
  const movement = (first: Schemas['CashMovementLine']) => ({
    lines: [
      first,
      { ...first, line_no: 2, incomplete: true, account: undefined, account_type: undefined },
    ],
    net_total: first.amount ?? '0',
  });
  // Nothing on a Draf has been posted: no share of an invoice, no correction.
  const unposted = { invoice_reduction: undefined, credit_amount: undefined };
  const unfinishedNote: Schemas['CreditNote'] = {
    ...note,
    ...unfinished,
    ...unposted,
    pph23_correction: undefined,
    reason: '',
    lines: [
      noteLine,
      {
        ...noteLine,
        line_no: 2,
        invoice_line_no: noteLine.invoice_line_no + 1,
        incomplete: true,
        amount: undefined,
        dpp_amount: undefined,
        ppn_amount: undefined,
      },
    ],
  };
  const records = [
    {
      at: '/purchasing/bills',
      api: 'ap-bills',
      param: 'apBillId',
      id: '0190f1d2-0000-7000-8000-00000000b116',
      ordinary: {
        ...apBill,
        ...unfinished,
        vendor_bill_number: '',
        lines: [
          billLine,
          { line_no: 2, description: 'Sewa alat menyusul', incomplete: true, ppn_creditable: true },
        ],
        deductions: [{ line_no: 1, description: 'Retensi menyusul', incomplete: true }],
      },
    },
    {
      at: '/purchasing/deposits',
      api: 'vendor-deposits',
      param: 'vendorDepositId',
      id: '0190f1d2-0000-7000-8000-00000000b416',
      ordinary: {
        ...vendorDeposit,
        ...unfinished,
        vendor_bill_number: '',
        description: '',
        amount: undefined,
        dpp_amount: undefined,
        ppn_amount: undefined,
        total: '0',
        net_payable: '0',
        pph23_amount: undefined,
        ppn_computed: '0',
        pph23_computed: '0',
      },
    },
    {
      at: '/sales/credit-notes',
      api: 'credit-notes',
      param: 'creditNoteId',
      id: '0190f1d2-0000-7000-8000-00000000a216',
      ordinary: unfinishedNote,
      // Its form lists the lines of the invoice, here as many as it has itself.
      lines: { '/api/v1/credit-notes/invoice-lines': cancellable(unfinishedNote) },
      worstLines: { '/api/v1/credit-notes/invoice-lines': cancellable(worstOf(unfinishedNote)) },
    },
    {
      at: '/cash-bank/receipts',
      api: 'cash-receipts',
      param: 'cashReceiptId',
      id: '0190f1d2-0000-7000-8000-00000000a516',
      ordinary: { ...receipt, ...unfinished, ...movement({ ...receiptLine, side: 'CREDIT' }) },
    },
    {
      at: '/cash-bank/disbursements',
      api: 'cash-disbursements',
      param: 'cashDisbursementId',
      id: '0190f1d2-0000-7000-8000-00000000a616',
      ordinary: { ...disbursement, ...unfinished, ...movement(cashLine) },
    },
    {
      at: '/finance/manual-journals',
      api: 'manual-journals',
      param: 'manualJournalId',
      id: '0190f1d2-0000-7000-8000-00000000a816',
      ordinary: {
        ...journal,
        ...unfinished,
        description: '',
        lines: [journalLine, { side: 'CREDIT' as const, memo: 'Menyusul', incomplete: true }],
        total_debit: journalLine.amount ?? '0',
        total_credit: '0',
      },
    },
  ];
  return records.map(({ ordinary, ...record }) => {
    const document = { ...ordinary, id: record.id };
    return { ...record, ordinary: document, worst: { ...worstOf(document), id: record.id } };
  });
}

/**
 * A Draf saved before it is complete (#534), on its detail and its form: a complete line, one
 * without its Harga satuan, and one with only its Deskripsi. The worst is 60 lines of those.
 */
function incompleteVisits(): Visit[] {
  // Ids of their own, so `npm run shoot` opens these states by their addresses.
  const invoiceId = '0190f1d2-0000-7000-8000-00000000f016';
  const depositId = '0190f1d2-0000-7000-8000-00000000a916';
  const { item, quantity, unit, tax_code, revenue_account } = line;
  // Never submitted, so without an Entri Jurnal.
  const trail = {
    ...draft.trail,
    submitted_at: undefined,
    submitted_by: undefined,
    posted_at: undefined,
    posted_by: undefined,
    journal_entry: undefined,
  };
  const invoice: Schemas['SalesInvoice'] = {
    ...draft,
    id: invoiceId,
    draft_code: 'DRAFT-0016',
    trail,
    provisional: true,
    lines: [
      line,
      {
        line_no: 2,
        item,
        description: 'Jasa kebersihan menyusul',
        quantity,
        unit,
        tax_code,
        revenue_account,
        incomplete: true,
        cancelled: '0',
      },
      { line_no: 3, description: 'Lembur menyusul', unit: '', incomplete: true, cancelled: '0' },
    ],
    subtotal: line.amount,
    total_dpp: line.dpp_amount,
    total_ppn: line.ppn_amount,
    total: '13320000',
    net_total: '13320000',
  };
  const deposit: Schemas['CustomerDeposit'] = {
    ...customerDeposit,
    id: depositId,
    draft_code: 'DRAFT-0016',
    number: undefined,
    status: 'DRAFT',
    provisional: true,
    description: '',
    dpp_amount: undefined,
    ppn_amount: undefined,
    total: '0',
    estimated_pph23: undefined,
    billed_customer: undefined,
    settlement: undefined,
    trail,
  };
  const records = [
    {
      at: '/sales/invoices',
      api: 'sales-invoices',
      param: 'salesInvoiceId',
      id: invoiceId,
      ordinary: invoice,
      worst: { ...worstOf(invoice), id: invoiceId },
    },
    {
      at: '/sales/deposits',
      api: 'customer-deposits',
      param: 'customerDepositId',
      id: depositId,
      ordinary: deposit,
      worst: { ...worstOf(deposit), id: depositId },
    },
    ...otherIncompleteRecords(trail),
  ];
  return records.flatMap(({ at, api, param, id, ordinary, worst, ...also }) => {
    const answer = `/api/v1/${api}/${id}`;
    return ['', '/edit'].map((page) => ({
      route: `${at}/$${param}${page}`,
      state: 'Belum lengkap',
      path: `${at}/${id}${page}`,
      instead: { ...formAnswers, ...('lines' in also && also.lines), [answer]: ordinary },
      worst: { ...formAnswers, ...('worstLines' in also && also.worstLines), [answer]: worst },
      checkedWorst: true,
    }));
  });
}

/** What Posting writes for a Uang Muka whose PPN the Pelanggan pays: it charges the Nominal. */
function collectedEntry(number: string): Schemas['JournalEntry'] {
  return {
    id: '0190f1d2-0000-7000-8000-00000000e917',
    entry_date: '2026-03-10',
    entry_kind: 'ORIGINAL',
    source_type: 'CUSTOMER_DEPOSIT',
    source_number: number,
    description: `Uang Muka Pelanggan ${number} - PT Sinar Jaya`,
    lines: (
      [
        ['DEBIT', '1201', 'Piutang Usaha', '12000000'],
        ['DEBIT', '2101', 'PPN Keluaran', '1320000'],
        ['CREDIT', '2301', 'Uang Muka Penjualan', '12000000'],
        ['CREDIT', '2101', 'PPN Keluaran', '1320000'],
      ] as const
    ).map(([side, code, name, amount]) => ({
      account: account(code, name),
      side,
      currency_code: 'IDR',
      exchange_rate: '1',
      amount_tx: amount,
      amount_base: amount,
    })),
  };
}

/**
 * A Uang Muka of a Pemungut PPN (#549), on its detail and its form, and the form of a Faktur that
 * deducts one whose PPN it chose to pay the other way, marked there.
 */
function collectedVisits(): Visit[] {
  // Ids of their own, so `npm run shoot` opens these states by their addresses.
  const depositId = '0190f1d2-0000-7000-8000-00000000a917';
  const invoiceId = '0190f1d2-0000-7000-8000-00000000f017';
  const [offered] = formOptions.customers;
  const customers = [{ ...offered, vat_collector: 'OTHER' as const }];
  const deposit: Schemas['CustomerDeposit'] = {
    ...customerDeposit,
    id: depositId,
    status: 'DRAFT',
    number: undefined,
    draft_code: 'DRAFT-0017',
    customer: offered,
    vat_collector: 'OTHER',
    ppn_collected_by_customer: true,
    ppn_collected: '1320000',
    net_total: '12000000',
    settlement: undefined,
  };
  const posted: Schemas['CustomerDeposit'] = {
    ...deposit,
    status: 'POSTED',
    number: customerDeposit.number,
    settlement: {
      outstanding: '12000000',
      status: 'UNPAID',
      payments: [],
      credit_notes: [],
      pending_payments: [],
    },
    trail: { ...customerDeposit.trail, journal_entry: collectedEntry('UMP/2026/03/0001') },
  };
  const taken: Schemas['OpenCustomerDeposit'] = {
    id: '0190f1d2-0000-7000-8000-00000000c917',
    number: 'UMP/2026/03/0001',
    description: 'Uang muka jasa pemeliharaan gudang',
    invoice_date: '2026-03-01',
    amount: '3000000',
    ppn_amount: '330000',
    pph23_amount: '60000',
    remaining: '3000000',
    remaining_ppn: '330000',
    remaining_pph23: '60000',
    paid_on: '2026-03-05',
    ppn_collected_by_customer: true,
  };
  const invoice: Schemas['SalesInvoice'] = {
    ...draft,
    id: invoiceId,
    customer: offered,
    vat_collector: 'OTHER',
    // Chosen against the deposit's, which follows the User's own choice from then on.
    ppn_collected_by_customer: false,
    deposits: [
      {
        customer_deposit_id: taken.id,
        number: taken.number,
        amount: '3000000',
        ppn_amount: '330000',
        pph23_amount: '60000',
        ppn_collected_by_customer: true,
      },
    ],
    total_deposit: '3000000',
    total_deposit_ppn: '330000',
  };
  const depositAnswers = {
    ...formAnswers,
    '/api/v1/customer-deposits/form-options': {
      currency: idr,
      customers,
      tax_codes: formOptions.tax_codes,
    },
  };
  const visit = (route: string, path: string, answers: Answers, worst: Answers): Visit => ({
    route,
    state: 'PPN dipungut',
    path,
    instead: answers,
    worst,
    checkedWorst: true,
  });
  const depositAnswer = `/api/v1/customer-deposits/${depositId}`;
  return [
    ...collectedNoteVisits(visit),
    visit(
      '/sales/deposits/$customerDepositId',
      `/sales/deposits/${depositId}`,
      { ...depositAnswers, [depositAnswer]: posted },
      { ...depositAnswers, [depositAnswer]: { ...worstOf(posted), id: depositId } },
    ),
    visit(
      '/sales/deposits/$customerDepositId/edit',
      `/sales/deposits/${depositId}/edit`,
      { ...depositAnswers, [depositAnswer]: deposit },
      { ...depositAnswers, [depositAnswer]: { ...worstOf(deposit), id: depositId } },
    ),
    visit(
      '/sales/invoices/$salesInvoiceId/edit',
      `/sales/invoices/${invoiceId}/edit`,
      {
        ...formAnswers,
        '/api/v1/sales-invoices/form-options': { ...formOptions, customers },
        '/api/v1/sales-invoices/open-deposits': { items: [taken] },
        [`/api/v1/sales-invoices/${invoiceId}`]: invoice,
      },
      {
        ...formAnswers,
        '/api/v1/sales-invoices/form-options': { ...formOptions, customers },
        '/api/v1/sales-invoices/open-deposits': { items: [worstOf(taken)] },
        [`/api/v1/sales-invoices/${invoiceId}`]: { ...worstOf(invoice), id: invoiceId },
      },
    ),
  ];
}

/** A Nota Kredit over a Faktur whose PPN the Pelanggan collects (#550), posted and on its form. */
function collectedNoteVisits(
  visit: (route: string, path: string, answers: Answers, worst: Answers) => Visit,
): Visit[] {
  const id = '0190f1d2-0000-7000-8000-00000000a217';
  const draftId = '0190f1d2-0000-7000-8000-00000000a218';
  const collected = {
    ...note,
    id,
    ppn_collected_by_customer: true,
    ppn_collected: '550000',
    net_total: '5000000',
  };
  const posted: Schemas['CreditNote'] = {
    ...collected,
    invoice_reduction: '1000000',
    credit_amount: '3900000',
  };
  const draft: Schemas['CreditNote'] = {
    ...collected,
    id: draftId,
    status: 'DRAFT',
    number: undefined,
    draft_code: 'DRAFT-0018',
    invoice_reduction: undefined,
    credit_amount: undefined,
    pph23_correction: undefined,
  };
  const formAnswersOf = (document: Schemas['CreditNote'], money: string) => ({
    ...formAnswers,
    '/api/v1/credit-notes/form-options': {
      currency: idr,
      invoices: [
        {
          id: document.sales_invoice.id,
          number: document.sales_invoice.number,
          invoice_date: document.sales_invoice.invoice_date,
          customer: document.customer,
          total: money,
          ppn_collected_by_customer: true,
          outstanding: money,
          pph23_withheld_left: '100000',
          deposit_pph23_withheld_left: '0',
          tax: document.invoice_tax,
        },
      ],
    },
    '/api/v1/credit-notes/invoice-lines': cancellable(document),
    [`/api/v1/credit-notes/${draftId}`]: document,
  });
  const worstDraft = { ...worstOf(draft), id: draftId };
  return [
    visit(
      '/sales/credit-notes/$creditNoteId',
      `/sales/credit-notes/${id}`,
      { ...formAnswers, [`/api/v1/credit-notes/${id}`]: posted },
      { ...formAnswers, [`/api/v1/credit-notes/${id}`]: { ...worstOf(posted), id } },
    ),
    visit(
      '/sales/credit-notes/$creditNoteId/edit',
      `/sales/credit-notes/${draftId}/edit`,
      formAnswersOf(draft, '1000000'),
      formAnswersOf(worstDraft, '9999999999999'),
    ),
  ];
}

/** A Jurnal Umum and its pembalikan bulan berikutnya, each naming the other (#607). */
function reversalVisits(): Visit[] {
  const visit = (journal: Schemas['ManualJournal'], state: string): Visit => ({
    route: '/finance/manual-journals/$manualJournalId',
    path: `/finance/manual-journals/${journal.id}`,
    state,
    // With the actions of who makes and submits journals.
    instead: { '/api/v1/me': everything, [`/api/v1/manual-journals/${journal.id}`]: journal },
  });
  const removedBy = unmarkedJournal.reversal_mark_removed_by;
  return [
    visit(reversedJournal, 'dibalik'),
    visit(journalReversal, 'pembalikan'),
    {
      ...visit(unmarkedJournal, 'tanda dihapus'),
      worst: {
        '/api/v1/me': everything,
        [`/api/v1/manual-journals/${unmarkedJournal.id}`]: {
          ...unmarkedJournal,
          ...(removedBy !== undefined && {
            reversal_mark_removed_by: { ...removedBy, name: unbroken },
          }),
        },
      },
    },
  ];
}

export const visits: Visit[] = [
  ...examinationVisits(),
  ...returnedVisits(),
  ...approvalVisits(),
  ...incompleteVisits(),
  ...collectedVisits(),
  ...batchPrintVisits(),
  ...handoverVisits(),
  ...reconciliationVisits(),
  ...reportVisits(),
  ...masterVisits(),
  ...masterPageVisits(),
  ...ownPageVisits(),
  {
    route: '/login',
    path: '/login',
    worst: { '/api/v1/sign-in-brand': { legal_name: unbroken } },
    checkedWorst: true,
  },
  {
    route: '/',
    path: '/',
    instead: { '/api/v1/me': approving, '/api/v1/sales-invoices': homeOverdue },
    worst: worstOf({
      ...responses,
      '/api/v1/me': approving,
      '/api/v1/sales-invoices': homeOverdue,
    }),
    checkedWorst: true,
  },
  {
    route: '/settings/users',
    path: '/settings/users',
    instead: { '/api/v1/me': userData.manager, '/api/v1/users': userData.list },
    worst: { '/api/v1/me': userData.manager, '/api/v1/users': userData.worstList },
    checkedWorst: true,
  },
  {
    route: '/settings/roles',
    path: '/settings/roles',
    instead: { '/api/v1/me': roleData.manager, '/api/v1/roles': roleData.list },
    worst: { '/api/v1/me': roleData.manager, '/api/v1/roles': roleData.worstList },
    checkedWorst: true,
  },
  {
    route: '/settings/roles/new',
    path: '/settings/roles/new',
    instead: { '/api/v1/me': roleData.manager },
  },
  {
    route: '/settings/roles/$roleId',
    path: `/settings/roles/${roleData.sales.id}`,
    instead: {
      '/api/v1/me': roleData.manager,
      [`/api/v1/roles/${roleData.sales.id}`]: roleData.sales,
    },
    worst: {
      '/api/v1/me': roleData.manager,
      [`/api/v1/roles/${roleData.sales.id}`]: roleData.worstRole,
    },
    checkedWorst: true,
  },
  { route: '/settings/health', path: '/settings/health' },
  {
    route: '/settings/approvals',
    path: '/settings/approvals',
    instead: { '/api/v1/me': approvalAdmin, '/api/v1/approval-settings': approvalSettings },
    worst: {
      '/api/v1/me': approvalAdmin,
      '/api/v1/approval-settings': {
        ...approvalSettings,
        updated_by: { ...user, name: unbroken },
      },
    },
    checkedWorst: true,
  },
  {
    route: '/print/sales/unreceived-withholding-certificates',
    path: '/print/sales/unreceived-withholding-certificates',
    worst: worstCertificates,
  },
  ...documents.flatMap(documentVisits),
  // Last, so that a check which looks up the list by its route finds the plain one.
  approvalQueueVisit(),
  ...reversalVisits(),
];
