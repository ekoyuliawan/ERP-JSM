import type { InvoiceCustomer } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { ReadField } from './DocumentFormFields';

/** The Jatuh tempo of a bill to a Customer, which its Termin pembayaran gives, not the User. */
export function DueDateField({
  id,
  due,
  customer,
  text,
}: {
  id: string;
  due: string | undefined;
  customer: InvoiceCustomer | undefined;
  text: { dueDateLabel: string; dueFollowsTerm: (term: string) => string };
}) {
  return (
    <ReadField
      id={id}
      label={text.dueDateLabel}
      note={
        due === undefined || customer === undefined
          ? undefined
          : text.dueFollowsTerm(customer.payment_term.name)
      }
    >
      {due === undefined ? '–' : formatDate(due)}
    </ReadField>
  );
}
