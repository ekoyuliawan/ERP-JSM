import { useNavigate } from '@tanstack/react-router';

import { useMe } from '../hooks/useAuth';
import type { SalesInvoice } from '../lib/api/client';
import { hasLeftToCancel } from '../lib/creditNoteForm';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import type { MoreAction } from './MoreActions';

/**
 * Buat Nota Kredit: opens the form of a Nota Kredit with this Faktur Penjualan and its lines filled in.
 * Only a posted invoice with a line left to cancel is offered it, paid or not (what exceeds what it owes
 * becomes Kredit Pelanggan), as the form offers no other, and only to a User who may create Nota Kredit.
 */
export function useCreditNoteAction(invoice: SalesInvoice): MoreAction | undefined {
  const me = useMe();
  const navigate = useNavigate();
  if (
    me.data === undefined ||
    !can(me.data, 'credit_note.create') ||
    invoice.status !== 'POSTED' ||
    !hasLeftToCancel(invoice.lines)
  ) {
    return undefined;
  }
  return {
    key: 'credit-note',
    label: messages.creditNotes.create,
    onSelect: () => {
      void navigate({ to: '/sales/credit-notes/new', search: { sales_invoice_id: invoice.id } });
    },
  };
}
