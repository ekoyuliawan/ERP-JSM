// Proof that ButtonLink takes no `type`: TanStack Router's createLink drops a prop of that name
// from whatever it wraps, so `type="primary"` renders a plain button and the main button is asked
// for with `primary`. Were `type` accepted again, the @ts-expect-error below would fail `tsc -b`.
import { messages } from '../lib/messages';
import { ButtonLink } from './ButtonLink';

export const typed = (
  // @ts-expect-error `type` never reaches the button
  <ButtonLink to="/sales/invoices/new" type="primary">
    {messages.salesInvoices.create}
  </ButtonLink>
);
