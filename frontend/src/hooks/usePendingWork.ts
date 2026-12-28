import { useQueries } from '@tanstack/react-query';

import type { Me } from '../lib/api/client';
import { today } from '../lib/dates';
import { messages } from '../lib/messages';
import { pageIcon } from '../lib/navigation';
import { can } from '../lib/permissions';
import { queryKeys } from '../lib/queryKeys';
import {
  type Destination,
  documentPermission,
  salesInvoices,
  sourceDocuments,
  type SourceDocumentType,
} from '../lib/sourceDocuments';
import { unreceivedReportAnchor } from '../lib/withholdingCertificateSearch';
import { countSalesInvoicesWithoutTaxInvoice } from './useSalesInvoices';
import { countUnreceivedWithholdingCertificates } from './useWithholdingCertificates';

const text = messages.home;

/** One kind of work that waits, with where it is done. */
interface Work {
  /** Which heading it is listed under. */
  group: 'posting' | 'tax';
  /** The kind, said in full, as where it is named on its own. */
  name: string;
  /** What its row says under the heading. */
  title: string;
  /** What the title does not already say. */
  note?: string;
  to: Destination;
  queryKey: readonly unknown[];
  queryFn: () => Promise<number>;
}

// The documents of Penjualan first, then Pembelian, Kas & Bank and the Jurnal Umum, as the menu has them. A
// new kind of document does not compile until it has a place here.
const menuPlace: Record<SourceDocumentType, number> = {
  SALES_INVOICE: 1,
  CUSTOMER_PAYMENT: 2,
  CREDIT_NOTE: 3,
  CUSTOMER_REFUND: 4,
  OPENING_RECEIVABLE: 5,
  AP_BILL: 6,
  VENDOR_DEPOSIT: 7,
  VENDOR_PAYMENT: 8,
  OPENING_PAYABLE: 9,
  CASH_RECEIPT: 10,
  CASH_DISBURSEMENT: 11,
  CASH_TRANSFER: 12,
  MANUAL_JOURNAL: 13,
};

const waitingDocuments = Object.values(sourceDocuments).sort(
  (a, b) => menuPlace[a.type] - menuPlace[b.type],
);

/** The kinds of work me may read. Their keys sit under each entity's, so a change reloads them. */
function workFor(me: Me): Work[] {
  const work: Work[] = waitingDocuments
    .filter((document) => can(me, documentPermission(document, 'read')))
    .map((document) => ({
      group: 'posting',
      name: text.waitingPost(document.label),
      title: document.label,
      to: document.routes.submittedBetween('', ''),
      queryKey: queryKeys[document.entity].list('waiting'),
      queryFn: () => document.api.countSubmitted(),
    }));
  if (can(me, 'sales_invoice.read')) {
    work.push({
      group: 'tax',
      name: text.missingTaxInvoice,
      title: text.missingTaxInvoice,
      note: text.missingTaxInvoiceNote,
      to: {
        ...salesInvoices.routes.list,
        search: { page: 1, status: 'all', tax_invoice_recorded: 'missing' },
      },
      queryKey: queryKeys.salesInvoices.list('without-tax-invoice'),
      queryFn: countSalesInvoicesWithoutTaxInvoice,
    });
  }
  if (can(me, 'withholding_certificate.read')) {
    const asOf = today();
    work.push({
      group: 'tax',
      name: text.unreceivedCertificates,
      title: text.unreceivedCertificates,
      note: text.unreceivedCertificatesNote,
      // Its count is the report's, which spans two statuses the list cannot be filtered to.
      to: { to: '/sales/withholding-certificates', hash: unreceivedReportAnchor },
      queryKey: queryKeys.withholdingCertificates.list(`unreceived-count-${asOf}`),
      queryFn: () => countUnreceivedWithholdingCertificates(asOf),
    });
  }
  return work;
}

/** Whether me may read any source of pending work. */
export function readsWork(me: Me): boolean {
  return workFor(me).length > 0;
}

/** How many of each kind of work me may read are waiting. */
export function usePendingWork(me: Me) {
  const work = workFor(me);
  const queries = useQueries({
    queries: work.map(({ queryKey, queryFn }) => ({ queryKey, queryFn, retry: false })),
  });
  return work.flatMap((each, index) => {
    const query = queries[index];
    return query === undefined ? [] : [{ ...each, query, Icon: pageIcon(each.to.to) }];
  });
}
