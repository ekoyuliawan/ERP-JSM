import { useMe } from '../hooks/useAuth';
import type { SalesInvoice } from '../lib/api/client';
import { messages } from '../lib/messages';
import { isPositive } from '../lib/money';
import { can } from '../lib/permissions';
import { ButtonLink } from './ButtonLink';

/**
 * Buat Nota Kredit: opens the form of a Nota Kredit with this Faktur Penjualan and its lines filled in.
 * Only a posted invoice that still owes something is offered it, as the form offers no other, and only
 * to a User who may create Nota Kredit.
 */
export function CreditNoteAction({ invoice }: { invoice: SalesInvoice }) {
  const me = useMe();
  if (
    me.data === undefined ||
    !can(me.data, 'credit_note.create') ||
    invoice.status !== 'POSTED' ||
    invoice.settlement === undefined ||
    !isPositive(invoice.settlement.outstanding)
  ) {
    return null;
  }
  return (
    <ButtonLink to="/sales/credit-notes/new" search={{ sales_invoice_id: invoice.id }}>
      {messages.creditNotes.create}
    </ButtonLink>
  );
}
