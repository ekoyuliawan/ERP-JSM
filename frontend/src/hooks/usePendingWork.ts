import type { Icon } from '@phosphor-icons/react';
import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { ArrowsCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowsCounterClockwise';
import { CertificateIcon } from '@phosphor-icons/react/dist/csr/Certificate';
import { PencilSimpleIcon } from '@phosphor-icons/react/dist/csr/PencilSimple';
import { PercentIcon } from '@phosphor-icons/react/dist/csr/Percent';
import { useQueries } from '@tanstack/react-query';

import type { Me } from '../lib/api/client';
import { today } from '../lib/dates';
import { unreversedBefore } from '../lib/manualJournalSearch';
import { messages } from '../lib/messages';
import { modulesFor } from '../lib/navigation';
import { can } from '../lib/permissions';
import { queryKeys } from '../lib/queryKeys';
import {
  type Destination,
  customerDeposits,
  documentPermission,
  manualJournals,
  salesInvoices,
  sourceDocuments,
  type SourceDocumentAdapter,
  type SourceDocumentType,
} from '../lib/sourceDocuments';
import { unreceivedReportAnchor } from '../lib/withholdingCertificateSearch';
import { countCustomerDepositsWithoutTaxInvoice } from './useCustomerDeposits';
import { countUnreversedJournals } from './useManualJournals';
import { countSalesInvoicesWithoutTaxInvoice } from './useSalesInvoices';
import { countUnreceivedWithholdingCertificates } from './useWithholdingCertificates';

const text = messages.home;

export type WorkGroup = 'mine' | 'approval' | 'posting' | 'tax';

/** One count that waits, and the list that holds exactly what it counts. */
interface Work {
  group: WorkGroup;
  /** The row it is added into; a row of several kinds opens a choice of them. */
  row: string;
  title: string;
  Icon: Icon;
  /** The kind, said where the row is opened as a choice. */
  label: string;
  /** Said when it cannot be counted. */
  name: string;
  to: Destination;
  queryKey: readonly unknown[];
  queryFn: () => Promise<number>;
}

// The documents of Penjualan first, then Pembelian, Kas & Bank and the Jurnal Umum, as the menu has them. A
// new kind of document does not compile until it has a place here.
const menuPlace: Record<SourceDocumentType, number> = {
  SALES_INVOICE: 1,
  CUSTOMER_DEPOSIT: 2,
  CUSTOMER_PAYMENT: 3,
  CREDIT_NOTE: 4,
  CUSTOMER_REFUND: 5,
  OPENING_RECEIVABLE: 6,
  AP_BILL: 7,
  VENDOR_DEPOSIT: 8,
  VENDOR_PAYMENT: 9,
  OPENING_PAYABLE: 10,
  CASH_DISBURSEMENT: 12,
  CASH_RECEIPT: 11,
  CASH_TRANSFER: 13,
  MANUAL_JOURNAL: 14,
};

/** Every kind of document, in the order of the menu. */
export const documentsInMenuOrder = Object.values(sourceDocuments).sort(
  (a, b) => menuPlace[a.type] - menuPlace[b.type],
);

/** The bills to a Customer that wait for their Faktur Pajak, and how many of each do. */
const awaitingTaxInvoice = [
  {
    document: salesInvoices,
    name: text.missingTaxInvoice,
    count: countSalesInvoicesWithoutTaxInvoice,
  },
  {
    document: customerDeposits,
    name: text.missingDepositTaxInvoice,
    count: countCustomerDepositsWithoutTaxInvoice,
  },
];

/** The icon a document's page has in the menu, which is what the User knows it by. */
function iconOf(me: Me) {
  const icons = new Map(
    modulesFor(me).flatMap(({ pages }) => pages.map((page) => [page.to.to, page.Icon] as const)),
  );
  return (document: SourceDocumentAdapter<unknown>) =>
    icons.get(document.routes.list.to) ?? PencilSimpleIcon;
}

const waitingSteps = [
  { group: 'approval', action: 'approve', queue: 'AWAITING_APPROVAL', name: text.waitingApproval },
  { group: 'posting', action: 'post', queue: 'SUBMITTED', name: text.waitingPost },
] as const;

/** What the User made and has to finish: the Draf sent back to them, and every Draf of theirs. */
const ownRows = [
  { row: 'returned', title: text.returned, Icon: ArrowUUpLeftIcon, returned: true },
  { row: 'drafts', title: text.myDrafts, Icon: PencilSimpleIcon, returned: false },
] as const;

function listOf(document: SourceDocumentAdapter<unknown>, search: object): Destination {
  return { ...document.routes.list, search: { page: 1, status: 'all', ...search } } as Destination;
}

/** The kinds of work me may do. Their keys sit under each entity's, so a change reloads them. */
function workFor(me: Me): Work[] {
  const may = (document: SourceDocumentAdapter<unknown>, action: 'read' | 'create') =>
    can(me, documentPermission(document, action));
  const icon = iconOf(me);
  const own = documentsInMenuOrder.filter(
    (document) => may(document, 'read') && may(document, 'create'),
  );
  const work: Work[] = ownRows.flatMap(({ row, title, Icon, returned }) =>
    own.map((document): Work => ({
      group: 'mine',
      row,
      title,
      Icon,
      label: document.label,
      name: title,
      to: listOf(document, returned ? { mine: true, returned } : { mine: true, status: 'DRAFT' }),
      queryKey: queryKeys[document.entity].list(`own-${row}`),
      queryFn: () => document.api.countOwn(returned),
    })),
  );
  // Those of this month are not late yet.
  if (may(manualJournals, 'read') && may(manualJournals, 'create')) {
    const month = `${today().slice(0, 7)}-01`;
    work.push({
      group: 'mine',
      row: text.unreversedJournals,
      title: text.unreversedJournals,
      Icon: ArrowsCounterClockwiseIcon,
      label: manualJournals.label,
      name: text.unreversedJournals,
      to: listOf(manualJournals, unreversedBefore(month)),
      queryKey: queryKeys.manualJournals.list(`unreversed-${month}`),
      queryFn: () => countUnreversedJournals(month),
    });
  }
  // The two queues a Diajukan document waits in, each for whoever takes its step.
  for (const { group, action, queue, name } of waitingSteps) {
    for (const document of documentsInMenuOrder) {
      if (may(document, 'read') && can(me, `${document.permissions}.${action}`)) {
        work.push({
          group,
          row: `${group}:${document.type}`,
          title: document.label,
          Icon: icon(document),
          label: document.label,
          name: name(document.label),
          to: listOf(document, { queue }),
          queryKey: queryKeys[document.entity].list(`waiting-${group}`),
          queryFn: () => document.api.countWaiting(queue),
        });
      }
    }
  }
  for (const { document, name, count } of awaitingTaxInvoice) {
    if (may(document, 'read')) {
      work.push({
        group: 'tax',
        row: name,
        title: name,
        Icon: PercentIcon,
        label: name,
        name,
        to: listOf(document, { tax_invoice_recorded: 'missing' }),
        queryKey: queryKeys[document.entity].list('without-tax-invoice'),
        queryFn: count,
      });
    }
  }
  if (can(me, 'withholding_certificate.read')) {
    const asOf = today();
    work.push({
      group: 'tax',
      row: text.unreceivedCertificates,
      title: text.unreceivedCertificates,
      Icon: CertificateIcon,
      label: text.unreceivedCertificates,
      name: text.unreceivedCertificates,
      // Its count is the report's, which spans two statuses the list cannot be filtered to.
      to: { to: '/sales/withholding-certificates', hash: unreceivedReportAnchor },
      queryKey: queryKeys.withholdingCertificates.list(`unreceived-count-${asOf}`),
      queryFn: () => countUnreceivedWithholdingCertificates(asOf),
    });
  }
  return work;
}

/** Whether me has any work Beranda can count. */
export function readsWork(me: Me): boolean {
  return workFor(me).length > 0;
}

/** Whether me has documents of any kind to approve. */
export function approvesWork(me: Me): boolean {
  return workFor(me).some(({ group }) => group === 'approval');
}

/** One line of Menunggu Anda: what it counts, and where each part of the count is done. */
export interface WorkRow {
  group: WorkGroup;
  key: string;
  title: string;
  Icon: Icon;
  count: number;
  parts: { label: string; count: number; to: Destination }[];
}

/** How much of each kind of work me may do is waiting, and what could not be counted. */
export function usePendingWork(me: Me) {
  const work = workFor(me);
  const queries = useQueries({
    queries: work.map(({ queryKey, queryFn }) => ({ queryKey, queryFn, retry: false })),
  });
  const counted = work.flatMap((each, index) => {
    const query = queries[index];
    return query === undefined ? [] : [{ ...each, query }];
  });
  // Also while loading again after a failure, so Coba lagi stays on screen.
  const failed = counted.filter(
    ({ query }) => query.isError || (query.errorUpdateCount > 0 && query.data === undefined),
  );
  // A row short of one of its parts would show fewer than there are.
  const short = new Set(failed.map(({ row }) => row));
  const rows = new Map<string, WorkRow>();
  for (const { group, row, title, Icon, label, to, query } of counted) {
    const count = query.data ?? 0;
    if (count === 0 || short.has(row)) {
      continue;
    }
    const line = rows.get(row) ?? { group, key: row, title, Icon, count: 0, parts: [] };
    line.count += count;
    line.parts.push({ label, count, to });
    rows.set(row, line);
  }
  return {
    rows: [...rows.values()],
    failed: {
      names: [...new Set(failed.map(({ name }) => name))],
      queries: failed.map(({ query }) => query),
    },
    loading: counted.some(({ query }) => query.isPending && query.errorUpdateCount === 0),
  };
}
