import { Link } from '@tanstack/react-router';

import { useMe } from '../hooks/useAuth';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';

/** Where to point the Bank Reconciliation that holds a document back, e.g. from a refused void. */
export function BankReconciliationLink({ id }: { id: string }) {
  const me = useMe();
  // Left out, not written as words: its label is an action, not the number of a document.
  if (me.data === undefined || !can(me.data, 'bank_reconciliation.read')) {
    return null;
  }
  return (
    <Link
      to="/cash-bank/reconciliations/$bankReconciliationId"
      params={{ bankReconciliationId: id }}
    >
      {messages.bankReconciliations.view}
    </Link>
  );
}
