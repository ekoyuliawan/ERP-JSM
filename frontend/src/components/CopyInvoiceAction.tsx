import { linkOptions } from '@tanstack/react-router';

import { useMe } from '../hooks/useAuth';
import type { SalesInvoice } from '../lib/api/client';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import type { LinkAction } from './MoreActions';

/**
 * Salin faktur: opens the form of a new Faktur Penjualan filled from this one, whatever its status,
 * to a User who may create them.
 */
export function useCopyInvoiceAction(invoice: SalesInvoice): LinkAction | undefined {
  const me = useMe();
  if (me.data === undefined || !can(me.data, 'sales_invoice.create')) {
    return undefined;
  }
  return {
    key: 'copy',
    label: messages.salesInvoices.copy,
    link: linkOptions({ to: '/sales/invoices/new', search: { copy_of: invoice.id } }),
  };
}
