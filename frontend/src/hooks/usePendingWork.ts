import { useQueries } from '@tanstack/react-query';

import type { Me } from '../lib/api/client';
import { today } from '../lib/dates';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { queryKeys } from '../lib/queryKeys';
import {
  type Destination,
  documentPermission,
  salesInvoices,
  sourceDocuments,
} from '../lib/sourceDocuments';
import { countSalesInvoicesWithoutTaxInvoice } from './useSalesInvoices';
import { countUnreceivedWithholdingCertificates } from './useWithholdingCertificates';

const text = messages.home;

/** One kind of work that waits, with where it is done. */
interface Work {
  title: string;
  /** What the title does not already say. */
  note?: string;
  to: Destination;
  queryKey: readonly unknown[];
  queryFn: () => Promise<number>;
}

// The documents of Penjualan first, then Kas & Bank and the Jurnal Umum, as the menu has them.
const waitingDocuments = [
  sourceDocuments.SALES_INVOICE,
  sourceDocuments.CUSTOMER_PAYMENT,
  sourceDocuments.CREDIT_NOTE,
  sourceDocuments.CUSTOMER_REFUND,
  sourceDocuments.OPENING_RECEIVABLE,
  sourceDocuments.CASH_RECEIPT,
  sourceDocuments.CASH_DISBURSEMENT,
  sourceDocuments.CASH_TRANSFER,
  sourceDocuments.MANUAL_JOURNAL,
];

/** The kinds of work me may read. Their keys sit under each entity's, so a change reloads them. */
function workFor(me: Me): Work[] {
  const work: Work[] = waitingDocuments
    .filter((document) => can(me, documentPermission(document, 'read')))
    .map((document) => ({
      title: text.waitingPost(document.label),
      to: document.routes.submittedBetween('', ''),
      queryKey: queryKeys[document.entity].list('waiting'),
      queryFn: () => document.api.countSubmitted(),
    }));
  if (can(me, 'sales_invoice.read')) {
    work.push({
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
      title: text.unreceivedCertificates,
      note: text.unreceivedCertificatesNote,
      to: { to: '/sales/withholding-certificates' },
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
    return query === undefined ? [] : [{ ...each, query }];
  });
}
