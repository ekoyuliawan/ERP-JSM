import { Link } from '@tanstack/react-router';

import { messages } from '../lib/messages';

/** Where to point the Bank Reconciliation that holds a document back, e.g. from a refused void. */
export function BankReconciliationLink({ id }: { id: string }) {
  return (
    <Link
      to="/cash-bank/reconciliations/$bankReconciliationId"
      params={{ bankReconciliationId: id }}
    >
      {messages.bankReconciliations.view}
    </Link>
  );
}
