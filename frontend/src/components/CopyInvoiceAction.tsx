import { useNavigate } from '@tanstack/react-router';

import { useMe } from '../hooks/useAuth';
import type { SalesInvoice } from '../lib/api/client';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import type { MoreAction } from './MoreActions';

/**
 * Salin faktur: opens the form of a new Faktur Penjualan filled from this one, whatever its status,
 * to a User who may create them.
 */
export function useCopyInvoiceAction(invoice: SalesInvoice): MoreAction | undefined {
  const me = useMe();
  const navigate = useNavigate();
  if (me.data === undefined || !can(me.data, 'sales_invoice.create')) {
    return undefined;
  }
  return {
    key: 'copy',
    label: messages.salesInvoices.copy,
    onSelect: () => {
      void navigate({ to: '/sales/invoices/new', search: { copy_of: invoice.id } });
    },
  };
}
