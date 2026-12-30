import { Link, linkOptions } from '@tanstack/react-router';

import { useMe } from '../hooks/useAuth';
import { useHandoversOfInvoice } from '../hooks/useInvoiceHandovers';
import { useLoadFailure } from '../hooks/useLoadFailure';
import type { CustomerDeposit, InvoiceHandoverSummary, SalesInvoice } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { LoadFailed } from './LoadFailed';
import { RelatedDocuments } from './RelatedDocuments';
import { SideSection } from './SideSection';

const text = messages.invoiceHandovers;

/** What a Tanda Terima holds: a Faktur Penjualan or a Uang Muka Pelanggan. */
type Handed = Pick<SalesInvoice | CustomerDeposit, 'id' | 'status' | 'customer'>;

/**
 * The Tanda Terima that hold a bill, among its related documents; a draft has none. A posted one in
 * no Tanda Terima offers Buat Tanda Terima to a User who may create one.
 */
export function InvoiceHandoversOfInvoice({ invoice }: { invoice: Handed }) {
  const me = useMe();
  const asked =
    me.data !== undefined && can(me.data, 'invoice_handover.read') && invoice.status !== 'DRAFT';
  const query = useHandoversOfInvoice(invoice.id, asked);
  const failure = useLoadFailure(query);
  if (!asked) {
    return null;
  }
  if (query.data === undefined) {
    return (
      failure !== null && (
        <SideSection title={text.title}>
          <LoadFailed message={text.relatedFailed} retry={[query]} />
        </SideSection>
      )
    );
  }
  const free = query.data.items.every(({ status }) => status === 'CANCELLED');
  const offered = free && invoice.status === 'POSTED' && can(me.data, 'invoice_handover.create');
  return (
    <RelatedDocuments
      title={text.title}
      foot={
        offered ? (
          <Link
            to="/sales/invoice-handovers/new"
            search={{ customer_id: invoice.customer.id, invoice_id: invoice.id }}
          >
            {text.create}
          </Link>
        ) : undefined
      }
      empty={text.none}
      entries={query.data.items.map((handover) => ({
        id: handover.id,
        page: {
          permission: 'invoice_handover.read' as const,
          link: linkOptions({
            to: '/sales/invoice-handovers/$invoiceHandoverId',
            params: { invoiceHandoverId: handover.id },
          }),
        },
        number: handover.number,
        detail: standingOf(handover),
      }))}
    />
  );
}

function standingOf({ status, received_date: received }: InvoiceHandoverSummary): string {
  // A cancelled one may still hold the date it was received: it no longer counts.
  return status === 'RECEIVED' && received !== undefined
    ? text.relatedReceived(text.status[status], formatDate(received))
    : text.status[status];
}
