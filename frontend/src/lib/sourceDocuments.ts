import { type LinkOptions, linkOptions } from '@tanstack/react-router';

import type {
  ApprovalState,
  DocumentStatus,
  DocumentTrail,
  Me,
  PendingDocument,
  Permission,
} from './api/client';
import {
  type DocumentAt,
  type QueueDateField,
  type WaitingQueue,
  type SourceDocumentApi,
  type SourceDocumentPath,
  sourceDocumentApi,
} from './api/sourceDocumentApi';
import { messages } from './messages';
import type { Entity } from './queryKeys';

/** Every kind of Source Document the API names, e.g. in a Fiscal Period close it refuses. */
export type SourceDocumentType = PendingDocument['document_type'];

export const documentStatuses = [
  'DRAFT',
  'SUBMITTED',
  'POSTED',
  'VOIDED',
] as const satisfies readonly DocumentStatus[];

/** A place in the app a link can go to. */
export type Destination = LinkOptions & Required<Pick<LinkOptions, 'to'>>;

type PermissionPrefix<P extends Permission> = P extends `${infer Prefix}.submit` ? Prefix : never;

/** What one kind of Source Document tells the cycle module about itself (ADR 0015). */
export interface SourceDocumentAdapter<Document = DocumentAt<SourceDocumentPath>> {
  type: SourceDocumentType;
  /** Its Label UI (GLOSSARY), which every cycle message is built from. */
  label: string;
  /** What a sentence about one of them calls it, e.g. "Lihat faktur". */
  noun: string;
  /** Which field of its list rows holds the date it is booked on. */
  queueDate: QueueDateField;
  api: SourceDocumentApi<Document>;
  /** The queries its documents are cached under (lib/queryKeys). */
  entity: Entity;
  /** The resource of its Permissions: `<prefix>.read`, `.create`, `.submit`, `.post`, `.void`. */
  permissions: PermissionPrefix<Permission>;
  /** The documents whose screens show what it settled, so posting or voiding it reloads them. */
  settles?: readonly Entity[];
  routes: {
    list: Destination;
    create: Destination;
    detail: (id: string) => Destination;
    edit: (id: string) => Destination;
    /** Its list filtered to the documents in one status dated in a range, e.g. a Fiscal Period. */
    datedBetween: (status: 'DRAFT' | 'SUBMITTED', from: string, to: string) => Destination;
    /** Its list filtered to those in a range whose Faktur Pajak is due; only the kinds with one. */
    awaitingTaxInvoiceBetween?: (from: string, to: string) => Destination;
  };
}

function adapter<Base extends SourceDocumentPath>(
  path: Base,
  rest: Omit<SourceDocumentAdapter, 'api'>,
): SourceDocumentAdapter<DocumentAt<Base>> {
  return { ...rest, api: sourceDocumentApi(path, rest.label, rest.queueDate) };
}

export const manualJournals = adapter('/api/v1/manual-journals', {
  type: 'MANUAL_JOURNAL',
  label: 'Jurnal Umum',
  noun: 'jurnal',
  queueDate: 'journal_date',
  entity: 'manualJournals',
  permissions: 'manual_journal',
  routes: {
    list: linkOptions({ to: '/finance/manual-journals' }),
    create: linkOptions({ to: '/finance/manual-journals/new' }),
    detail: (id) =>
      linkOptions({
        to: '/finance/manual-journals/$manualJournalId',
        params: { manualJournalId: id },
      }),
    edit: (id) =>
      linkOptions({
        to: '/finance/manual-journals/$manualJournalId/edit',
        params: { manualJournalId: id },
      }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/finance/manual-journals',
        search: { page: 1, status, date_from: from, date_to: to },
      }),
  },
});

export const salesInvoices = adapter('/api/v1/sales-invoices', {
  type: 'SALES_INVOICE',
  label: 'Faktur Penjualan',
  noun: 'faktur',
  queueDate: 'invoice_date',
  entity: 'salesInvoices',
  permissions: 'sales_invoice',
  routes: {
    list: linkOptions({ to: '/sales/invoices' }),
    create: linkOptions({ to: '/sales/invoices/new' }),
    detail: (id) =>
      linkOptions({ to: '/sales/invoices/$salesInvoiceId', params: { salesInvoiceId: id } }),
    edit: (id) =>
      linkOptions({ to: '/sales/invoices/$salesInvoiceId/edit', params: { salesInvoiceId: id } }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/sales/invoices',
        search: { page: 1, status, invoice_date_from: from, invoice_date_to: to },
      }),
    awaitingTaxInvoiceBetween: (from, to) =>
      linkOptions({
        to: '/sales/invoices',
        search: {
          page: 1,
          status: 'all',
          invoice_date_from: from,
          invoice_date_to: to,
          tax_invoice_recorded: 'missing',
        },
      }),
  },
});

export const customerDeposits = adapter('/api/v1/customer-deposits', {
  type: 'CUSTOMER_DEPOSIT',
  label: 'Uang Muka Pelanggan',
  noun: 'uang muka',
  queueDate: 'invoice_date',
  entity: 'customerDeposits',
  permissions: 'customer_deposit',
  routes: {
    list: linkOptions({ to: '/sales/deposits' }),
    create: linkOptions({ to: '/sales/deposits/new' }),
    detail: (id) =>
      linkOptions({ to: '/sales/deposits/$customerDepositId', params: { customerDepositId: id } }),
    edit: (id) =>
      linkOptions({
        to: '/sales/deposits/$customerDepositId/edit',
        params: { customerDepositId: id },
      }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/sales/deposits',
        search: { page: 1, status, invoice_date_from: from, invoice_date_to: to },
      }),
    awaitingTaxInvoiceBetween: (from, to) =>
      linkOptions({
        to: '/sales/deposits',
        search: {
          page: 1,
          status: 'all',
          invoice_date_from: from,
          invoice_date_to: to,
          tax_invoice_recorded: 'missing',
        },
      }),
  },
});

export const apBills = adapter('/api/v1/ap-bills', {
  type: 'AP_BILL',
  label: 'Tagihan Vendor',
  noun: 'tagihan',
  queueDate: 'posting_date',
  entity: 'apBills',
  permissions: 'ap_bill',
  // Posting or voiding one changes what is left of the Uang Muka Vendor it deducts.
  settles: ['vendorDeposits'],
  routes: {
    list: linkOptions({ to: '/purchasing/bills' }),
    create: linkOptions({ to: '/purchasing/bills/new' }),
    detail: (id) => linkOptions({ to: '/purchasing/bills/$apBillId', params: { apBillId: id } }),
    edit: (id) => linkOptions({ to: '/purchasing/bills/$apBillId/edit', params: { apBillId: id } }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/purchasing/bills',
        search: { page: 1, status, posting_date_from: from, posting_date_to: to },
      }),
  },
});

export const vendorDeposits = adapter('/api/v1/vendor-deposits', {
  type: 'VENDOR_DEPOSIT',
  label: 'Uang Muka Vendor',
  noun: 'uang muka',
  queueDate: 'posting_date',
  entity: 'vendorDeposits',
  permissions: 'vendor_deposit',
  routes: {
    list: linkOptions({ to: '/purchasing/deposits' }),
    create: linkOptions({ to: '/purchasing/deposits/new' }),
    detail: (id) =>
      linkOptions({ to: '/purchasing/deposits/$vendorDepositId', params: { vendorDepositId: id } }),
    edit: (id) =>
      linkOptions({
        to: '/purchasing/deposits/$vendorDepositId/edit',
        params: { vendorDepositId: id },
      }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/purchasing/deposits',
        search: { page: 1, status, posting_date_from: from, posting_date_to: to },
      }),
  },
});

export const vendorPayments = adapter('/api/v1/vendor-payments', {
  type: 'VENDOR_PAYMENT',
  label: 'Pembayaran Vendor',
  noun: 'pembayaran',
  queueDate: 'document_date',
  entity: 'vendorPayments',
  permissions: 'vendor_payment',
  settles: ['apBills', 'vendorDeposits', 'openingPayables'],
  routes: {
    list: linkOptions({ to: '/purchasing/payments' }),
    create: linkOptions({ to: '/purchasing/payments/new' }),
    detail: (id) =>
      linkOptions({
        to: '/purchasing/payments/$vendorPaymentId',
        params: { vendorPaymentId: id },
      }),
    edit: (id) =>
      linkOptions({
        to: '/purchasing/payments/$vendorPaymentId/edit',
        params: { vendorPaymentId: id },
      }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/purchasing/payments',
        search: { page: 1, status, date_from: from, date_to: to },
      }),
  },
});

export const openingPayables = adapter('/api/v1/opening-payables', {
  type: 'OPENING_PAYABLE',
  label: 'Saldo Awal Utang',
  noun: 'saldo awal',
  queueDate: 'document_date',
  entity: 'openingPayables',
  permissions: 'opening_payable',
  routes: {
    list: linkOptions({ to: '/purchasing/opening-payables' }),
    create: linkOptions({ to: '/purchasing/opening-payables/new' }),
    detail: (id) =>
      linkOptions({
        to: '/purchasing/opening-payables/$openingPayableId',
        params: { openingPayableId: id },
      }),
    edit: (id) =>
      linkOptions({
        to: '/purchasing/opening-payables/$openingPayableId/edit',
        params: { openingPayableId: id },
      }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/purchasing/opening-payables',
        search: { page: 1, status, date_from: from, date_to: to },
      }),
  },
});

export const openingReceivables = adapter('/api/v1/opening-receivables', {
  type: 'OPENING_RECEIVABLE',
  label: 'Saldo Awal Piutang',
  noun: 'saldo awal',
  queueDate: 'document_date',
  entity: 'openingReceivables',
  permissions: 'opening_receivable',
  routes: {
    list: linkOptions({ to: '/sales/opening-receivables' }),
    create: linkOptions({ to: '/sales/opening-receivables/new' }),
    detail: (id) =>
      linkOptions({
        to: '/sales/opening-receivables/$openingReceivableId',
        params: { openingReceivableId: id },
      }),
    edit: (id) =>
      linkOptions({
        to: '/sales/opening-receivables/$openingReceivableId/edit',
        params: { openingReceivableId: id },
      }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/sales/opening-receivables',
        search: { page: 1, status, date_from: from, date_to: to },
      }),
  },
});

export const cashDisbursements = adapter('/api/v1/cash-disbursements', {
  type: 'CASH_DISBURSEMENT',
  label: 'Kas Keluar',
  noun: 'kas keluar',
  queueDate: 'document_date',
  entity: 'cashDisbursements',
  permissions: 'cash_disbursement',
  routes: {
    list: linkOptions({ to: '/cash-bank/disbursements' }),
    create: linkOptions({ to: '/cash-bank/disbursements/new' }),
    detail: (id) =>
      linkOptions({
        to: '/cash-bank/disbursements/$cashDisbursementId',
        params: { cashDisbursementId: id },
      }),
    edit: (id) =>
      linkOptions({
        to: '/cash-bank/disbursements/$cashDisbursementId/edit',
        params: { cashDisbursementId: id },
      }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/cash-bank/disbursements',
        search: { page: 1, status, date_from: from, date_to: to },
      }),
  },
});

export const cashReceipts = adapter('/api/v1/cash-receipts', {
  type: 'CASH_RECEIPT',
  label: 'Kas Masuk',
  noun: 'kas masuk',
  queueDate: 'document_date',
  entity: 'cashReceipts',
  permissions: 'cash_receipt',
  routes: {
    list: linkOptions({ to: '/cash-bank/receipts' }),
    create: linkOptions({ to: '/cash-bank/receipts/new' }),
    detail: (id) =>
      linkOptions({ to: '/cash-bank/receipts/$cashReceiptId', params: { cashReceiptId: id } }),
    edit: (id) =>
      linkOptions({
        to: '/cash-bank/receipts/$cashReceiptId/edit',
        params: { cashReceiptId: id },
      }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/cash-bank/receipts',
        search: { page: 1, status, date_from: from, date_to: to },
      }),
  },
});

export const cashTransfers = adapter('/api/v1/cash-transfers', {
  type: 'CASH_TRANSFER',
  label: 'Transfer Kas/Bank',
  noun: 'transfer',
  queueDate: 'document_date',
  entity: 'cashTransfers',
  permissions: 'cash_transfer',
  routes: {
    list: linkOptions({ to: '/cash-bank/transfers' }),
    create: linkOptions({ to: '/cash-bank/transfers/new' }),
    detail: (id) =>
      linkOptions({ to: '/cash-bank/transfers/$cashTransferId', params: { cashTransferId: id } }),
    edit: (id) =>
      linkOptions({
        to: '/cash-bank/transfers/$cashTransferId/edit',
        params: { cashTransferId: id },
      }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/cash-bank/transfers',
        search: { page: 1, status, date_from: from, date_to: to },
      }),
  },
});

export const customerPayments = adapter('/api/v1/customer-payments', {
  type: 'CUSTOMER_PAYMENT',
  label: 'Penerimaan Pelanggan',
  noun: 'penerimaan',
  queueDate: 'document_date',
  entity: 'customerPayments',
  permissions: 'customer_payment',
  settles: ['salesInvoices', 'customerDeposits', 'openingReceivables'],
  routes: {
    list: linkOptions({ to: '/sales/customer-payments' }),
    create: linkOptions({ to: '/sales/customer-payments/new' }),
    detail: (id) =>
      linkOptions({
        to: '/sales/customer-payments/$customerPaymentId',
        params: { customerPaymentId: id },
      }),
    edit: (id) =>
      linkOptions({
        to: '/sales/customer-payments/$customerPaymentId/edit',
        params: { customerPaymentId: id },
      }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/sales/customer-payments',
        search: { page: 1, status, date_from: from, date_to: to },
      }),
  },
});

export const creditNotes = adapter('/api/v1/credit-notes', {
  type: 'CREDIT_NOTE',
  label: 'Nota Kredit',
  noun: 'nota kredit',
  queueDate: 'document_date',
  entity: 'creditNotes',
  permissions: 'credit_note',
  // Posting or voiding one changes what its Faktur Penjualan still owes.
  settles: ['salesInvoices'],
  routes: {
    list: linkOptions({ to: '/sales/credit-notes' }),
    create: linkOptions({ to: '/sales/credit-notes/new' }),
    detail: (id) =>
      linkOptions({ to: '/sales/credit-notes/$creditNoteId', params: { creditNoteId: id } }),
    edit: (id) =>
      linkOptions({ to: '/sales/credit-notes/$creditNoteId/edit', params: { creditNoteId: id } }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/sales/credit-notes',
        search: { page: 1, status, date_from: from, date_to: to },
      }),
  },
});

export const customerRefunds = adapter('/api/v1/customer-refunds', {
  type: 'CUSTOMER_REFUND',
  label: 'Pengembalian Dana Pelanggan',
  noun: 'pengembalian dana',
  queueDate: 'document_date',
  entity: 'customerRefunds',
  permissions: 'customer_refund',
  routes: {
    list: linkOptions({ to: '/sales/customer-refunds' }),
    create: linkOptions({ to: '/sales/customer-refunds/new' }),
    detail: (id) =>
      linkOptions({
        to: '/sales/customer-refunds/$customerRefundId',
        params: { customerRefundId: id },
      }),
    edit: (id) =>
      linkOptions({
        to: '/sales/customer-refunds/$customerRefundId/edit',
        params: { customerRefundId: id },
      }),
    datedBetween: (status, from, to) =>
      linkOptions({
        to: '/sales/customer-refunds',
        search: { page: 1, status, date_from: from, date_to: to },
      }),
  },
});

/** Every Source Document, by the type the API names it with. */
export const sourceDocuments: Readonly<Record<SourceDocumentType, SourceDocumentAdapter>> = {
  MANUAL_JOURNAL: manualJournals,
  SALES_INVOICE: salesInvoices,
  CUSTOMER_DEPOSIT: customerDeposits,
  OPENING_RECEIVABLE: openingReceivables,
  CASH_DISBURSEMENT: cashDisbursements,
  CASH_RECEIPT: cashReceipts,
  CASH_TRANSFER: cashTransfers,
  CUSTOMER_PAYMENT: customerPayments,
  CREDIT_NOTE: creditNotes,
  CUSTOMER_REFUND: customerRefunds,
  AP_BILL: apBills,
  VENDOR_DEPOSIT: vendorDeposits,
  VENDOR_PAYMENT: vendorPayments,
  OPENING_PAYABLE: openingPayables,
};

/** The Source Document of a Journal Entry's source type; none for e.g. a Closing Entry. */
export function sourceDocumentOf(type: string): SourceDocumentAdapter | undefined {
  return Object.values(sourceDocuments).find((candidate) => candidate.type === type);
}

export function cycleText(document: SourceDocumentAdapter<unknown>) {
  return messages.sourceDocument(document.label);
}

/** What a User may do to a document in its current status. */
export interface CycleActions {
  /** Edit or delete: only a Draf, by whoever may create the document. */
  editable: boolean;
  submittable: boolean;
  /** Sent back by its submitter, or by whoever would otherwise approve or post it. */
  returnable: boolean;
  /** Waits for an Approval this User may give: never their own submission (ADR 0026). */
  approvable: boolean;
  /** The queue of the step this User may take on it: none for their own where they may not. */
  queue?: WaitingQueue;
  /** May be posted now: one that waits for its Approval may not, nor one's own where forbidden. */
  postable: boolean;
  /** This User would post it, but submitted it, and the company forbids posting one's own. */
  ownPostingForbidden: boolean;
  /** Why it is not offered the next step it waits for, if it waits for an Approval. */
  awaitsApproval?: 'own' | 'waiting';
  /** Only a Diposting document is voided, and only once. */
  voidable: boolean;
}

export function cycleActions(
  document: SourceDocumentAdapter<unknown>,
  current: {
    status: DocumentStatus;
    approval_state?: ApprovalState | undefined;
    trail: DocumentTrail;
  },
  me: Me,
): CycleActions {
  const may = (action: 'create' | 'submit' | 'approve' | 'post' | 'void') =>
    me.permissions.some((permission) => permission === `${document.permissions}.${action}`);
  const draft = current.status === 'DRAFT';
  const submitted = current.status === 'SUBMITTED';
  // The server says whether it waits; the screen does not work it out (spec #675).
  const waiting = submitted && current.approval_state === 'WAITING';
  const own = current.trail.submitted_by?.id === me.id;
  const approvable = waiting && may('approve') && !own;
  const ownWaits = waiting && may('approve') && own;
  const ownPostingForbidden = submitted && may('post') && own && me.forbid_posting_own_submission;
  const postable = submitted && !waiting && may('post') && !ownPostingForbidden;
  let queue: WaitingQueue | undefined;
  if (approvable) {
    queue = 'AWAITING_APPROVAL';
  } else if (postable) {
    queue = 'SUBMITTED';
  }
  return {
    editable: draft && may('create'),
    submittable: draft && may('submit'),
    returnable: submitted && (may('submit') || may('approve') || may('post')),
    approvable,
    ...(queue !== undefined && { queue }),
    postable,
    ownPostingForbidden,
    voidable: current.status === 'POSTED' && may('void'),
    ...(waiting && !approvable && { awaitsApproval: ownWaits ? 'own' : 'waiting' }),
  };
}

/** Only a posted document has an official number to print; a voided one prints marked. */
export function isPrintable(document: { status: DocumentStatus }): boolean {
  return document.status === 'POSTED' || document.status === 'VOIDED';
}

/** The Source Documents with a print of their own, which several of can be printed at once. */
export const printedTypes = [
  'SALES_INVOICE',
  'CUSTOMER_DEPOSIT',
  'CUSTOMER_PAYMENT',
  'CREDIT_NOTE',
  'VENDOR_PAYMENT',
  'CASH_DISBURSEMENT',
  'CASH_RECEIPT',
] as const satisfies readonly SourceDocumentType[];

export type PrintedType = (typeof printedTypes)[number];

export function isPrintedType(type: SourceDocumentType): type is PrintedType {
  return printedTypes.some((printed) => printed === type);
}

/** One Permission of a document, e.g. its read Permission, which its pages require. */
export function documentPermission(
  document: SourceDocumentAdapter<unknown>,
  action: 'read' | 'create' | 'submit' | 'approve',
): Permission {
  const permission = `${document.permissions}.${action}` as const;
  return permission;
}

/** The page of one document, and the Permission that opens it. */
export interface DocumentPage {
  permission: Permission;
  link: Destination;
}

export function documentPage(document: SourceDocumentAdapter<unknown>, id: string): DocumentPage {
  return { permission: documentPermission(document, 'read'), link: document.routes.detail(id) };
}
