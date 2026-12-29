// What Ctrl K finds beside the pages: each kind the server answers with, what it is called, the
// Permission that reads it, and where it leads (#537).
import { linkOptions } from '@tanstack/react-router';

import type { Me, Permission, SearchKind } from './api/client';
import { messages } from './messages';
import { can, canAny } from './permissions';
import {
  apBills,
  cashDisbursements,
  cashReceipts,
  cashTransfers,
  creditNotes,
  customerDeposits,
  customerPayments,
  customerRefunds,
  type Destination,
  documentPermission,
  manualJournals,
  openingPayables,
  openingReceivables,
  salesInvoices,
  type SourceDocumentAdapter,
  vendorDeposits,
  vendorPayments,
} from './sourceDocuments';

export type PartyKind = 'CUSTOMER' | 'VENDOR';
export type DocumentKind = Exclude<SearchKind, PartyKind>;

export interface KindOfDocument {
  /** Its Label UI (GLOSSARY). */
  label: string;
  read: Permission;
  /** Its list, searching for word. */
  list: (word: string) => Destination;
  detail: (id: string) => Destination;
}

function sourceDocument(document: SourceDocumentAdapter<unknown>): KindOfDocument {
  return {
    label: document.label,
    read: documentPermission(document, 'read'),
    list: (word) => ({ ...document.routes.list, search: { search: word } }),
    detail: document.routes.detail,
  };
}

export const documentKinds: Record<DocumentKind, KindOfDocument> = {
  SALES_INVOICE: sourceDocument(salesInvoices),
  CUSTOMER_DEPOSIT: sourceDocument(customerDeposits),
  INVOICE_HANDOVER: {
    label: messages.nav.invoiceHandovers,
    read: 'invoice_handover.read',
    list: (word) => linkOptions({ to: '/sales/invoice-handovers', search: { search: word } }),
    detail: (id) =>
      linkOptions({
        to: '/sales/invoice-handovers/$invoiceHandoverId',
        params: { invoiceHandoverId: id },
      }),
  },
  CUSTOMER_PAYMENT: sourceDocument(customerPayments),
  CREDIT_NOTE: sourceDocument(creditNotes),
  CUSTOMER_REFUND: sourceDocument(customerRefunds),
  OPENING_RECEIVABLE: sourceDocument(openingReceivables),
  AP_BILL: sourceDocument(apBills),
  VENDOR_DEPOSIT: sourceDocument(vendorDeposits),
  VENDOR_PAYMENT: sourceDocument(vendorPayments),
  OPENING_PAYABLE: sourceDocument(openingPayables),
  CASH_RECEIPT: sourceDocument(cashReceipts),
  CASH_DISBURSEMENT: sourceDocument(cashDisbursements),
  CASH_TRANSFER: sourceDocument(cashTransfers),
  MANUAL_JOURNAL: sourceDocument(manualJournals),
};

/** A new document the found Pelanggan or Vendor is filled into. */
interface CreateForParty {
  label: string;
  permission: Permission;
  to: (partyId: string) => Destination;
}

export interface KindOfParty {
  label: string;
  group: string;
  createTitle: string;
  read: Permission;
  /** What opening their record takes: without it they are found in their list. */
  update: Permission;
  list: (word: string) => Destination;
  record: (id: string) => Destination;
  create: readonly CreateForParty[];
}

export const partyKinds: Record<PartyKind, KindOfParty> = {
  CUSTOMER: {
    label: messages.search.customers,
    group: messages.search.customers,
    createTitle: messages.search.createForCustomer,
    read: 'customer.read',
    update: 'customer.update',
    list: (word) => linkOptions({ to: '/sales/customers', search: { q: word } }),
    record: (id) => linkOptions({ to: '/sales/customers/$customerId', params: { customerId: id } }),
    create: [
      {
        label: salesInvoices.label,
        permission: documentPermission(salesInvoices, 'create'),
        to: (id) => ({ ...salesInvoices.routes.create, search: { customer_id: id } }),
      },
      {
        label: customerPayments.label,
        permission: documentPermission(customerPayments, 'create'),
        to: (id) => ({ ...customerPayments.routes.create, search: { customer_id: id } }),
      },
    ],
  },
  VENDOR: {
    label: messages.search.vendors,
    group: messages.search.vendors,
    createTitle: messages.search.createForVendor,
    read: 'vendor.read',
    update: 'vendor.update',
    list: (word) => linkOptions({ to: '/purchasing/vendors', search: { q: word } }),
    record: (id) => linkOptions({ to: '/purchasing/vendors/$vendorId', params: { vendorId: id } }),
    create: [
      {
        label: apBills.label,
        permission: documentPermission(apBills, 'create'),
        to: (id) => ({ ...apBills.routes.create, search: { vendor_id: id } }),
      },
      {
        label: vendorPayments.label,
        permission: documentPermission(vendorPayments, 'create'),
        to: (id) => ({ ...vendorPayments.routes.create, search: { vendor_id: id } }),
      },
    ],
  },
};

export const partyKindOrder: readonly PartyKind[] = ['CUSTOMER', 'VENDOR'];

const readPermissions: readonly Permission[] = [
  ...Object.values(partyKinds).map(({ read }) => read),
  ...Object.values(documentKinds).map(({ read }) => read),
];

/** Whether me may read anything the search finds beside pages; without that it is not asked. */
export function canSearchDocuments(me: Me): boolean {
  return canAny(me, readPermissions);
}

/** What a search by me looks in, as the empty state says it. */
export function searchedFor(me: Me): { documents: boolean; parties: string[] } {
  return {
    documents: Object.values(documentKinds).some(({ read }) => can(me, read)),
    parties: Object.values(partyKinds)
      .filter(({ read }) => can(me, read))
      .map(({ label }) => label),
  };
}

export function mayCreate(me: Me, kind: PartyKind): readonly CreateForParty[] {
  return partyKinds[kind].create.filter(({ permission }) => can(me, permission));
}
