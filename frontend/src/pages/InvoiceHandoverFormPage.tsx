import { getRouteApi } from '@tanstack/react-router';

import { InvoiceHandoverForm } from '../components/InvoiceHandoverForm';
import { Page } from '../components/Page';
import { RequirePermission } from '../components/RequirePermission';
import { messages } from '../lib/messages';

const route = getRouteApi('/shell/sales/invoice-handovers/new');

export function NewInvoiceHandoverPage() {
  const start = route.useSearch();
  return (
    <RequirePermission permission="invoice_handover.create">
      <Page title={messages.invoiceHandovers.newTitle} paper={false}>
        {/* Another starting invoice is another form. */}
        <InvoiceHandoverForm key={`${start.customer_id}-${start.invoice_id}`} start={start} />
      </Page>
    </RequirePermission>
  );
}
