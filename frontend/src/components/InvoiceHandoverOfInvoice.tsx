import { ReceiptIcon } from '@phosphor-icons/react/dist/csr/Receipt';

import { useMe } from '../hooks/useAuth';
import { useHandoversOfInvoice } from '../hooks/useInvoiceHandovers';
import { useLoadFailure } from '../hooks/useLoadFailure';
import type { CustomerDeposit, InvoiceHandoverSummary, SalesInvoice } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { ButtonLink } from './ButtonLink';
import { LoadFailed } from './LoadFailed';
import { RelatedDocuments } from './RelatedDocuments';
import { SideSection } from './SideSection';

const text = messages.invoiceHandovers;

/** What a Tanda Terima holds: a Faktur Penjualan or a Uang Muka Pelanggan. */
type Handed = Pick<SalesInvoice | CustomerDeposit, 'id' | 'status' | 'customer'>;

/** The Tanda Terima that hold a bill, beside its sheet; a draft has none. */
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
  return (
    <RelatedDocuments
      title={text.title}
      empty={text.none}
      entries={query.data.items.map((handover) => ({
        id: handover.id,
        icon: ReceiptIcon,
        link: {
          to: '/sales/invoice-handovers/$invoiceHandoverId',
          params: { invoiceHandoverId: handover.id },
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

/**
 * Buat Tanda Terima: opens the form with this bill filled in. Only a posted one
 * in no Tanda Terima is offered it, and only to a User who may create one.
 */
export function CreateHandoverButton({ invoice }: { invoice: Handed }) {
  const me = useMe();
  const allowed =
    me.data !== undefined &&
    can(me.data, 'invoice_handover.read') &&
    can(me.data, 'invoice_handover.create') &&
    invoice.status === 'POSTED';
  const query = useHandoversOfInvoice(invoice.id, allowed);
  const holds = query.data?.items.some(({ status }) => status !== 'CANCELLED');
  if (!allowed || holds !== false) {
    return null;
  }
  return (
    <ButtonLink
      to="/sales/invoice-handovers/new"
      search={{ customer_id: invoice.customer.id, invoice_id: invoice.id }}
    >
      {text.create}
    </ButtonLink>
  );
}
